import json

from src.catalog.enums import VacancyField
from src.profile_analysis import advisor
from src.profile_analysis.assets import ANALYSIS_SCHEMA


_PREFIX = '/student_data/profile/'
_PATH = _PREFIX + 'projects/0/description'
_LINE = 'I checked the flags against the trail map.'
_SNAPSHOT = {'student_data': {'profile': {
    'about': None, 'projects': [{'description': f'- {_LINE} ' + 'x' * 221, 'has_link': False}],
}}}
_EVIDENCE = [{'source_field': _PATH, 'excerpt': _LINE}]
_STEP = {
    'id': 'r1', 'title': 'Clarify the flag check', 'observation': 'The description names the trail map.',
    'actionable_recommendation': 'Explain what the check compared.', 'evidence': _EVIDENCE,
    'edit_target': {'kind': 'replace_field', 'path': _PATH},
}
_QUESTION = {'question': 'Which flags did you check, if any?', 'dimension': 'context'}


def _normalize(*steps, field_notes=()):
    return advisor.normalize(json.dumps({
        'field_notes': list(field_notes), 'recommendations': steps,
        'strengths': [{'title': 'Trail map', 'observation': 'You describe checking flags.', 'evidence': _EVIDENCE}],
    }), _SNAPSHOT, [VacancyField.backend])


def test_analysis_keeps_model_order_and_drops_only_overlong_copy():
    definitions = ANALYSIS_SCHEMA['$defs']
    title_limit = definitions['title']['maxLength']
    rewrite_limit = definitions['card']['properties']['suggested_rewrite']['maxLength']
    assessment_limit = definitions['field_note']['properties']['assessment']['maxLength']
    rewrite = 'x' * rewrite_limit
    result = _normalize(
        _STEP | {'title': 'x' * (title_limit + 1)},
        _STEP | {'id': 'r3', 'suggested_rewrite': 'x' * (rewrite_limit + 1)},
        _STEP | {'id': 'r4', 'suggested_rewrite': rewrite},
        _STEP | {'id': 'r2'},
        field_notes=[{'field': 'Backend', 'assessment': 'x' * (assessment_limit + 1)}],
    )
    assert result['notes'] == [{'field': VacancyField.backend, 'assessment': None}]
    assert result['strengths']
    assert [(s['id'], s['priority'], s['example']) for s in result['improvements']] == [
        ('r4', 'high', rewrite), ('r2', 'medium', None),
    ]  # r3 lost its over-limit copy, so the whole card is dropped


def test_manual_text_target_enables_questions_and_keeps_the_bounded_exact_quote():
    result = _normalize(_STEP | {'refinement_questions': [_QUESTION]})
    step, = result['improvements']
    assert step['section'] == 'projects'
    assert step['example'] is None
    assert step['refinement']['original_text'] == _SNAPSHOT['student_data']['profile']['projects'][0]['description']
    assert step['evidence'] == _LINE


def test_evidence_pointer_does_not_route_edit_or_quote_an_empty_text_target():
    result = _normalize(_STEP | {'edit_target': {'kind': 'create', 'path': _PREFIX + 'about'}})
    step, = result['improvements']
    assert (step['section'], step['evidence'], step['evidence_items']) == ('about', None, _EVIDENCE)
