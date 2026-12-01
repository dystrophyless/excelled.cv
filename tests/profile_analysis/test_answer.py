import json

import pytest

from src.profile_analysis import answer as module
from src.profile_analysis.answer import InvalidAnswer, parse_answer

STRENGTH = {'title': 'You built a bot', 'evidence': 'Your project used Python.'}
STEP = {'title': 'Describe the result', 'reason': 'It shows the result.', 'kind': 'profile',
        'section': 'projects', 'skill': None, 'priority': 'high', 'evidence': None,
        'issue': 'No outcome is described.', 'action': 'Say what changed.', 'example': None}


def parse(*, notes=(), strengths=(STRENGTH,), improvements=(STEP,), fields=(), skills=()):
    return parse_answer(json.dumps({'notes': list(notes), 'strengths': list(strengths), 'profile_steps': [i for i in improvements if not isinstance(i, dict) or i.get('kind') != 'skill'],
                                    'skill_steps': [i for i in improvements if isinstance(i, dict) and i.get('kind') == 'skill']}),
                        fields=fields, skills=skills)


@pytest.mark.parametrize('bad', [
    'bad', 'null', '[]', '{}', '{"notes":[],"strengths":[]}', '{"notes":{},"strengths":[],"improvements":[]}',
    '{"notes":[],"strengths":null,"improvements":[]}', '{"notes":[],"strengths":[],"improvements":0}',
])
def test_invalid_envelope(bad):
    with pytest.raises(InvalidAnswer):
        parse_answer(bad, fields=(), skills=())


@pytest.mark.parametrize(('strengths', 'steps'), [((), (STEP,)), ((STRENGTH,), ()), ((), ())])
def test_both_strength_and_step_required(strengths, steps):
    with pytest.raises(InvalidAnswer):
        parse(strengths=strengths, improvements=steps)


def skill(name, title):
    return STEP | {'kind': 'skill', 'section': None, 'skill': name, 'title': title}


def test_limits_and_types():
    strength = {'title': 'a' * 60, 'evidence': 'b' * 160}
    step = skill('c' * 40, 'd' * 60) | {'reason': 'e' * 160, 'section': None}
    answer = parse(
        fields=['Backend', 'Frontend', 'Mobile'],
        notes=[{'area': 'Backend', 'shown': 'f' * 80, 'missing': 'g' * 321},
               {'area': 'Frontend', 'shown': 2, 'missing': ' \t​'}],
        strengths=[0, strength | {'title': 1}, strength | {'title': ' '}, strength | {'title': 'x' * 241},
                   strength | {'evidence': 'x' * 641}, strength],
        improvements=[False, step | {'kind': 1}, step | {'section': []}, step | {'skill': 'c' * 41},
                      step | {'reason': 'x' * 641}, step | {'title': 'x' * 241}, step | {'reason': ' '}, step],
    )
    assert answer.notes == [
        {'field': 'backend', 'shown': 'f' * 80, 'missing': None},
        {'field': 'frontend', 'shown': None, 'missing': None},
        {'field': 'mobile', 'shown': None, 'missing': None},
    ]
    assert answer.strengths == [strength]
    assert answer.improvements == [step | {'id': 's1'}]


def test_filter_normalize_dedupe_and_cap():
    first = STEP | {'title': ' Café   result​ ', 'ignored': ['extra']}
    second = skill(' Docker   Compose ', 'Learn Docker Compose')
    later = [skill(f'Tool {i}', f'Learn tool {i}') for i in range(6)]
    answer = parse(
        strengths=[STRENGTH, STRENGTH | {'title': 'YOU BUILT A BOT', 'evidence': 'Duplicate'},
                   *(STRENGTH | {'title': f'Other {i}'} for i in range(6))],
        skills=['NODE.JS'],
        improvements=[{'kind': 'skill', 'title': 'No target', 'evidence': 'No target'},
                      STEP | {'section': None}, STEP | {'section': 'looking_for'},
                      skill(' node.js ', 'Already listed'), first, second,
                      STEP | {'title': 'Duplicate section'}, skill('docker compose', 'Duplicate skill'),
                      STEP | {'section': 'about', 'title': 'CAFÉ RESULT'}, *later],
    )
    assert answer.notes == []
    assert answer.strengths == [STRENGTH, *(STRENGTH | {'title': f'Other {i}'} for i in range(4))]
    assert answer.improvements == [
        STEP | {'id': 's1', 'title': 'Café result'},
        second | {'id': 's2', 'skill': 'Docker Compose', 'section': None},
        *(item | {'id': f's{i}', 'section': None} for i, item in enumerate(later[:3], 3)),
    ]


