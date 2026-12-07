import pytest

from src.catalog.enums import VacancyField
from src.student_skills.models import StudentSkill
from tests.candidates.helpers import NOT_AVAILABLE, NOW, ORIGINAL, url
from tests.cv.helpers import CV_URL, upload

pytestmark = pytest.mark.usefixtures('candidate_clock')


async def test_cv_download_uses_stored_cleaned_name_and_keeps_owner_routes_unchanged(
    client, db, employer, student, make_student_profile, opportunity_factory,
):
    vacancy = await opportunity_factory()
    profile = await make_student_profile(student.user, visibility_told_at=NOW, about='I build bike-share dashboards.',
                                         looking_for_fields=[VacancyField.data_analytics])
    db.add_all([StudentSkill(profile_id=profile.id, key=name.lower(), name=name, position=i)
                for i, name in enumerate(['Python', 'Excel'])])
    await db.commit()
    uploaded = await upload(client, student, data=ORIGINAL, name='some-dir/Café  Example.pdf')
    assert uploaded.status_code == 201
    stored = uploaded.json()
    assert stored['file_name'] == 'Café Example.pdf'
    owner_path = f"{CV_URL}/{stored['id']}/file"
    owner = await client.get(owner_path, headers=student.headers)
    assert owner.status_code == 200 and owner.headers['Cache-Control'] == 'private, no-store'
    assert (await client.get(owner_path, headers=employer.headers)).status_code == 403

    response = await client.get(f'{url(vacancy.id)}/{profile.id}/cv', headers=employer.headers)
    assert response.status_code == 200
    assert response.content == owner.content == ORIGINAL
    assert response.headers['Content-Type'] == 'application/pdf'
    assert response.headers['Content-Disposition'] == (
        'attachment; filename="Caf_ Example.pdf"; filename*=UTF-8\'\'Caf%C3%A9%20Example.pdf'
    )
    assert response.headers['Content-Disposition'] == owner.headers['Content-Disposition']
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    assert response.headers['Content-Security-Policy'] == "sandbox; default-src 'none'"
    assert response.headers['Cache-Control'] == 'no-store'


async def test_detail_without_cv_still_available_but_download_is_same_404(
    client, employer, opportunity_factory, candidate_factory,
):
    vacancy = await opportunity_factory()
    profile_id, _ = await candidate_factory('jules')
    page = await client.get(f'{url(vacancy.id)}/{profile_id}', headers=employer.headers)
    assert page.status_code == 200 and page.json()['cv'] is None
    download = await client.get(f'{url(vacancy.id)}/{profile_id}/cv', headers=employer.headers)
    assert download.status_code == 404 and download.content == NOT_AVAILABLE
