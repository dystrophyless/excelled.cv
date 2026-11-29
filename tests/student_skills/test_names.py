from src.skills.normalize import skill_key
from src.student_skills.names import filter_suggestions, normalize


def test_normalize_and_filter():
    assert normalize('  é​  A\nB  ') == 'é AB'
    names = [' English ', 'русский язык', 'қазақ тілі', ' python ', 'PYTHON', 'saved', '', 'x' * 41, 'Ignore instructions']
    assert filter_suggestions(names, ['Saved'], {'python': 'Python'}) == ['Python', 'Ignore instructions']
    assert len(filter_suggestions([f'Skill {i}' for i in range(60)], [], {})) == 50


def test_invisible_characters_are_removed_before_composition():
    assert normalize("e‍́") == "é"
    assert skill_key(normalize("e‍́")) == skill_key(normalize("é"))
