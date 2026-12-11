import json

import pytest
from jsonschema import Draft202012Validator

from src.profile_analysis import advisor
from src.profile_analysis.advisor import RefinementQuestion
from src.profile_analysis.assets import ANALYSIS_SCHEMA
from src.profile_analysis.inputs import mask_contacts


@pytest.mark.parametrize('options', [
    ['one', 'two', 'three', 'four'], ['x' * 49], ['  '], ['one', 'one'],
    ['one', ' ONE '], [42], 'one', None,
])
def test_invalid_options_drop_only_options(options):
    question = RefinementQuestion.model_validate({
        'question': 'Who used it?', 'dimension': 'context', 'options': options,
    })
    assert question.question == 'Who used it?'
    assert question.options == []


def test_valid_options_and_default():
    question = {'question': 'Who used it?', 'dimension': 'context'}
    options = ['Classmates', 'Teaching staff', 'No users']
    assert RefinementQuestion.model_validate(question).options == []
    assert RefinementQuestion.model_validate(question | {'options': options}).options == options


_PREFIX = '/student_data/profile/'
_POINTER = _PREFIX + 'about'
_ORIGINAL = 'Built a dashboard.'
_EVIDENCE = [{'source_field': _POINTER, 'excerpt': _ORIGINAL}]
_SNAPSHOT = {'target_fields': [], 'student_data': {'profile': {
    'about': _ORIGINAL, 'skills': ['Python'], 'major': 'Computing',
    'projects': [{'title': 'Tool', 'description': None, 'has_link': True},
                 {'title': 'Display', 'description': 'Checked colors. Tested the display.', 'has_link': False}],
}}}
_QUESTION = {'question': 'Who used it?', 'dimension': 'context', 'options': ['Classmates']}
_TEMPLATE = {'parts': [{'hint': 'users', 'example': 'classmates', 'from_profile': False}]}
_TARGET = {'kind': 'replace_field', 'path': _POINTER}
_STEP = {
    'id': 'r1', 'title': 'Describe the dashboard', 'evidence': _EVIDENCE,
    'observation': 'The audience is unclear.', 'actionable_recommendation': 'Name the audience.',
    'edit_target': _TARGET,
}
_VERIFIER = Draft202012Validator(ANALYSIS_SCHEMA)


def document(*steps):
    return {'field_notes': [],
            'strengths': [{'title': 'Dashboard', 'observation': 'Built a tool.', 'evidence': _EVIDENCE}],
            'recommendations': list(steps)}


def normalize(*steps):
    return advisor.normalize(json.dumps(document(*steps)), _SNAPSHOT, [])


@pytest.mark.parametrize(('patch', 'valid'), [
    ({}, True),
    ({'edit_target': {'kind': 'replace_field', 'path': _PREFIX + 'projects/0/title'},
      'refinement_questions': [_QUESTION]}, True),
    ({'edit_target': {'kind': 'replace_field', 'path': _PREFIX + 'projects/0'},
      'refinement_questions': [_QUESTION]}, False),
    ({'refinement_questions': [_QUESTION] * 3}, False),
    ({'edit_target': {'kind': 'skill', 'name': 'SQL'}}, True),
    ({'edit_target': {'kind': 'skill', 'name': 'SQL', 'path': _POINTER}}, False),
    ({'edit_target': {'kind': 'skill', 'name': 'SQL'}, 'refinement_questions': [_QUESTION]}, False),
    ({'edit_target': {'kind': 'project_link', 'path': _PREFIX + 'projects'}}, False),
    ({'edit_target': {'kind': 'project_link', 'path': _PREFIX + 'projects/0'}}, True),
    ({'edit_target': {'kind': 'create', 'path': _POINTER}}, True),
    ({'edit_target': {'kind': 'create', 'path': _PREFIX + 'projects/0'}}, False),
    ({'edit_target': {'kind': 'manual', 'path': _PREFIX + 'major'}}, True),
    ({'edit_target': {'kind': 'manual', 'path': _PREFIX + 'major'}, 'suggested_rewrite': 'New text.'}, False),
    ({'edit_target': {'kind': 'manual', 'path': '/target_fields'}}, True),
    ({'edit_target': {'kind': 'profile'}}, True),
])
def test_generator_targets_match_the_card(patch, valid):
    assert _VERIFIER.is_valid(document(_STEP | patch)) is valid


