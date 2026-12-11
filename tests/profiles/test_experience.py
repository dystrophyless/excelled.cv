"""Work experience (015): storage rules, wire validation, and the profile write."""

from datetime import UTC, date, datetime

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from src.catalog.enums import ExperienceKind
from src.profiles import schemas
from src.profiles.models import StudentExperience, StudentProfile, experience_order, experience_sort_key

from .helpers import STUDENT_URL, error_locs, student_body


def _entry(profile_id: int, start: date, end: date | None, position: int = 0, **overrides) -> StudentExperience:
    values = {
        "profile_id": profile_id,
        "position": position,
        "role": "QA intern",
        "organisation": "Brightline Soft",
        "kind": ExperienceKind.internship,
        "start_month": start,
        "end_month": end,
    } | overrides
    return StudentExperience(**values)


async def _profile_id(student_with_profile, db) -> int:
    return await db.scalar(select(StudentProfile.id).where(StudentProfile.user_id == student_with_profile.id))


# ---- storage (T003) ----------------------------------------------------------------------------


async def test_end_before_start_is_rejected_by_the_database(db, student_with_profile):
    profile_id = await _profile_id(student_with_profile, db)
    db.add(_entry(profile_id, date(2026, 8, 1), date(2026, 6, 1)))
    with pytest.raises(IntegrityError, match="ck_student_experiences_period"):
        await db.commit()


@pytest.mark.parametrize("start,end", [(date(2026, 6, 15), None), (date(2026, 6, 1), date(2026, 8, 20))])
async def test_a_month_not_on_the_first_day_is_rejected_by_the_database(db, student_with_profile, start, end):
    profile_id = await _profile_id(student_with_profile, db)
    db.add(_entry(profile_id, start, end))
    with pytest.raises(IntegrityError, match="ck_student_experiences_first_day"):
        await db.commit()


async def test_deleting_a_profile_deletes_its_entries(db, student_with_profile):
    profile_id = await _profile_id(student_with_profile, db)
    db.add_all([_entry(profile_id, date(2026, 6, 1), None), _entry(profile_id, date(2025, 6, 1), date(2025, 8, 1), 1)])
    await db.commit()
    await db.execute(delete(StudentProfile).where(StudentProfile.id == profile_id))
    await db.commit()
    assert await db.scalar(select(func.count()).select_from(StudentExperience)) == 0


async def test_sql_order_and_python_key_agree(db, student_with_profile):
    """One canonical order everywhere: the relationship/SQL order and the Python key must not drift apart."""
    profile_id = await _profile_id(student_with_profile, db)
    entries = [
        _entry(profile_id, date(2024, 1, 1), date(2024, 6, 1), 0, role="ended A"),
        _entry(profile_id, date(2025, 9, 1), None, 1, role="current old"),
        _entry(profile_id, date(2024, 3, 1), date(2024, 6, 1), 2, role="ended later start"),
        _entry(profile_id, date(2024, 3, 1), date(2024, 6, 1), 3, role="same dates, later position"),
        _entry(profile_id, date(2026, 2, 1), None, 4, role="current new"),
        _entry(profile_id, date(2026, 1, 1), date(2026, 3, 1), 5, role="ended latest"),
    ]
    db.add_all(entries)
    await db.commit()
    sql_order = (await db.scalars(select(StudentExperience.role).order_by(*experience_order()))).all()
    python_order = [e.role for e in sorted(entries, key=experience_sort_key)]
    assert sql_order == python_order
    assert sql_order == [
        "current new", "current old", "ended latest", "ended later start", "same dates, later position", "ended A",
    ]


# ---- wire validation (T004) --------------------------------------------------------------------


def exp(**overrides) -> dict:
    return {
        "role": "QA intern",
        "organisation": "Brightline Soft",
        "kind": "internship",
        "start": "2025-06",
        "end": "2025-08",
        "description": "Wrote test cases for the checkout flow.",
    } | overrides


