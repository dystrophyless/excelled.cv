from src.matching.score import Score


def _names(names: list[str]) -> str:
    if len(names) > 3:
        return f"{', '.join(names[:3])} and {len(names) - 3} more"
    if len(names) == 1:
        return names[0]
    return f"{', '.join(names[:-1])} and {names[-1]}"


def skill_sentence(score: Score) -> str:
    """Describe the split using displayed names, with Required before Nice in the have list.

    When all Required skills are present, name them and ignore Nice; for a Nice-only role,
    do the same when all Nice skills are present. Otherwise lack means missing Required,
    or missing Nice for a Nice-only role. If nothing is on the profile, say so. Each list
    shows up to three names followed by 'and N more'; use singular verbs for one name.
    """
    required, nice = score.required, score.nice
    has_required = bool(required.have or required.lack)
    if has_required and not required.lack:
        return f"All required skills are on your profile: {_names(required.have)}."
    if not has_required and nice.have and not nice.lack:
        return f"All nice-to-have skills are on your profile: {_names(nice.have)}."
    have = required.have + nice.have
    lack = required.lack if has_required else nice.lack
    if not have:
        return "None of this role's skills are on your profile yet."
    have_verb = "is" if len(have) == 1 else "are"
    lack_verb = "is" if len(lack) == 1 else "are"
    return f"{_names(have)} {have_verb} on your profile; {_names(lack)} {lack_verb} not."