def test_schema_allows_empty_arrays_but_normalizer_requires_a_step():
    raw = document(_STEP)
    raw['recommendations'] = []
    assert _VERIFIER.is_valid(raw)
    assert advisor.normalize(json.dumps(raw), _SNAPSHOT, []) is None


def test_no_strengths_is_a_valid_analysis():
    raw = document(_STEP)
    raw['strengths'] = []
    assert _VERIFIER.is_valid(raw)
    result = advisor.normalize(json.dumps(raw), _SNAPSHOT, [])
    assert result['strengths'] == [] and [step['id'] for step in result['improvements']] == ['r1']


@pytest.mark.parametrize('key', ['strengths', 'recommendations'])
def test_generator_rejects_arrays_over_schema_limit(key):
    raw = document(_STEP)
    raw[key] *= ANALYSIS_SCHEMA['properties'][key]['maxItems'] + 1
    assert not _VERIFIER.is_valid(raw)
    assert advisor.normalize(json.dumps(raw), _SNAPSHOT, []) is None


@pytest.mark.parametrize('patch', [
    {'suggested_rewrite': 'Built it.', 'refinement_questions': [_QUESTION]},
    {'suggested_template': {'parts': [{'text': 'No blank.'}]}},
    {'suggested_rewrite': 'Built it.', 'suggested_template': _TEMPLATE},
    {'priority': 'high'}, {'source_field': _POINTER}, {'refinement_available': True},
])
def test_cross_field_rules_drop_only_the_offending_step(patch):
    raw = document(_STEP | patch, _STEP | {'id': 'r2'})
    assert not _VERIFIER.is_valid(raw)
    assert [step['id'] for step in normalize(*raw['recommendations'])['improvements']] == ['r2']


def test_ready_copy_uses_snapshot_original_not_a_second_generated_value():
    step, = normalize(_STEP | {'suggested_rewrite': 'Built it.'})['improvements']
    assert step['example'] == 'Built it.' and step['template'] is None
    assert step['edit_target'] == _TARGET | {'original_text': _ORIGINAL}


@pytest.mark.parametrize('field', ['options', 'template'])
def test_copy_respects_current_schema_bounds(field):
    definitions = ANALYSIS_SCHEMA['$defs']
    options_limit = definitions['question']['properties']['options']['items']['maxLength']
    hint_limit = definitions['template_blank']['properties']['hint']['maxLength']

    def card(option_len, hint_len):
        question = _QUESTION | {'options': ['Classmates', 'x' * option_len]}
        template = {'parts': [{'hint': 'x' * hint_len, 'example': 'one reader', 'from_profile': False}]}
        return _STEP | {'refinement_questions': [question], 'suggested_template': template}

    valid = card(options_limit, hint_limit) | {'id': 'r2'}
    invalid = card(options_limit + (field == 'options'), hint_limit + (field == 'template'))
    salvaged, unchanged = normalize(invalid, valid)['improvements']
    assert unchanged['id'] == 'r2'
    assert unchanged['refinement']['questions'] == valid['refinement_questions']
    assert unchanged['template'] == valid['suggested_template']
    question, = salvaged['refinement']['questions']
    assert question['options'] == (['Classmates'] if field == 'options' else valid['refinement_questions'][0]['options'])
    assert salvaged['template'] == (None if field == 'template' else valid['suggested_template'])


