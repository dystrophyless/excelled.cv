from dataclasses import dataclass, field
from datetime import datetime
from fractions import Fraction
from typing import Iterable

from src.skills.normalize import skill_key

MIN_PERCENT = 25
MAX_MATCHES = 10


def match_rank_key(percent: int, published_at: datetime | int, vacancy_id: int) -> tuple[int, datetime | int, int]:
    """Sort descending: highest percent, newest publication, largest ID."""
    return percent, published_at, vacancy_id


@dataclass
class SkillSplit:
    have: list[str] = field(default_factory=list)
    lack: list[str] = field(default_factory=list)


@dataclass
class Score:
    percent: int
    field_match: bool
    required: SkillSplit
    nice: SkillSplit


def score(student_skills: Iterable[str], looking_for_fields: Iterable[str],
          opportunity_skills: Iterable[tuple[str, str, str]], opportunity_field: str) -> Score | None:
    student_keys = {skill_key(key) for key in student_skills}
    groups = {"required": SkillSplit(), "nice": SkillSplit()}
    seen: set[str] = set()
    for key, name, kind in opportunity_skills:
        key = skill_key(key)
        if key in seen:
            continue
        seen.add(key)
        split = groups[kind]
        (split.have if key in student_keys else split.lack).append(name)
    required, nice = groups["required"], groups["nice"]
    required_count = len(required.have) + len(required.lack)
    nice_count = len(nice.have) + len(nice.lack)
    if not required_count and not nice_count:
        return None
    field_match = opportunity_field in looking_for_fields
    points = Fraction(10 if field_match else 0)
    if required_count:
        points += Fraction((70 if nice_count else 90) * len(required.have), required_count)
    if nice_count:
        points += Fraction((20 if required_count else 90) * len(nice.have), nice_count)
    return Score((points.numerator * 2 + points.denominator) // (2 * points.denominator), field_match, required, nice)