def freeze_clock(monkeypatch, moment: datetime) -> None:
    """The schema reads the clock through its own `datetime` name."""

    class Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return moment.astimezone(tz) if tz else moment

    monkeypatch.setattr(schemas, "datetime", Frozen)


async def _post(client, student, *entries):
    return await client.post(STUDENT_URL, json=student_body(experiences=list(entries)), headers=student.headers)


@pytest.mark.parametrize(
    "entry,loc",
    [
        (exp(role=""), ("experiences", 0, "role")),
        (exp(role="Q"), ("experiences", 0, "role")),
        (exp(role="x" * 81), ("experiences", 0, "role")),
        (exp(organisation="B"), ("experiences", 0, "organisation")),
        (exp(organisation="x" * 121), ("experiences", 0, "organisation")),
        (exp(kind="boss"), ("experiences", 0, "kind")),
        (exp(start="2025-6"), ("experiences", 0, "start")),
        (exp(start="2025-13"), ("experiences", 0, "start")),
        (exp(start="0000-01"), ("experiences", 0, "start")),
        (exp(start="1949-12"), ("experiences", 0, "start")),
        (exp(end="June 2025"), ("experiences", 0, "end")),
        (exp(end="0000-01", start="1950-01"), ("experiences", 0, "end")),
        (exp(start="2025-08", end="2025-07"), ("experiences", 0, "end")),
        (exp(description="x" * 1501), ("experiences", 0, "description")),
    ],
)
async def test_each_bad_entry_field_is_refused_on_that_field(client, student, entry, loc):
    response = await _post(client, student, entry)

    assert response.status_code == 422
    assert error_locs(response) == [loc]


async def test_end_is_a_required_key_but_may_be_null(client, student):
    without_key = {k: v for k, v in exp().items() if k != "end"}
    refused = await _post(client, student, without_key)
    assert refused.status_code == 422 and error_locs(refused) == [("experiences", 0, "end")]

    accepted = await _post(client, student, exp(end=None))
    assert accepted.status_code == 201 and accepted.json()["experiences"][0]["end"] is None


async def test_ten_entries_are_accepted_and_eleven_are_refused_on_the_list(client, student):
    ten = [exp(role=f"Role {i:02d}") for i in range(10)]
    assert (await _post(client, student, *ten)).status_code == 201

    other = await client.put(
        STUDENT_URL, json=student_body(version=1, experiences=ten + [exp(role="Role 10")]), headers=student.headers
    )
    assert other.status_code == 422 and error_locs(other) == [("experiences",)]


async def test_values_are_trimmed_and_an_empty_description_becomes_null(client, student):
    response = await _post(
        client, student, exp(role="  QA intern  ", organisation=" Brightline Soft ", description="   ", start="2025-08")
    )

    entry = response.json()["experiences"][0]
    assert response.status_code == 201
    assert entry["role"] == "QA intern" and entry["organisation"] == "Brightline Soft"
    assert entry["description"] is None
    assert entry["start"] == "2025-08" and entry["end"] == "2025-08"  # start == end is allowed


async def test_the_current_month_is_judged_in_utc_plus_14(client, student, monkeypatch):
    # 09:59 UTC on 30 June is 23:59 on 30 June at UTC+14; one minute later it is already July there.
    freeze_clock(monkeypatch, datetime(2026, 6, 30, 9, 59, tzinfo=UTC))
    assert (await _post(client, student, exp(start="2026-06", end="2026-06"))).status_code == 201
    july = await client.put(
        STUDENT_URL, json=student_body(version=1, experiences=[exp(start="2026-07", end=None)]), headers=student.headers
    )
    assert july.status_code == 422 and error_locs(july) == [("experiences", 0, "start")]

    freeze_clock(monkeypatch, datetime(2026, 6, 30, 10, 0, tzinfo=UTC))
    july = await client.put(
        STUDENT_URL, json=student_body(version=1, experiences=[exp(start="2026-07", end="2026-07")]), headers=student.headers
    )
    assert july.status_code == 200
    august = await client.put(
        STUDENT_URL,
        json=student_body(version=2, experiences=[exp(start="2026-06", end="2026-08")]),
        headers=student.headers,
    )
    assert august.status_code == 422 and error_locs(august) == [("experiences", 0, "end")]