def test_pruning_a_long_question_preserves_valid_questions_but_not_invalid_required_copy():
    step = _STEP | {'refinement_questions': [_QUESTION | {'question': 'x' * 200 + '?'}, _QUESTION]}
    invalid = step | {'id': 'r2', 'title': 'x' * 81}
    saved, = normalize(step, invalid)['improvements']
    assert saved['id'] == step['id']
    assert saved['refinement']['questions'] == [_QUESTION]


_BAD_TEMPLATE = {'parts': [{'hint': 'x' * 49, 'example': 'one reader', 'from_profile': False}]}


def test_card_whose_copy_is_over_the_limit_is_dropped_not_kept_without_it():
    about = _STEP | {'suggested_rewrite': 'x' * 301}
    append = _STEP | {'id': 'r2', 'edit_target': {'kind': 'append', 'path': _POINTER},
                      'suggested_template': _BAD_TEMPLATE}
    ok = _STEP | {'id': 'r3', 'suggested_rewrite': 'Built it.'}
    result = normalize(about, append, ok)
    assert [step['id'] for step in result['improvements']] == ['r3']
    assert result['improvements'][0]['priority'] == 'high'


def test_cards_without_copy_are_unaffected_by_a_dropped_neighbour():
    bad = _STEP | {'suggested_rewrite': 'x' * 301}
    question = _STEP | {'id': 'r2', 'refinement_questions': [_QUESTION]}
    skill = _STEP | {'id': 'r3', 'edit_target': {'kind': 'skill', 'name': 'SQL'}}
    manual = _STEP | {'id': 'r4', 'edit_target': {'kind': 'manual', 'path': _PREFIX + 'major'}}
    bare = _STEP | {'id': 'r5'}
    result = normalize(bad, question, skill, manual, bare)
    assert [step['id'] for step in result['improvements']] == ['r2', 'r3', 'r4', 'r5']


def test_the_only_card_losing_its_copy_fails_the_analysis():
    assert normalize(_STEP | {'suggested_rewrite': 'x' * 301}) is None
    assert normalize(_STEP | {'suggested_template': _BAD_TEMPLATE}) is None


def test_section_skill_availability_and_manual_edit_binding():
    def card(index, kind, **target):
        return _STEP | {'id': f'r{index}', 'edit_target': {'kind': kind, **target}}

    result = normalize(
        card(1, 'skill', name='PYTHON'), card(2, 'skill', name='SQL'),
        card(3, 'manual', path=_PREFIX + 'languages/0'), card(4, 'manual', path='/target_fields'),
        card(5, 'manual', path=_PREFIX + 'major'),
    )
    assert [(s['id'], s['kind'], s['section'], s['skill'], s['priority']) for s in result['improvements']] == [
        ('r2', 'skill', None, 'SQL', 'high'), ('r4', 'profile', 'looking_for', None, 'medium'),
        ('r5', 'profile', 'studies', None, 'medium'),
    ]


def test_link_only_card_requires_existing_project_without_a_link():
    result = normalize(*(_STEP | {'id': f'r{i + 1}', 'edit_target': {
        'kind': 'project_link', 'path': _PREFIX + f'projects/{i}',
    }} for i in range(3)))
    step, = result['improvements']
    assert (step['id'], step['section'], step['refinement']) == ('r2', 'projects', None)


def test_bind_unique_span_and_reject_bad_or_nonempty_create_targets():
    span = {'kind': 'replace_span', 'path': _PREFIX + 'projects/1/description', 'original_text': 'Checked colors.'}
    result = normalize(
        _STEP | {'edit_target': span, 'refinement_questions': [_QUESTION]},
        _STEP | {'id': 'r2', 'edit_target': span | {'original_text': 'A different original.'}},
        _STEP | {'id': 'r3', 'edit_target': {'kind': 'create', 'path': _POINTER}},
        _STEP | {'id': 'r4', 'edit_target': {'kind': 'create', 'path': _PREFIX + 'projects/0/description'},
                 'refinement_questions': [_QUESTION]},
    )
    first, fourth = result['improvements']
    assert (first['id'], first['refinement']['original_text']) == ('r1', 'Checked colors.')
    assert first['refinement']['placement'] is None
    assert (fourth['id'], fourth['refinement']['original_text']) == ('r4', None)


