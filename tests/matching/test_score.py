import pytest

from src.matching.score import score
from src.skills.normalize import skill_key


def skills(required=(), nice=()):
    return [(skill_key(name), name, kind) for kind, names in (("required", required), ("nice", nice)) for name in names]


@pytest.mark.parametrize("student,required,nice,field,expected", [
    (["Python", "SQL", "Git"], ["Python", "SQL"], ["Docker"], "Backend", 80),
    (["Python", "SQL", "Git"], ["SQL", "Excel"], ["Python"], "Data", 55),
    (["Python", "SQL", "Git"], ["Figma"], [], "Design", 0),
    (["Python", "SQL", "Git"], ["Python", "SQL"], [], "Backend", 100),
    (["Python", "Git"], ["Python", "SQL"], ["Docker"], "Backend", 45),
    (["Python", "Git"], ["SQL", "Excel"], ["Python"], "Data", 20),
    (["Python", "Git"], ["Python", "SQL"], [], "Backend", 55),
])
def test_quickstart(student, required, nice, field, expected):
    result = score(student, ["Backend"], skills(required, nice), field)
    assert result.percent == expected


def test_no_skills():
    assert score(["Python"], ["Backend"], [], "Backend") is None


def test_nice_only_and_field():
    result = score(["python"], ["Backend"], skills(nice=["Python", "Docker"]), "Backend")
    assert result.percent == 55
    assert result.field_match is True
    assert result.nice.have == ["Python"]
    assert result.nice.lack == ["Docker"]


def test_half_up_and_required_split():
    result = score(["one"], [], skills(required=["One", "Two", "Three", "Four"]), "Backend")
    assert result.percent == 23
    assert result.required.have == ["One"]
    assert result.required.lack == ["Two", "Three", "Four"]


def test_duplicate_keys_and_normalization():
    result = score(["  PYTHON  "], [], [("python", "Python", "required"), (" PYTHON ", "PYTHON", "required"), ("sql", "SQL", "required")], "Backend")
    assert result.percent == 45
    assert result.required.have == ["Python"]
    assert result.required.lack == ["SQL"]


@pytest.mark.parametrize("field", ["backend", "finance"])
def test_field_bonus_is_equal_for_it_and_non_it(field):
    result = score(["Excel"], [field], skills(required=["Excel", "Analysis"]), field)
    assert result.percent == 55
    assert result.field_match is True
