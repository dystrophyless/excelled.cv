from datetime import UTC, datetime, timedelta

from src.applications.models import Application, ApplicationCv, ApplicationStage
from src.profiles.dependencies import student_profile_id
from src.vacancies.models import VacancyStatus
from tests.applications.conftest import APPLICATIONS, ORIGINAL


async def test_student_list_is_private_and_empty(client, student_with_profile, student, employer):
    for headers, status, code in (
        ({}, 401, "not_signed_in"), (employer.headers, 403, "wrong_role"),
        (student.headers, 403, "student_profile_required"), (student_with_profile.headers, 200, None),
    ):
        response = await client.get(APPLICATIONS, headers=headers)
        assert (response.status_code, response.headers.get("Cache-Control")) == (status, "no-store")
        if code:
            assert response.json()["detail"]["code"] == code
        else:
            assert response.json() == {"items": []}


async def test_student_list_orders_own_rows_and_projects_every_stage(
    client, db, employer, make_vacancy, student, student_with_profile, make_student_profile,
):
    foreign = await make_student_profile(student.user)
    own_id = await student_profile_id(db, student_with_profile.id)
    today = datetime.now(UTC).replace(microsecond=0)
    tied = today - timedelta(days=2)
    stage_changed = today - timedelta(hours=1)
    interview_at = today + timedelta(days=2)
    scenarios = [
        (ApplicationStage.new, VacancyStatus.open, False, "accepting"),
        (ApplicationStage.shortlisted, VacancyStatus.paused, False, "paused"),
        (ApplicationStage.interview, VacancyStatus.closed, False, "closed"),
        (ApplicationStage.offer, VacancyStatus.open, True, "closed"),
        (ApplicationStage.hired, VacancyStatus.open, False, "accepting"),
        (ApplicationStage.rejected, VacancyStatus.paused, True, "closed"),
        (ApplicationStage.withdrawn, VacancyStatus.open, False, "accepting"),
    ]
    expected = {}
    for n, (stage, status, expired, state) in enumerate(scenarios):
        title = f"Library placement {n}"
        vacancy = await make_vacancy(employer, title=title, status=status)
        if expired:
            vacancy.closes_at = today - timedelta(seconds=1)
        applied = tied if n % 2 else tied + timedelta(hours=1)
        row = Application(
            profile_id=own_id, vacancy_id=vacancy.id, stage=stage, version=n + 1,
            applied_at=applied, stage_changed_at=stage_changed,
            withdrawn_at=stage_changed if stage == ApplicationStage.withdrawn else None,
            withdrawn_from=ApplicationStage.interview if stage == ApplicationStage.withdrawn else None,
            interview_at=interview_at, interview_location="Reading room", interview_note="Ask for the branch manager.",
            note=f"Invented note {n}",
        )
        db.add(row)
        await db.flush()
        db.add(ApplicationCv(application_id=row.id, file_name=f"Library CV {n}.pdf", format="pdf",
                             size_bytes=len(ORIGINAL), content=ORIGINAL, copied_at=applied))
        expected[row.id] = {
            "id": row.id, "stage": stage.value, "version": n + 1, "note": row.note,
            "applied_at": applied, "stage_changed_at": stage_changed, "withdrawn_at": row.withdrawn_at,
            "cv": {"file_name": f"Library CV {n}.pdf", "size_bytes": len(ORIGINAL)},
            "interview": ({"at": interview_at, "location": "Reading room", "note": "Ask for the branch manager."}
                          if stage == ApplicationStage.interview else None),
            "opportunity": {"id": vacancy.id, "title": title, "company": "Acme", "state": state},
        }
    other = Application(profile_id=foreign.id, vacancy_id=vacancy.id, note="Another student's note.",
                        applied_at=today, stage_changed_at=today)
    db.add(other)
    await db.flush()
    db.add(ApplicationCv(application_id=other.id, file_name="Other CV.pdf", format="pdf", size_bytes=len(ORIGINAL),
                         content=ORIGINAL, copied_at=today))
    await db.commit()

    response = await client.get(APPLICATIONS, headers=student_with_profile.headers)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    assert response.json().keys() == {"items"}
    items = response.json()["items"]
    assert [item["id"] for item in items] == sorted(expected, key=lambda i: (expected[i]["applied_at"], i), reverse=True)
    for item in items:
        for key in ("applied_at", "stage_changed_at", "withdrawn_at"):
            if item[key] is not None:
                item[key] = datetime.fromisoformat(item[key])
        if item["interview"] is not None:
            item["interview"]["at"] = datetime.fromisoformat(item["interview"]["at"])
        assert item == expected[item["id"]]
