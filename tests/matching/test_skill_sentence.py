import pytest

from src.matching.score import Score, SkillSplit
from src.matching.skill_sentence import skill_sentence


@pytest.mark.parametrize("required,nice,expected", [
    ((["Python", "SQL"], []), ([], ["Docker"]), "All required skills are on your profile: Python and SQL."),
    (([], []), (["Python"], []), "All nice-to-have skills are on your profile: Python."),
    ((["Python"], ["SQL"]), (["Docker"], ["Git"]), "Python and Docker are on your profile; SQL is not."),
    ((["Python"], ["SQL", "Docker"]), ([], []), "Python is on your profile; SQL and Docker are not."),
    (([], []), (["Python"], ["SQL"]), "Python is on your profile; SQL is not."),
    (([], ["Python"]), ([], ["SQL"]), "None of this role's skills are on your profile yet."),
    ((["A", "B", "C", "D", "E"], ["F", "G", "H", "I", "J"]), ([], []),
     "A, B, C and 2 more are on your profile; F, G, H and 2 more are not."),
    ((["A", "B", "C", "D"], []), ([], []),
     "All required skills are on your profile: A, B, C and 1 more."),
    ((["A", "B", "C"], []), ([], []), "All required skills are on your profile: A, B and C."),
])
def test_skill_sentence(required, nice, expected):
    value = Score(0, False, SkillSplit(*required), SkillSplit(*nice))
    assert skill_sentence(value) == expected