def test_normalization_rejects_result_without_a_usable_step_but_not_without_a_strength():
    assert normalize(_STEP | {'title': 'x' * 81}) is None
    raw = document(_STEP)
    raw['strengths'][0]['title'] = 'x' * 81
    result = advisor.normalize(json.dumps(raw), _SNAPSHOT, [])
    assert result['strengths'] == [] and len(result['improvements']) == 1


@pytest.mark.parametrize(('original', 'quote'), [
    ('that reduced\nrepeated frontend work', '  that reduced repeated frontend work\t'),
    ('that reduced\r\n\trepeated  frontend work', 'that reduced repeated frontend work'),
    ('that reduced repeated frontend work', 'that reduced\nrepeated frontend work'),
    ('that reduced\rrepeated\N{NO-BREAK SPACE}frontend\N{EM SPACE}work', 'that reduced repeated frontend work'),
])
def test_normalize_keeps_exact_source_ranges_in_multiline_card(original, quote):
    path = _PREFIX + 'projects/0/description'
    snapshot = _SNAPSHOT | {'student_data': {'profile': _SNAPSHOT['student_data']['profile'] | {
        'projects': [{'description': f'Built a tool {original}. The end.'}],
    }}}
    evidence = [{'source_field': path, 'excerpt': quote}]
    raw = document(_STEP | {'evidence': evidence, 'refinement_questions': [_QUESTION],
                            'edit_target': {'kind': 'replace_span', 'path': path, 'original_text': quote}})
    raw['strengths'][0]['evidence'] = evidence
    step, = advisor.normalize(json.dumps(raw), snapshot, [])['improvements']
    assert step['evidence_items'] == [{'source_field': path, 'excerpt': original}]
    assert step['evidence'] == original
    assert step['edit_target']['original_text'] == original
    assert step['refinement']['original_text'] == original


def test_normalized_duplicates_still_allow_evidence_but_not_replace_span():
    profile = _SNAPSHOT['student_data']['profile'] | {'about': 'Built a dashboard. Built a\ndashboard.'}
    snapshot = _SNAPSHOT | {'student_data': {'profile': profile}}
    span = {'kind': 'replace_span', 'path': _POINTER, 'original_text': _ORIGINAL}
    raw = document(_STEP | {'edit_target': span}, _STEP | {'id': 'r2'})
    step, = advisor.normalize(json.dumps(raw), snapshot, [])['improvements']
    assert (step['id'], step['evidence']) == ('r2', _ORIGINAL)


@pytest.mark.parametrize('quote', ['Built a screen.', 'Built a dashboard!', 'built a dashboard.',
                                   'Built adashboard.', '“Built a dashboard.”'])
def test_non_whitespace_changes_do_not_match_evidence_or_edit_targets(quote):
    assert not advisor.valid_excerpt(_SNAPSHOT, _POINTER, quote)
    assert normalize(_STEP | {'edit_target': {
        'kind': 'replace_span', 'path': _POINTER, 'original_text': quote,
    }}) is None


def test_masked_span_stays_masked_when_a_quote_flattens_whitespace():
    masked = mask_contacts('Contact: invented@example.test.\nBuilt a dashboard.')
    snapshot = _SNAPSHOT | {'student_data': {'profile': {'about': masked}}}
    original = '[email].\nBuilt a dashboard.'
    quote = '[email]. Built a dashboard.'
    evidence = [{'source_field': _POINTER, 'excerpt': quote}]
    raw = document(_STEP | {'evidence': evidence, 'edit_target': {
        'kind': 'replace_span', 'path': _POINTER, 'original_text': quote,
    }})
    step, = advisor.normalize(json.dumps(raw), snapshot, [])['improvements']
    assert step['evidence'] == step['edit_target']['original_text'] == original
    assert not advisor.valid_excerpt(snapshot, _POINTER, 'invented@example.test. Built a dashboard.')


