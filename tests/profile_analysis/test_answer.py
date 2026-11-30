import json

import pytest

from src.profile_analysis import answer as module
from src.profile_analysis.answer import InvalidAnswer, parse_answer

STRENGTH = {'title': 'You built a bot', 'reason': 'Your project used Python.'}
STEP = {'title': 'Describe the result', 'reason': 'Say how many people used it.', 'kind': 'profile', 'section': 'projects'}


def parse(*, notes=(), strengths=(STRENGTH,), improvements=(STEP,), fields=(), skills=()):
    return parse_answer(json.dumps({'notes': list(notes), 'strengths': list(strengths), 'improvements': list(improvements)}),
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
    return {'kind': 'skill', 'skill': name, 'title': title, 'reason': 'Try it in a project.'}


def test_limits_and_types():
    strength = {'title': 'a' * 60, 'reason': 'b' * 160}
    step = skill('c' * 40, 'd' * 60) | {'reason': 'e' * 160, 'section': None}
    answer = parse(
        fields=['Backend', 'Frontend', 'Mobile'],
        notes=[{'field': 'Backend', 'shown': 'f' * 80, 'missing': 'g' * 81},
               {'field': 'Frontend', 'shown': 2, 'missing': ' \t​'}],
        strengths=[0, strength | {'title': 1}, strength | {'title': ' '}, strength | {'title': 'x' * 61},
                   strength | {'reason': 'x' * 161}, strength],
        improvements=[False, step | {'kind': 1}, step | {'section': []}, step | {'skill': 'c' * 41},
                      step | {'reason': 'x' * 161}, step | {'title': 'x' * 61}, step | {'reason': ' '}, step],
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
        strengths=[STRENGTH, STRENGTH | {'title': 'YOU BUILT A BOT', 'reason': 'Duplicate'},
                   *(STRENGTH | {'title': f'Other {i}'} for i in range(6))],
        skills=['NODE.JS'],
        improvements=[{'kind': 'skill', 'title': 'No target', 'reason': 'No target'},
                      STEP | {'section': None}, STEP | {'section': 'looking_for'},
                      skill(' node.js ', 'Already listed'), first, second,
                      STEP | {'title': 'Duplicate section'}, skill('docker compose', 'Duplicate skill'),
                      STEP | {'section': 'about', 'title': 'CAFÉ RESULT'}, *later],
    )
    assert answer.notes == []
    assert answer.strengths == [STRENGTH, *(STRENGTH | {'title': f'Other {i}'} for i in range(4))]
    assert answer.improvements == [
        {'id': 's1', 'kind': 'profile', 'title': 'Café result', 'reason': STEP['reason'], 'skill': None, 'section': 'projects'},
        second | {'id': 's2', 'skill': 'Docker Compose', 'section': None},
        *(item | {'id': f's{i}', 'section': None} for i, item in enumerate(later[:3], 3)),
    ]


def test_notes_matched_in_profile_order_with_first_winning():
    answer = parse(fields=['Backend', 'Mobile', 'Frontend'], notes=[
        {'field': 'UI/UX Design', 'shown': 'not chosen'},
        {'field': 'Frontend', 'missing': ' Add   project details. '},
        {'field': 'Backend', 'shown': 'Your project uses SQL.'},
        {'field': 'Backend', 'shown': 'Duplicate'},
    ], improvements=[STEP | {'section': 'looking_for'}])
    assert answer.notes == [
        {'field': 'backend', 'shown': 'Your project uses SQL.', 'missing': None},
        {'field': 'mobile', 'shown': None, 'missing': None},
        {'field': 'frontend', 'shown': None, 'missing': 'Add project details.'},
    ]
    assert answer.improvements[0]['section'] == 'looking_for'


def test_overlong_raw_values_are_dropped_before_normalization(monkeypatch):
    normalize = module.normalize
    oversized = 'a' + '\u0301\u0316' * 1_000

    def bounded(value):
        assert len(value) <= 4 * 160
        return normalize(value)

    monkeypatch.setattr(module, 'normalize', bounded)
    padded = 'A' + ' ' * (4 * 80 - 1)
    result = parse(
        notes=[{'field': 'Backend', 'shown': oversized, 'missing': padded}], fields=['Backend'],
        strengths=[STRENGTH | {'title': oversized}, STRENGTH | {'reason': oversized}, STRENGTH],
        improvements=[skill(oversized, 'Try another skill'), STEP],
    )
    assert result.notes == [{'field': 'backend', 'shown': None, 'missing': 'A'}]
    assert result.dropped == (0, 2, 1)