@pytest.mark.parametrize('area', ['Backend', 'backend', 'BACKEND', ' Backend ', 'Ba​ckend'])
def test_notes_matched_in_profile_order_with_first_winning(area):
    answer = parse(fields=['Backend', 'Mobile', 'Frontend'], notes=[
        {'area': 'UI/UX Design', 'shown': 'not chosen'},
        {'area': 'Frontend', 'missing': ' Add   project details. '},
        {'area': area, 'shown': 'Your project uses SQL.'},
        {'area': 'Backend', 'shown': 'Duplicate'},
    ], improvements=[STEP | {'section': 'looking_for'}])
    assert answer.notes == [
        {'field': 'backend', 'shown': 'Your project uses SQL.', 'missing': None},
        {'field': 'mobile', 'shown': None, 'missing': None},
        {'field': 'frontend', 'shown': None, 'missing': 'Add project details.'},
    ]
    assert answer.improvements[0]['section'] == 'looking_for'


def test_notes_do_not_match_profile_fields_or_the_legacy_property():
    result = parse(fields=['Backend'], notes=[
        {'area': 'university', 'shown': 'Astana IT University'},
        {'field': 'Backend', 'shown': 'Legacy note.'},
    ])
    assert result.notes == [{'field': 'backend', 'shown': None, 'missing': None}]
    assert result.dropped == (2, 0, 0)


def test_overlong_raw_values_are_dropped_before_normalization(monkeypatch):
    normalize = module.normalize
    oversized = 'a' + '\u0301\u0316' * 1_000

    def bounded(value):
        assert len(value) <= 4 * 160
        return normalize(value)

    monkeypatch.setattr(module, 'normalize', bounded)
    padded = 'A' + ' ' * (4 * 80 - 1)
    result = parse(
        notes=[{'area': oversized}, {'area': 'Backend', 'shown': oversized, 'missing': padded},
               {'area': 'Frontend', 'shown': padded, 'missing': oversized}],
        fields=['Backend', 'Frontend'],
        strengths=[STRENGTH | {'title': oversized}, STRENGTH | {'evidence': oversized}, STRENGTH],
        improvements=[STEP | {'kind': oversized}, STEP | {'section': oversized},
                      STEP | {'title': oversized}, STEP | {'reason': oversized},
                      skill(oversized, 'Try another skill'), STEP],
    )
    assert result.notes == [{'field': 'backend', 'shown': None, 'missing': 'A'},
                            {'field': 'frontend', 'shown': 'A', 'missing': None}]
    assert result.dropped == (1, 2, 5)


def test_note_field_raw_cap_uses_longest_catalog_name():
    label = 'Data Science (incl. ML)'
    limit = 4 * len(label)
    name = label.ljust(limit)
    result = parse(fields=[label], notes=[{'area': name + ' ', 'shown': 'Over cap.'},
                                         {'area': name, 'shown': 'At cap.'}])
    assert result.notes == [{'field': 'data_science', 'shown': 'At cap.', 'missing': None}]
    assert result.dropped == (1, 0, 0)


def test_notes_are_not_matched_when_no_fields_requested(monkeypatch):
    normalize = module.normalize

    def without_note(value):
        assert value != 'Backend'
        return normalize(value)

    monkeypatch.setattr(module, 'normalize', without_note)
    result = parse(notes=[{'area': 'Backend', 'shown': 'Unexpected note.'}, None])
    assert result.notes == []
    assert result.dropped == (2, 0, 0)


def test_step_enums_require_exact_matches():
    result = parse(improvements=[STEP | {'kind': 'Profile'}, STEP | {'kind': ' profile '},
                                 STEP | {'section': 'Projects'}, STEP | {'section': ' projects '}, STEP])
    assert result.improvements == [STEP | {'id': 's1', 'skill': None}]
    assert result.dropped == (0, 0, 4)


def test_note_matches_distinct_catalog_key():
    result = parse(fields=['UI/UX Design'], notes=[{'area': ' DESIGN ', 'missing': 'Describe your prototype.'}])
    assert result.notes == [{'field': 'design', 'shown': None, 'missing': 'Describe your prototype.'}]