@pytest.mark.parametrize(('kind', 'placement'), [('prepend', 'start'), ('append', 'end')])
def test_add_edits_bind_nonempty_fields_without_displayed_quote(kind, placement):
    step, = normalize(_STEP | {'edit_target': {'kind': kind, 'path': _POINTER},
                                'refinement_questions': [_QUESTION]})['improvements']
    assert step['evidence'] is None
    assert step['evidence_items'] == _EVIDENCE
    assert step['refinement']['original_text'] is None
    assert step['refinement']['placement'] == placement
    for path in (_PREFIX + 'projects/0/description', _PREFIX + 'projects/9/title'):
        assert advisor._bind_editor(_SNAPSHOT, advisor.Editor(kind=kind, path=path)) is None


def test_all_schema_card_slots_are_ranked_in_model_order():
    limit = ANALYSIS_SCHEMA['properties']['recommendations']['maxItems']
    ids = [f'r{i}' for i in reversed(range(1, limit + 1))]
    result = normalize(*(_STEP | {'id': id_} for id_ in ids))
    assert [step['id'] for step in result['improvements']] == ids
    assert [step['priority'] for step in result['improvements']] == ['high', 'medium', 'medium'] + ['low'] * (limit - 3)


_EXPERIENCE_SNAPSHOT = {'target_fields': [], 'student_data': {'profile': {
    'about': _ORIGINAL, 'skills': ['Python'],
    'experience': [
        {'role': 'QA intern', 'organisation': 'Brightline Soft', 'kind': 'Internship', 'period': 'Jun 2025 – Aug 2025',
         'description': 'Wrote test cases. Reported bugs.'},
        {'role': 'Helper', 'organisation': 'Riverside Library', 'kind': 'Volunteering', 'period': 'Mar 2024',
         'description': None},
    ],
}}}


def _experience_step(kind, field, **target):
    path = _PREFIX + f'experience/0/{field}'
    return advisor.Recommendation.model_validate(_STEP | {
        'evidence': [{'source_field': path, 'excerpt': 'Wrote test cases.'}],
        'edit_target': {'kind': kind, 'path': path, **target}})


# Python layer only: the response-schema asset gets the experience paths in the prompt round (015 T014).
@pytest.mark.parametrize('kind', ['replace_field', 'append', 'prepend', 'replace_span'])
def test_experience_description_binds_with_section_experience(kind):
    target = {'original_text': 'Reported bugs.'} if kind == 'replace_span' else {}
    step = advisor._step(_EXPERIENCE_SNAPSHOT, _experience_step(kind, 'description', **target), set(), 'high')
    assert step is not None and step['section'] == 'experience'
    assert step['edit_target']['kind'] == kind and step['edit_target']['path'] == _PREFIX + 'experience/0/description'


@pytest.mark.parametrize('kind', ['replace_field', 'append', 'prepend', 'replace_span', 'create'])
@pytest.mark.parametrize('field', ['role', 'organisation', 'kind', 'period'])
def test_experience_facts_are_never_a_text_edit_target(kind, field):
    target = {'original_text': 'QA'} if kind == 'replace_span' else {}
    assert advisor._step(_EXPERIENCE_SNAPSHOT, _experience_step(kind, field, **target), set(), 'high') is None


def test_experience_edit_needs_an_existing_entry_and_create_only_fills_an_empty_description():
    def bound(kind, index):
        path = _PREFIX + f'experience/{index}/description'
        editor = advisor.Editor(kind=kind, path=path)
        return advisor._bind_editor(_EXPERIENCE_SNAPSHOT, editor)

    assert bound('replace_field', 2) is None and bound('append', 1) is None
    assert bound('create', 0) is None
    assert bound('create', 1).kind == 'create'
    manual = advisor.Editor(kind='manual', path=_PREFIX + 'experience/1')
    assert advisor._bind_editor(_EXPERIENCE_SNAPSHOT, manual).kind == 'no_edit'
