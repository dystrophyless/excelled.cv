from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from pydantic import ValidationError

from src.applications.models import ApplicationStage
from src.applications.schemas import ApplicationOut, ApplicantItem, ApplicantOut, ApplyIn, StageIn, WithdrawnApplicant

CV_ID = "30afb381-ed7d-4d54-aa4f-9ad858c6fadc"
AT = "2026-12-10T10:00:00+05:30"


def test_apply_note_is_normalised():
    assert ApplyIn(cv_id=CV_ID, note=" \tA project note.\n").note == "A project note."
    assert ApplyIn(cv_id=CV_ID, note=" \t\n").note is None
    assert ApplyIn(cv_id=CV_ID).cv_id == UUID(CV_ID)
    assert len(ApplyIn(cv_id=CV_ID, note="x" * 500).note) == 500
    for note in ("x" * 501, "bad\x00text"):
        with pytest.raises(ValidationError):
            ApplyIn(cv_id=CV_ID, note=note)


def test_stage_keeps_input_offset_and_leaves_change_checks_to_the_route():
    body = StageIn(version=3, stage="interview", interview={"at": AT, "location": "  Library  "})
    assert body.stage == ApplicationStage.interview
    assert body.interview.at.utcoffset() == timedelta(hours=5, minutes=30)
    assert body.interview.location == "Library"
    assert body.interview.note is None
    assert StageIn(version=3, stage="interview").interview is None
    assert StageIn(version=3, stage="offer", interview={"at": "ignored"}).interview is None
    with pytest.raises(ValidationError):
        StageIn(version=3, stage="withdrawn")


@pytest.mark.parametrize("patch", [
    {"at": "2026-12-10T10:00:00"}, {"at": 1796896800}, {"at": "1796896800"},
    {"location": " "}, {"location": "x" * 301}, {"location": "javascript:alert(1)"},
    {"location": "file:///some/path"}, {"location": "https://"}, {"location": "https://example.test\x00"},
    {"note": "bad\x00text"}, {"note": "x" * 501},
])
def test_stage_rejects_malformed_interview_fields(patch):
    with pytest.raises(ValidationError):
        StageIn(version=3, stage="interview", interview={"at": AT, "location": "https://meet.example.test"} | patch)


def test_application_serializes_interview_only_at_interview_stage():
    now = datetime(2026, 12, 8, tzinfo=UTC)
    body = dict(id=23, version=2, applied_at=now, stage_changed_at=now, withdrawn_at=None, note=None,
                cv={"file_name": "test.pdf", "size_bytes": 3},
                opportunity={"id": 7, "title": "Library Intern", "company": "Campus Library", "state": "accepting"},
                interview={"at": AT, "location": "Library", "note": None})
    assert ApplicationOut(stage="interview", **body).model_dump(mode="json")["interview"]["at"] == "2026-12-10T04:30:00Z"
    assert ApplicationOut(stage="offer", **body).model_dump(mode="json")["interview"] is None


def test_applicant_response_declares_only_allowed_fields():
    assert set(WithdrawnApplicant.model_fields) == {"id", "stage", "full_name", "applied_at", "withdrawn_at"}
    assert set(ApplicantItem.model_fields) == {
        "id", "version", "stage", "full_name", "university", "degree", "major", "study_year", "graduated", "city",
        "applied_at", "stage_changed_at", "interview_at", "match",
    }
    assert set(ApplicantOut.model_fields) == {
        "id", "version", "stage", "full_name", "university", "degree", "major", "study_year", "graduated", "city",
        "applied_at", "stage_changed_at", "match", "profile_id", "vacancy", "gpa", "about", "looking_for_fields",
        "position_types", "projects", "experiences", "languages", "skills", "email", "contacts", "note", "interview", "cv",
    }
    assert set(ApplicantOut.model_json_schema()["$defs"]["SentCvOut"]["properties"]) == {
        "file_name", "size_bytes", "copied_at",
    }
