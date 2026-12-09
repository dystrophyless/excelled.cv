"""Run accounting and consistent, private snapshots of the student's career state."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.career.answers import prefill
from src.career.catalogue import CATALOGUE
from src.career.grounding import StoredDirection, StoredEvidence, worth_exploring, why_text
from src.career.inputs import CareerInputs, SourceRecord, answers_fp, build_records, profile_fp, read_inputs
from src.career.models import CareerAnswers, CareerResult, CareerRun, CareerRunOutcome as Outcome
from src.career.openings import read_openings
from src.career.schemas import Answers, Direction, Evidence, Kind, Last, Limits, Result, Run, Running, State
from src.database import SessionMaker

DAILY_RUNS = 5
RUN_WINDOW = timedelta(hours=24)
_TILES = [Kind(id=kind.id, label=kind.label, description=kind.description, icon=kind.icon) for kind in CATALOGUE.kinds]


def open_runs(profile_id: int):
    return CareerRun.profile_id == profile_id, CareerRun.finished_at.is_(None)


async def allowance(db: AsyncSession, profile_id: int, now: datetime) -> tuple[int, datetime | None]:
    runs = CareerRun
    count, oldest = (await db.execute(select(func.count(), func.min(runs.started_at)).where(
        runs.profile_id == profile_id, runs.started_at > now - RUN_WINDOW,
        or_(runs.outcome == Outcome.done, and_(runs.finished_at.is_(None), runs.deadline_at > now)),
    ))).one()
    return max(0, DAILY_RUNS - count), (oldest + RUN_WINDOW).astimezone(UTC) if oldest else None


def _visible_evidence(item: StoredEvidence, records: dict[SourceRecord, dict[str, Any]], picks: set[str]) -> bool:
    if item['source'] == 'answers':
        return item.get('kind_id') in picks
    # Use the full unmasked record's hash, not row IDs or quote text alone. The label and quote
    # must still match the record after redaction with today's private values.
    record_hash, field = item.get('record_hash'), item.get('field')
    if record_hash is None or field is None:
        return False
    record = records.get(SourceRecord(item['source'], record_hash, item['label']))
    value = record.get(field) if record is not None else None
    return isinstance(value, str) and item['quote'] in value


def _project_direction(stored: StoredDirection, records: dict[SourceRecord, dict[str, Any]],
                       picks: set[str]) -> StoredDirection:
    evidence = [item for item in stored['evidence'] if _visible_evidence(item, records, picks)]
    visible_ids = {item['id'] for item in evidence}
    return {**stored, 'evidence': evidence, 'why_clauses': [
        clause for clause in stored['why_clauses'] if visible_ids.issuperset(clause['support'])
    ]}


async def _result(db: AsyncSession, saved: CareerResult, inputs: CareerInputs, current_answers: Answers | None,
                  now: datetime) -> Result:
    stale = []
    if current_answers is None or saved.answers_fp != answers_fp(current_answers):
        stale.append('answers')
    if saved.profile_fp != profile_fp(inputs, CATALOGUE.version):
        stale.append('profile')
    resolved = [(stored, direction) for stored in saved.directions
                if (direction := CATALOGUE.directions_by_id.get(stored['id'])) is not None]
    openings = await read_openings(db, [direction for _, direction in resolved], inputs, now)
    directions = []
    records, anchors = build_records(inputs) if resolved else ([], {})
    current_records = {anchors[record['source_id']]: record for record in records}
    picks = set(current_answers.kinds) if current_answers is not None else set()
    for stored, direction in resolved:
        visible = _project_direction(stored, current_records, picks)
        directions.append(Direction(id=direction.id, name=direction.name, summary=direction.summary,
                                    is_group=direction.is_group, group=direction.group,
                                    worth_exploring=worth_exploring(visible), why=why_text(visible),
                                    evidence=[Evidence.model_validate(item) for item in visible['evidence']],
                                    openings=openings[direction.id]))
    return Result(made_at=saved.made_at, stale=stale, empty=not directions, not_sure=saved.not_sure, directions=directions)


async def build_state(db: AsyncSession, profile_id: int, *, account_id: int, available: bool, now: datetime,
                      written_answers: Answers | None = None) -> State | None:
    inputs = await read_inputs(db, profile_id)
    if inputs is None:
        return None
    answers = written_answers
    if answers is None:
        row = await db.get(CareerAnswers, profile_id)
        answers = Answers.model_validate(row, from_attributes=True) if row is not None else None
    saved = await db.get(CareerResult, profile_id)
    pending = await db.scalar(select(CareerRun).where(*open_runs(profile_id)))
    latest = await db.scalar(select(CareerRun).where(
        CareerRun.profile_id == profile_id, CareerRun.finished_at.is_not(None),
    ).order_by(CareerRun.finished_at.desc(), CareerRun.started_at.desc(), CareerRun.id.desc()).limit(1))
    last = Last.model_validate(latest, from_attributes=True) if latest is not None else None
    running = None
    if pending is not None:
        if pending.deadline_at > now:
            running = Running(id=pending.id, started_at=pending.started_at)
        elif last is None or pending.deadline_at >= last.finished_at:
            last = Last(id=pending.id, outcome=Outcome.failed, finished_at=pending.deadline_at)
    remaining, resets_at = await allowance(db, profile_id, now)
    return State(account_id=account_id, kinds=_TILES, answers=answers, prefill=prefill(inputs.fields, CATALOGUE),
                 result=await _result(db, saved, inputs, answers, now) if saved is not None else None,
                 run=Run(available=available, running=running, last=last, remaining=remaining, resets_at=resets_at),
                 limits=Limits(), now=now.astimezone(UTC))


async def read_state(profile_id: int, *, account_id: int, available: bool, clock: Callable[[], datetime]) -> State | None:
    async with SessionMaker.begin() as db:
        await db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'))
        await db.execute(text('SELECT pg_current_snapshot()'))
        return await build_state(db, profile_id, account_id=account_id, available=available, now=clock())
