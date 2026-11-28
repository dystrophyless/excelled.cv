"""T008: verify the skills snapshot without a skills router."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, text

from src.cv.models import CvFormat, StudentCv
from src.student_skills import repository
from src.student_skills.models import CvAnalysis, CvAnalysisOutcome as Outcome
from src.student_skills.models import StudentSkill, StudentSkillState, StudentSkillSuggestion
from tests.cv.helpers import pdf_bytes

NOW = datetime(2026, 11, 28, 12, tzinfo=UTC)


def analysis(profile_id, cv_id, started_at, *, finished_at=None, outcome=None, sent_at=None):
    return CvAnalysis(
        id=uuid.uuid4(), profile_id=profile_id, cv_id=cv_id, started_at=started_at,
        deadline_at=started_at + timedelta(seconds=60), finished_at=finished_at, outcome=outcome, sent_at=sent_at,
    )


def make_cv(profile_id, cv_id):
    pdf = pdf_bytes()
    return StudentCv(id=cv_id, profile_id=profile_id, file_name="invented.pdf", format=CvFormat.pdf,
                     size_bytes=len(pdf), content=pdf, uploaded_at=NOW - timedelta(days=2))


async def test_defaults_do_not_create_a_state_row(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user())
    assert await repository.read_state(profile.id, available=False, now=NOW) == {
        "skills_version": 1, "suggestions_version": 1, "skills": [], "suggestions": [], "cv": None,
        "analysis": {"available": False, "running": None, "last": None, "remaining": 5, "resets_at": None},
        "limits": {"max_skills": 30, "max_length": 40, "max_pages": 10, "daily_analyses": 5}, "now": NOW,
    }
    assert await db.scalar(select(func.count()).select_from(StudentSkillState)) == 0


async def test_state_has_every_field_and_uses_one_read_only_snapshot(db, make_user, make_student_profile, monkeypatch):
    profile = await make_student_profile(await make_user())
    pid = profile.id
    cv_id, old_cv = uuid.uuid4(), uuid.uuid4()
    cv = make_cv(pid, cv_id)
    db.add_all([cv, StudentSkillState(profile_id=pid, skills_version=7, suggestions_version=11)])
    db.add_all([StudentSkill(profile_id=pid, key=key, name=key.upper(), position=position)
                for key, position in [("go", 1), ("sql", 0)]])
    db.add_all([StudentSkillSuggestion(profile_id=pid, cv_id=id_, key=key, name=key.title(), position=position)
                for id_, key, position in [(cv_id, "rust", 1), (old_cv, "stale", 2), (cv_id, "zig", 0)]])
    running = analysis(pid, cv_id, NOW - timedelta(seconds=10), sent_at=NOW - timedelta(seconds=5))
    last = analysis(pid, cv_id, NOW - timedelta(minutes=2), finished_at=NOW - timedelta(minutes=2),
                    outcome=Outcome.protected)  # reported but not charged
    db.add_all([last, running])
    for hours in [23, 21, 20, 1, 24]:  # exactly 24 hours old does not count
        sent = NOW - timedelta(hours=hours)
        db.add(analysis(pid, old_cv, sent, finished_at=sent + timedelta(seconds=1),
                        outcome=Outcome.found, sent_at=sent))
    await db.commit()
    original = repository._read_snapshot

    async def probe(session, profile_id, **kwargs):
        mode = (await session.execute(text("SELECT current_setting('transaction_isolation'), "
                                           "current_setting('transaction_read_only')"))).one()
        assert mode == ("repeatable read", "on")
        state = await db.get(StudentSkillState, pid)
        state.skills_version = 8
        db.add(StudentSkill(profile_id=pid, key="zig", name="Zig", position=2))
        await db.commit()
        return await original(session, profile_id, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(repository, "_read_snapshot", probe)
        state = await repository.read_state(pid, available=True, now=NOW)
    assert state == {
        "skills_version": 7, "suggestions_version": 11, "skills": ["SQL", "GO"], "suggestions": ["Zig", "Rust"],
        "cv": {"id": cv_id, "file_name": cv.file_name, "size_bytes": cv.size_bytes, "uploaded_at": cv.uploaded_at},
        "analysis": {
            "available": True, "running": {"id": running.id, "started_at": running.started_at, "sent_at": running.sent_at},
            "last": {"id": last.id, "cv_id": cv_id, "outcome": Outcome.protected, "finished_at": last.finished_at},
            "remaining": 0, "resets_at": NOW + timedelta(hours=1),
        },
        "limits": {"max_skills": 30, "max_length": 40, "max_pages": 10, "daily_analyses": 5}, "now": NOW,
    }
    later = await repository.read_state(pid, available=True, now=NOW)
    assert (later["skills_version"], later["skills"]) == (8, ["SQL", "GO", "Zig"])


async def test_expired_current_analysis_is_reported_as_failed_without_writing(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user())
    cv_id = uuid.uuid4()
    expired = analysis(profile.id, cv_id, NOW - timedelta(seconds=60))
    db.add_all([make_cv(profile.id, cv_id), expired])
    await db.commit()
    before = await repository.read_state(profile.id, available=True, now=NOW - timedelta(microseconds=1))
    assert before["analysis"]["running"] == {"id": expired.id, "started_at": expired.started_at, "sent_at": None}
    after = await repository.read_state(profile.id, available=True, now=NOW)
    assert after["analysis"] == {
        "available": True, "running": None, "last": {"id": expired.id, "cv_id": cv_id,
        "finished_at": NOW, "outcome": Outcome.failed}, "remaining": 5, "resets_at": None,
    }
    await db.refresh(expired)
    assert expired.finished_at is None and expired.outcome is None


async def test_only_cv_changed_is_reported_when_cv_is_gone(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user())
    old_cv = uuid.uuid4()
    last = analysis(profile.id, old_cv, NOW - timedelta(minutes=5), finished_at=NOW - timedelta(minutes=4),
                    outcome=Outcome.cv_changed)
    db.add_all([last, analysis(profile.id, old_cv, NOW - timedelta(minutes=3), finished_at=NOW - timedelta(minutes=2),
                              outcome=Outcome.found)])
    await db.commit()
    state = await repository.read_state(profile.id, available=True, now=NOW)
    assert state["cv"] is None
    assert state["analysis"]["last"] == {"id": last.id, "cv_id": old_cv, "finished_at": last.finished_at,
                                         "outcome": Outcome.cv_changed}
