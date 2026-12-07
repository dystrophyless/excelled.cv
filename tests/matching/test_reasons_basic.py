import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update

from src.database import SessionMaker
from src.matching.models import MatchReason, MatchReasonStatus, MatchRun, MatchRunOutcome
from src.matching.reasons import ReasonService
from src.student_skills.models import StudentSkill
from src.vacancies.models import Vacancy, VacancyStatus

NOW = datetime(2026, 12, 5, tzinfo=UTC)
DESCRIPTION = "Prototype a computer science teaching tool."
REASON = "Your computer science studies relate to prototyping a teaching tool."


def bridge_supports(vacancy_id, student_source_id="s1"):
    return {
        "student": {"source_id": student_source_id, "field": "major", "quote": "Computer Science"},
        "opportunity": {"source_id": f"o{vacancy_id}.d", "field": "description", "quote": DESCRIPTION},
    }


def bridge_item(vacancy_id, student_source_id="s1"):
    return {"id": vacancy_id, "bridge": {"reason": REASON, "evidence": bridge_supports(vacancy_id, student_source_id)}}


@pytest.mark.parametrize("result", ["ready", "none", "failed", "changed"])
async def test_batch_dispatch_and_finish(db, make_user, make_student_profile, employer, make_vacancy, result):
    student = await make_student_profile(await make_user(email="worker@fictional.example"))
    vacancy = await make_vacancy(
        employer, description=DESCRIPTION, required=["Python"], status=VacancyStatus.open, closes_at=NOW + timedelta(days=1),
    )
    profile_id, vacancy_id = student.id, vacancy.id
    db.add(StudentSkill(profile_id=profile_id, key="python", name="Python", position=0))
    await db.commit()
    calls = []

    async def provider(request):
        body = json.loads(request.content)
        calls.append(json.loads(body["messages"][1]["content"]))
        if result == "failed":
            return httpx.Response(503)
        if result == "changed":
            # The worker must not hold a lock or transaction over the call.
            async with SessionMaker.begin() as edit:
                await edit.execute(update(Vacancy).where(Vacancy.id == vacancy_id).values(version=Vacancy.version + 1))
        item = {"id": vacancy_id, "bridge": None} if result == "none" else bridge_item(vacancy_id)
        answer = {"reasons": [item]}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    service = ReasonService(clock=lambda: NOW, api_key="invented", transport=httpx.MockTransport(provider))
    try:
        snapshot, pending = await service.read_and_admit(profile_id)
        assert snapshot.state == "matched" and pending is True
        await next(iter(service.tasks))
        if result == "none":
            snapshot, pending = await service.read_and_admit(profile_id)
            assert pending is False and not service.tasks
            assert snapshot.pairs[0].opportunity.match.reason is None
    finally:
        await service.shutdown()

    assert [item["id"] for batch in calls for item in batch["opportunities"]] == [vacancy_id]
    reason = await db.get(MatchReason, (profile_id, vacancy_id))
    run = await db.scalar(select(MatchRun).where(MatchRun.profile_id == profile_id))
    assert run.finished_at == NOW and reason.run_id is None
    if result == "ready":
        assert run.outcome == MatchRunOutcome.written
        assert (reason.status, reason.reason, reason.evidence) == (MatchReasonStatus.ready, REASON, bridge_supports(vacancy_id))
    elif result == "none":
        assert run.outcome == MatchRunOutcome.written and reason.status == MatchReasonStatus.none
        assert reason.attempts == 0 and reason.retry_at is reason.reason is reason.evidence is None
    elif result == "failed":
        assert run.outcome == MatchRunOutcome.failed
        assert (reason.status, reason.attempts, reason.retry_at) == (MatchReasonStatus.failed, 1, NOW + timedelta(minutes=2))
    else:
        assert run.outcome == MatchRunOutcome.written
        assert (reason.status, reason.attempts, reason.retry_at) == (MatchReasonStatus.failed, 0, NOW)
        assert reason.reason is None
