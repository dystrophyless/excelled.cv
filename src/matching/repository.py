"""Read the caller's ranked matches and sentence eligibility from one snapshot (research R3)."""

from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
from typing import Literal

from sqlalchemy import and_, exists, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import SessionMaker
from src.matching.facts import load_student_facts
from src.matching.models import MatchReason, MatchReasonStatus
from src.matching.schemas import MatchOut
from src.matching.score import MAX_MATCHES, MIN_PERCENT, Score, match_rank_key, score
from src.opportunities.read_model import active, application_brief, opportunity_fields, with_live_application
from src.opportunities.schemas import CompanyName, OpportunityItem
from src.profiles.models import CompanyProfile
from src.skills.models import Skill
from src.vacancies.models import Vacancy, VacancySkill
from src.vacancies.repository import load_skill_rows


@dataclass(frozen=True)
class MatchMarkers:
    vacancy_version: int
    profile_version: int
    skills_version: int

    def matches(self, stored: MatchReason) -> bool:
        return (
            self.vacancy_version == stored.vacancy_version
            and self.profile_version == stored.profile_version
            and self.skills_version == stored.skills_version
        )

    @property
    def rev(self) -> str:
        return sha256(f"{self.vacancy_version}:{self.profile_version}:{self.skills_version}".encode("ascii")).hexdigest()


@dataclass(frozen=True)
class MatchPair:
    opportunity: OpportunityItem
    score: Score
    markers: MatchMarkers
    stored_reason: MatchReason | None

    @property
    def rev(self) -> str:
        return self.markers.rev


@dataclass(frozen=True)
class MatchesSnapshot:
    state: Literal["matched", "no_matches", "no_skills"]
    pairs: tuple[MatchPair, ...] = ()


def current_reason(stored: MatchReason | None, markers: MatchMarkers) -> str | None:
    if stored is not None and stored.status == MatchReasonStatus.ready and markers.matches(stored):
        return stored.reason
    return None


def needs_sentence(pair: MatchPair, now: datetime) -> bool:
    stored = pair.stored_reason
    if stored is None:
        return True
    if stored.status == MatchReasonStatus.running:
        return False
    return not pair.markers.matches(stored) or (
        stored.status == MatchReasonStatus.failed
        and stored.attempts < 3
        and stored.retry_at is not None
        and stored.retry_at <= now
    )


async def read_matches(profile_id: int, now: datetime) -> MatchesSnapshot:
    """Use a fresh read-only transaction, independent of the guard or reason writer's session."""
    async with SessionMaker.begin() as db:
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        return await _read_snapshot(db, profile_id, now)


async def _read_snapshot(db: AsyncSession, profile_id: int, now: datetime) -> MatchesSnapshot:
    student = await load_student_facts(db, profile_id)
    if student is None or not student.skills:
        return MatchesSnapshot("no_skills")

    keys = student.skill_keys
    shared_key = exists(
        select(1).select_from(VacancySkill).join(Skill, Skill.id == VacancySkill.skill_id)
        .where(VacancySkill.vacancy_id == Vacancy.id, Skill.key.in_(keys))
        .correlate(Vacancy)
    )
    rows = (await db.execute(
        with_live_application(
            active(now, Vacancy, CompanyProfile.name, MatchReason)
            .outerjoin(MatchReason, and_(MatchReason.profile_id == profile_id, MatchReason.vacancy_id == Vacancy.id)),
            profile_id,
        )
        .where(shared_key)
    )).all()
    skill_rows = await load_skill_rows(db, [row[0].id for row in rows])
    ranked = []
    for row in rows:
        vacancy, company_name, stored = row[:3]
        skills = skill_rows.get(vacancy.id, [])
        result = score(keys, student.looking_for_fields, skills, vacancy.field)
        if result is not None and result.percent >= MIN_PERCENT:
            ranked.append((result, vacancy, company_name, stored, skills, row))
    ranked.sort(key=lambda row: match_rank_key(row[0].percent, row[1].published_at, row[1].id), reverse=True)

    pairs = []
    for result, vacancy, company_name, stored, skills, row in ranked[:MAX_MATCHES]:
        markers = MatchMarkers(vacancy.version, student.profile_version, student.skills_version)
        match = MatchOut.from_score(result, has_skills=True, field_match=result.field_match)
        match.reason = current_reason(stored, markers)
        opportunity = OpportunityItem(
            **opportunity_fields(vacancy, skills, match, application_brief(row)), company=CompanyName(name=company_name),
        )
        pairs.append(MatchPair(opportunity, result, markers, stored))
    return MatchesSnapshot("matched" if pairs else "no_matches", tuple(pairs))
