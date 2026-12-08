from urllib.parse import quote

from src.cv import formats
from tests.applications.conftest import ORIGINAL, applicants_url
from tests.cv.helpers import upload


async def test_sent_cv_keeps_original_bytes_and_headers_after_replace_and_delete(
    client, employer, student_with_profile, make_vacancy, monkeypatch,
):
    from src.vacancies.models import VacancyStatus

    name = "Кітапхана CV.pdf"
    uploaded = await upload(client, student_with_profile, ORIGINAL, name=name)
    assert uploaded.status_code == 201
    vacancy = await make_vacancy(employer, status=VacancyStatus.open)
    cv_path = f"/api/student/cv/{uploaded.json()['id']}"
    sent = await client.post(f"/api/student/opportunities/{vacancy.id}/application",
                             headers=student_with_profile.headers, json={"cv_id": uploaded.json()["id"]})
    assert sent.status_code == 201
    seen = []
    original_header = formats.content_disposition

    def track_header(file_name):
        seen.append(file_name)
        return original_header(file_name)

    monkeypatch.setattr(formats, "content_disposition", track_header)
    changed = await client.put(cv_path, content=b"%PDF-1.7\n% Replacement\n%%EOF", headers={
        **student_with_profile.headers, "X-File-Name": "Replacement.pdf",
    })
    assert changed.status_code == 200
    url = f"{applicants_url(vacancy.id)}/{sent.json()['id']}/cv"
    after_replace = await client.get(url, headers=employer.headers)
    removed = await client.delete(f"/api/student/cv/{changed.json()['id']}", headers=student_with_profile.headers)
    assert removed.status_code == 204
    after_delete = await client.get(url, headers=employer.headers)
    for response in (after_replace, after_delete):
        assert response.status_code == 200 and response.content == ORIGINAL
        assert response.headers["Content-Type"] == "application/pdf"
        assert response.headers["Content-Disposition"] == original_header(name)
        assert f"filename*=UTF-8''{quote(name)}" in response.headers["Content-Disposition"]
        assert response.headers["X-Content-Type-Options"] == "nosniff"
        assert "sandbox" in response.headers["Content-Security-Policy"]
        assert response.headers["Cache-Control"] == "no-store"
    assert seen == [name, name]
