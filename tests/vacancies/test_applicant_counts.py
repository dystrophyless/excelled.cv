from src.applications.models import ApplicationStage
from tests.applications.test_pipeline import seed_applicant
from tests.candidates.conftest import candidate_factory  # noqa: F401
from tests.vacancies.helpers import URL


async def test_applicant_counts_on_detail_and_list(client, db, employer, make_vacancy, candidate_factory):
    vacancy = await make_vacancy(employer)
    other = await make_vacancy(employer)
    for stage in (ApplicationStage.new, ApplicationStage.shortlisted, ApplicationStage.withdrawn):
        profile, _ = await candidate_factory(f"counts-{stage}", skills=[])
        await seed_applicant(db, profile, vacancy.id, stage)

    detail = await client.get(f"{URL}/{vacancy.id}", headers=employer.headers)
    assert detail.status_code == 200
    assert (detail.json()["applicants"], detail.json()["new_applicants"]) == (2, 1)
    listed = await client.get(URL, headers=employer.headers)
    assert listed.status_code == 200
    counts = {row["id"]: (row["applicants"], row["new_applicants"]) for row in listed.json()["items"]}
    assert counts == {vacancy.id: (2, 1), other.id: (0, 0)}
