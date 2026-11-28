"""CV writes use the skills locks and invalidate suggestions, not saved skills."""

import asyncio
import uuid

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError

from src.cv.models import StudentCv
from src.database import SessionMaker
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkill, StudentSkillState, StudentSkillSuggestion
from tests.cv.helpers import CV_URL, name_header, pdf_bytes, upload


async def replace(client, student, cv_id):
    return await client.put(f"{CV_URL}/{cv_id}", content=pdf_bytes(700),
                            headers={**student.headers, **name_header("next.pdf")})


async def _profile_id(db, account):
    return await db.scalar(select(StudentProfile.id).where(StudentProfile.user_id == account.user.id))


async def test_replace_and_remove_clear_only_their_cv_and_bump_only_suggestions(client, db, student_with_profile):
    student = student_with_profile
    pid = await _profile_id(db, student)
    first = (await upload(client, student, pdf_bytes())).json()
    sid, unrelated = uuid.UUID(first["id"]), uuid.uuid4()
    assert await db.get(StudentSkillState, pid) is not None
    db.add(StudentSkill(profile_id=pid, key="sql", name="SQL", position=0))
    db.add_all([StudentSkillSuggestion(profile_id=pid, cv_id=id_, key=key, name=key, position=0)
                for id_, key in [(sid, "first"), (unrelated, "other")]])
    await db.commit()

    async def check(version, keys):
        state = await db.get(StudentSkillState, pid, populate_existing=True)
        assert (state.skills_version, state.suggestions_version) == (1, version)
        assert (await db.scalars(select(StudentSkillSuggestion.key).order_by(StudentSkillSuggestion.key))).all() == keys
        assert (await db.scalars(select(StudentSkill.name))).all() == ["SQL"]

    await check(1, ["first", "other"])
    second = await replace(client, student, sid)
    assert second.status_code == 200
    await check(2, ["other"])
    assert (await replace(client, student, sid)).status_code == 409
    assert (await client.delete(f"{CV_URL}/{sid}", headers=student.headers)).status_code == 409
    await check(2, ["other"])

    current = uuid.UUID(second.json()["id"])
    db.add(StudentSkillSuggestion(profile_id=pid, cv_id=current, key="second", name="second", position=0))
    await db.commit()
    assert (await client.delete(f"{CV_URL}/{current}", headers=student.headers)).status_code == 204
    await check(3, ["other"])
    assert (await upload(client, student, pdf_bytes())).status_code == 201
    await check(3, ["other"])


async def test_replace_waits_for_state_after_locking_profile(client, db, student_with_profile):
    student = student_with_profile
    old = (await upload(client, student, pdf_bytes())).json()
    pid = await _profile_id(db, student)
    await db.commit()
    async with SessionMaker() as holder, SessionMaker() as probe:
        # Hold only the second lock so the test can tell which lock blocks the writer.
        state = await holder.get(StudentSkillState, pid, with_for_update=True)
        assert state is not None
        blocker = await holder.scalar(select(func.pg_backend_pid()))
        writer = asyncio.create_task(replace(client, student, old["id"]))
        try:
            async with asyncio.timeout(5):
                while not await probe.scalar(text(
                    "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND :pid = ANY(pg_blocking_pids(pid)))"
                ), {"pid": blocker}):
                    assert not writer.done()
                    await asyncio.sleep(0.02)
            with pytest.raises(OperationalError) as busy:
                await probe.scalar(select(StudentProfile.id).where(StudentProfile.id == pid).with_for_update(nowait=True))
            assert busy.value.orig.sqlstate == "55P03"  # writer already owns the profile row
            await probe.rollback()
            old_id = uuid.UUID(old["id"])
            cv_lock = select(StudentCv.id).where(StudentCv.id == old_id).with_for_update(nowait=True)
            assert await probe.scalar(cv_lock) == old_id  # writer has not locked the CV yet
            await probe.rollback()
            # Model a writer finishing while the CV is waiting; update existing children/state only.
            state.suggestions_version += 1
            await holder.commit()
            response = await asyncio.wait_for(writer, timeout=5)
            assert response.status_code == 200
        finally:
            await holder.rollback()
            if not writer.done():
                writer.cancel()
                await asyncio.gather(writer, return_exceptions=True)
    state = await db.get(StudentSkillState, pid)
    assert state.suggestions_version == 3