@pytest.mark.parametrize('multiple', [1, 4])
def test_over_limit_text_is_shortened_at_word_boundaries(multiple):
    def lines(limit):
        raw_length = limit + 1 if multiple == 1 else limit * multiple
        head = 'Word ' * (limit // 5 - 1) + 'next'
        return head + ' ' + 'x' * (raw_length - len(head) - 1), head + '…'

    title, short_title = lines(60)
    reason, short_reason = lines(160)
    line, short_line = lines(80)
    result = parse(fields=['Backend'], notes=[{'area': 'Backend', 'shown': line}],
                   strengths=[{'title': title, 'evidence': reason}],
                   improvements=[STEP | {'title': title, 'reason': reason}])
    assert result.notes == [{'field': 'backend', 'shown': short_line, 'missing': None}]
    assert result.strengths == [{'title': short_title, 'evidence': short_reason}]
    assert result.improvements[0]['title'] == short_title and result.improvements[0]['reason'] == short_reason
    assert (len(short_title), len(short_reason), len(short_line)) == (60, 160, 80)


def test_overlong_first_word_is_cut_to_make_room_for_ellipsis():
    result = parse(fields=['Backend'], notes=[{'area': 'Backend', 'missing': 'c' * 81}],
                   strengths=[{'title': 'a' * 61 + ' next', 'evidence': 'b' * 161}])
    assert result.notes[0]['missing'] == 'c' * 79 + '…'
    assert result.strengths == [{'title': 'a' * 59 + '…', 'evidence': 'b' * 159 + '…'}]


def test_titles_are_deduplicated_after_shortening_in_both_lists():
    prefix = 'Invented ' * 6
    first = prefix + 'different ending'
    second = prefix.upper() + 'second ending'
    result = parse(strengths=[STRENGTH | {'title': first}, STRENGTH | {'title': second}],
                   improvements=[STEP | {'title': first}, STEP | {'title': second, 'section': 'about'}])
    assert [item['title'] for item in result.strengths] == [prefix.rstrip() + '…']
    assert [item['title'] for item in result.improvements] == [prefix.rstrip() + '…']
    assert result.dropped == (0, 1, 1)


def test_new_advisor_steps_are_ordered_and_keep_evidence():
    strength = {'title': 'Built a bot', 'evidence': 'Your bot stores registrations in PostgreSQL.'}
    step = {'kind': 'profile', 'section': 'projects', 'skill': None, 'priority': 'high', 'title': 'Explain your bot',
            'evidence': 'Stores registrations', 'issue': 'No outcome is described.', 'reason': 'It shows impact.',
            'action': 'Say who used it to register.', 'example': 'Helped [users] register for [events].'}
    low = step | {'title': 'Explain what you build', 'section': 'about', 'priority': 'low',
                  'evidence': None, 'example': None}
    result = parse(fields=['Backend'], notes=[{'area': 'Backend', 'shown': 'a' * 80}],
                   strengths=[strength], improvements=[low, step])
    assert result.notes[0]['shown'] == 'a' * 80
    assert result.strengths == [strength]
    assert result.improvements == [step | {'id': 's1'}, low | {'id': 's2'}]


@pytest.mark.parametrize('key, value', [
    ('priority', 'HIGH'), ('priority', {}), ('issue', None), ('action', []), ('evidence', 123), ('example', False),
    ('action', 'x' * 801), ('example', 'x' * 961),
])
def test_malformed_new_step_is_not_stored(key, value):
    result = parse(improvements=[STEP | {key: value}, STEP])
    assert result.improvements == [STEP | {'id': 's1'}]
    assert result.dropped == (0, 0, 1)


@pytest.mark.parametrize('key', ['priority', 'issue', 'action', 'evidence', 'example'])
def test_missing_new_step_keys_are_not_accepted_from_the_tool(key):
    with pytest.raises(InvalidAnswer):
        parse(improvements=[{name: value for name, value in STEP.items() if name != key}])


def test_priority_order_is_stable_and_applied_before_cap_and_ids():
    result = parse(improvements=[
        *(skill(f'Tool {i}', f'Try tool {i}') | {'priority': 'low'} for i in range(5)),
        STEP | {'priority': 'medium'}, skill('Docker', 'Package your API'), skill('pytest', 'Test your API'),
    ])
    assert [(item['id'], item['priority'], item['title']) for item in result.improvements] == [
        ('s1', 'high', 'Package your API'), ('s2', 'high', 'Test your API'), ('s3', 'medium', STEP['title']),
        ('s4', 'low', 'Try tool 0'), ('s5', 'low', 'Try tool 1'),
    ]


def test_new_text_fields_are_cleaned_and_shortened():
    limits = {'evidence': 160, 'issue': 160, 'reason': 160, 'action': 200, 'example': 240}
    result = parse(improvements=[STEP | {key: '  Word  ' + 'x' * limit for key, limit in limits.items()}])
    assert {key: result.improvements[0][key] for key in limits} == dict.fromkeys(limits, 'Word…')


def test_maps_producer_blocks_to_existing_steps_in_priority_order():
    common = {k: STEP[k] for k in ('title', 'issue', 'reason', 'action', 'priority', 'example')}
    raw = {'notes': [], 'strengths': [STRENGTH], 'review': {'private': 'not returned'},
           'about_edit': [common | {'title': 'Write your introduction', 'priority': 'medium'}],
           'project_edits': [common | {'project': 2, 'kind': 'metric_context', 'evidence': 'You built a bot'}],
           'practice': [{k: v for k, v in common.items() if k != 'example'} |
                        {'project': 2, 'skill': 'Docker', 'title': 'Package your bot', 'priority': 'low', 'evidence': None}]}
    result = parse_answer(json.dumps(raw), fields=(), skills=())
    assert result.improvements == [
        STEP | {'id': 's1', 'evidence': 'You built a bot'},
        STEP | {'id': 's2', 'section': 'about', 'title': 'Write your introduction', 'priority': 'medium'},
        STEP | {'id': 's3', 'kind': 'skill', 'section': None, 'skill': 'Docker',
                'title': 'Package your bot', 'priority': 'low'},
    ]


@pytest.mark.parametrize('bucket', ['about_edit', 'project_edits', 'practice'])
def test_rejects_malformed_producer_bucket(bucket):
    raw = {'notes': [], 'strengths': [STRENGTH], 'about_edit': [], 'project_edits': [], bucket: {}}
    with pytest.raises(InvalidAnswer):
        parse_answer(json.dumps(raw), fields=(), skills=())
