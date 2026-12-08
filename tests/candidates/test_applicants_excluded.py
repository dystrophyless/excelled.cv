from sqlalchemy import update

from src.profiles.dependencies import student_profile_id
from src.profiles.models import StudentProfile
from src.vacancies.deadlines import now_utc
from tests.applications.conftest import (
    apply_scenario, change_application, send_for_tracking,  # noqa: F401 - cross-story fixture
)
from tests.candidates.helpers import NOT_AVAILABLE, url
from tests.opportunities.test_match import save_skills


async def test_live_applicant_leaves_candidates_and_returns_after_withdrawal(
    client, db, employer, apply_scenario, student_with_profile, make_vacancy,
):
    profile = await student_profile_id(db, student_with_profile.id)
    await db.execute(update(StudentProfile).where(StudentProfile.id == profile)
                     .values(visible_to_employers=True, visibility_told_at=now_utc()))
    await db.commit()
    await save_skills(client, student_with_profile, ["Python", "SQL"])
    vacancy = await make_vacancy(employer, status="open")
    roots = [url(apply_scenario.vacancy_id), url(vacancy.id)]
    path = f"{roots[0]}/{profile}"

    async def assert_list(root, present):
        response = await client.get(root, headers=employer.headers)
        assert response.status_code == 200
        assert [item["profile_id"] for item in response.json()["items"]] == ([profile] if present else [])

    await assert_list(roots[0], True)
    assert (await client.get(path + "/cv", headers=employer.headers)).status_code == 200
    entry = await send_for_tracking(apply_scenario)
    await assert_list(roots[0], False)
    await assert_list(roots[1], True)
    for suffix in ("", "/cv"):
        response = await client.get(path + suffix, headers=employer.headers)
        assert response.status_code == 404 and response.content == NOT_AVAILABLE
    assert (await change_application(apply_scenario, entry, "withdraw")).status_code == 200
    await assert_list(roots[0], True)
    for suffix in ("", "/cv"):
        assert (await client.get(path + suffix, headers=employer.headers)).status_code == 200