# ---- the profile write and read order (T005) ----------------------------------------------------


async def _create(client, student, *entries):
    response = await _post(client, student, *entries)
    assert response.status_code == 201
    return response.json()


async def _put(client, student, version, **fields):
    return await client.put(STUDENT_URL, json=student_body(version=version, **fields), headers=student.headers)


async def test_entries_come_back_current_first_then_latest_end_then_latest_start_then_saved_order(client, student):
    saved = await _create(
        client,
        student,
        exp(role="old", start="2023-01", end="2023-03"),
        exp(role="ended, later start", start="2024-03", end="2024-06"),
        exp(role="current old", start="2024-09", end=None),
        exp(role="ended, earlier start", start="2024-01", end="2024-06"),
        exp(role="current new", start="2025-02", end=None),
        exp(role="tie A", start="2024-03", end="2024-06"),
    )

    assert [e["role"] for e in saved["experiences"]] == [
        "current new", "current old", "ended, later start", "tie A", "ended, earlier start", "old",
    ]
    assert saved["experiences"][0]["start"] == "2025-02" and saved["experiences"][0]["end"] is None
    again = await client.get(STUDENT_URL, headers=student.headers)
    assert again.json()["experiences"] == saved["experiences"]


async def test_equal_dates_follow_the_position_in_the_latest_put(client, student):
    same = {"start": "2025-01", "end": "2025-03"}
    first = await _create(client, student, exp(role="Role A", **same), exp(role="Role B", **same))
    assert [e["role"] for e in first["experiences"]] == ["Role A", "Role B"]

    flipped = await _put(client, student, first["version"], experiences=[exp(role="Role B", **same), exp(role="Role A", **same)])

    assert flipped.status_code == 200
    assert [e["role"] for e in flipped.json()["experiences"]] == ["Role B", "Role A"]


async def test_a_put_without_the_key_or_with_null_keeps_the_entries(client, student):
    created = await _create(client, student, exp(role="Tutor"))

    without_key = await _put(client, student, created["version"], about="Second edit")
    with_null = await _put(client, student, without_key.json()["version"], about="Third edit", experiences=None)

    assert without_key.status_code == 200 and with_null.status_code == 200
    assert with_null.json()["about"] == "Third edit"
    assert [e["role"] for e in with_null.json()["experiences"]] == ["Tutor"]


async def test_a_put_with_a_list_replaces_all_entries_and_an_empty_list_removes_them(client, student):
    created = await _create(client, student, exp(role="Tutor"), exp(role="Barista", start="2024-01", end="2024-02"))

    replaced = await _put(client, student, created["version"], experiences=[exp(role="Courier")])
    assert [e["role"] for e in replaced.json()["experiences"]] == ["Courier"]

    cleared = await _put(client, student, replaced.json()["version"], experiences=[])
    assert cleared.status_code == 200 and cleared.json()["experiences"] == []
    assert (await client.get(STUDENT_URL, headers=student.headers)).json()["experiences"] == []


async def test_a_stale_version_is_refused_and_the_entries_stay(client, student):
    created = await _create(client, student, exp(role="Tutor"))
    await _put(client, student, created["version"], experiences=[exp(role="Tutor"), exp(role="Courier")])

    stale = await _put(client, student, created["version"], experiences=[exp(role="Overwritten")])

    assert stale.status_code == 409
    assert {e["role"] for e in stale.json()["detail"]["profile"]["experiences"]} == {"Tutor", "Courier"}
    current = await client.get(STUDENT_URL, headers=student.headers)
    assert {e["role"] for e in current.json()["experiences"]} == {"Tutor", "Courier"}
