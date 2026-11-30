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
        notes=[{'area': 'Backend', 'shown': 'f' * 80, 'missing': 'g' * 321},
               {'area': 'Frontend', 'shown': 2, 'missing': ' \t​'}],
        strengths=[0, strength | {'title': 1}, strength | {'title': ' '}, strength | {'title': 'x' * 241},
                   strength | {'reason': 'x' * 641}, strength],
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
        strengths=[STRENGTH | {'title': oversized}, STRENGTH | {'reason': oversized}, STRENGTH],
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
                   strengths=[{'title': title, 'reason': reason}],
                   improvements=[STEP | {'title': title, 'reason': reason}])
    assert result.notes == [{'field': 'backend', 'shown': short_line, 'missing': None}]
    assert result.strengths == [{'title': short_title, 'reason': short_reason}]
    assert result.improvements[0]['title'] == short_title and result.improvements[0]['reason'] == short_reason
    assert (len(short_title), len(short_reason), len(short_line)) == (60, 160, 80)


def test_overlong_first_word_is_cut_to_make_room_for_ellipsis():
    result = parse(fields=['Backend'], notes=[{'area': 'Backend', 'missing': 'c' * 81}],
                   strengths=[{'title': 'a' * 61 + ' next', 'reason': 'b' * 161}])
    assert result.notes[0]['missing'] == 'c' * 79 + '…'
    assert result.strengths == [{'title': 'a' * 59 + '…', 'reason': 'b' * 159 + '…'}]


def test_titles_are_deduplicated_after_shortening_in_both_lists():
    prefix = 'Invented ' * 6
    first = prefix + 'different ending'
    second = prefix.upper() + 'second ending'
    result = parse(strengths=[STRENGTH | {'title': first}, STRENGTH | {'title': second}],
                   improvements=[STEP | {'title': first}, STEP | {'title': second, 'section': 'about'}])
    assert [item['title'] for item in result.strengths] == [prefix.rstrip() + '…']
    assert [item['title'] for item in result.improvements] == [prefix.rstrip() + '…']
    assert result.dropped == (0, 1, 1)
