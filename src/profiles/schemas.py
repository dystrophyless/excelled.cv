"""Request / response bodies for the profiles API (contracts/profiles-api.md, research R6)."""

import re
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
)

from src.catalog.enums import (
    ACCEPTED_FIELDS,
    DEGREE_MAX_YEAR,
    City,
    CompanySize,
    Degree,
    ExperienceKind,
    Industry,
    LanguageLevel,
    VacancyField,
    VacancyType,
)
from src.vacancies.schemas import UtcDatetime

# ---- reusable field types ----------------------------------------------------------------------


def _empty_to_none(value):
    """Optional text: trimmed; empty or whitespace-only becomes null."""
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def Required(min_length: int, max_length: int):  # noqa: N802 — reads like a type
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


def Optional(max_length: int):  # noqa: N802
    return Annotated[Annotated[str, StringConstraints(max_length=max_length)] | None, BeforeValidator(_empty_to_none)]


def _url(value: str | None) -> str | None:
    """http(s) URL with a host; a bare `kaspi.kz` gets `https://`."""
    if value is None:
        return None
    if not re.match(r"^[a-z][a-z0-9+.-]*://", value, re.IGNORECASE):
        value = f"https://{value}"
    if len(value) > 200:
        raise ValueError("Web address must be at most 200 characters including https://")
    try:
        parts = urlsplit(value)
    except ValueError as error:
        raise ValueError("Enter a web address like example.com or https://example.com") from error
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname or "." not in parts.hostname or " " in value:
        raise ValueError("Enter a web address like example.com or https://example.com")
    return value


Url = Annotated[
    Annotated[str, StringConstraints(max_length=200)] | None, BeforeValidator(_empty_to_none), AfterValidator(_url)
]

_PHONE_RE = re.compile(r"^[0-9+\-() ]{7,20}$")


def _phone(value: str | None) -> str | None:
    if value is not None and (not _PHONE_RE.match(value) or not re.search(r"\d{5}", re.sub(r"\D", "", value))):
        raise ValueError("Enter a phone number, e.g. +7 701 123 45 67")
    return value


Phone = Annotated[str | None, BeforeValidator(_empty_to_none), AfterValidator(_phone)]


def _telegram(value: str | None) -> str | None:
    if value is None:
        return None
    handle = value.removeprefix("@")
    if not re.fullmatch(r"[A-Za-z0-9_]{5,32}", handle):
        raise ValueError("Enter a Telegram username, 5–32 letters, digits or _")
    return handle


Telegram = Annotated[str | None, BeforeValidator(_empty_to_none), AfterValidator(_telegram)]


def _gpa(value):
    """0.00–4.00 with at most two decimals; "3,45" is accepted."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except InvalidOperation as error:
        raise ValueError("Enter a GPA from 0.00 to 4.00") from error
    message = "Enter a GPA from 0.00 to 4.00, with at most two decimals"
    if not number.is_finite() or not (Decimal("0") <= number <= Decimal("4")) or number.as_tuple().exponent < -2:
        raise ValueError(message)
    try:
        return number.quantize(Decimal("0.01"))
    except InvalidOperation as error:
        raise ValueError(message) from error


Gpa = Annotated[Decimal | None, BeforeValidator(_gpa)]


def _distinct(values: list) -> list:
    if len(set(values)) != len(values):
        raise ValueError("Each value can be chosen once")
    return values


def _accepted_fields(values: list[VacancyField]) -> list[VacancyField]:
    if any(value not in ACCEPTED_FIELDS for value in values):
        raise ValueError("This field of work is no longer offered")
    return values


# ---- student ----------------------------------------------------------------------------------


class Contacts(BaseModel):
    phone: Phone = None
    whatsapp: Phone = None
    telegram: Telegram = None
    linkedin_url: Url = None
    github_url: Url = None
    website_url: Url = None


EntryDescription = Optional(1500)


class ProjectIn(BaseModel):
    title: Required(2, 80)
    description: EntryDescription = None
    url: Url = None


class LanguageIn(BaseModel):
    language: Required(2, 40)
    level: LanguageLevel


_MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")
_FIRST_YEAR = 1950
_LATEST_ZONE = timezone(timedelta(hours=14))


def _current_month() -> str:
    """"YYYY-MM" of now in UTC+14, the latest time zone: a student whose local month has turned is never refused."""
    return datetime.now(UTC).astimezone(_LATEST_ZONE).strftime("%Y-%m")


def _month(value: str) -> str:
    """A real month from 1950-01, "YYYY-MM". The regex alone lets `0000-01` through."""
    match = _MONTH_RE.match(value) if isinstance(value, str) else None
    if match is None or int(match.group(1)) < _FIRST_YEAR:
        raise ValueError("Choose a month and year, from 1950")
    return value


class ExperienceIn(BaseModel):
    role: Required(2, 80)
    organisation: Required(2, 120)
    kind: ExperienceKind
    start: str
    end: str | None  # a required key: null means "present"
    description: EntryDescription = None

    @field_validator("start", mode="after")
    @classmethod
    def _start_is_a_past_month(cls, value: str) -> str:
        _month(value)
        if value > _current_month():
            raise ValueError("Choose a month that isn't in the future")
        return value

    @field_validator("end", mode="after")
    @classmethod
    def _end_follows_start(cls, value: str | None, info: ValidationInfo) -> str | None:
        if value is None:
            return None
        _month(value)
        if value > _current_month():
            raise ValueError("Choose a month that isn't in the future")
        start = info.data.get("start")  # absent when the start itself failed; its own error is enough
        if start is not None and value < start:
            raise ValueError("The end is before the start. Choose a later month")
        return value


FullName = Required(2, 80)
University = Required(2, 120)
Major = Required(2, 120)
About = Optional(2000)
LookingForFields = Annotated[
    list[VacancyField], Field(max_length=3), AfterValidator(_distinct), AfterValidator(_accepted_fields)
]
PositionTypes = Annotated[list[VacancyType], Field(min_length=1, max_length=4), AfterValidator(_distinct)]


def _year_fits_the_degree(value: int | None, info: ValidationInfo) -> int | None:
    if info.data.get("graduated"):
        if value is not None:
            raise ValueError("Leave the year of study empty for a graduate")
        return None
    degree = info.data.get("degree")
    if degree is None:  # the degree itself failed; its own error is enough
        return value
    top = DEGREE_MAX_YEAR[degree]
    if value is None or not (1 <= value <= top):
        raise ValueError(f"Choose a year from 1 to {top}, or Graduated")
    return value


# Field validators (not model validators) keep 422 locations on the fields themselves.
StudyYear = Annotated[int | None, AfterValidator(_year_fits_the_degree)]


def _each_language_once(value: list[LanguageIn]) -> list[LanguageIn]:
    seen = [language.language.casefold() for language in value]
    if len(set(seen)) != len(seen):
        raise ValueError("Each language can be listed once")
    return value


type Languages[T: LanguageIn] = Annotated[list[T], Field(max_length=10), AfterValidator(_each_language_once)]


class _StudentProfileFields(BaseModel):
    full_name: FullName
    university: University
    degree: Degree
    major: Major
    graduated: bool = False  # before study_year: its validator reads it
    study_year: StudyYear = Field(default=None, validate_default=True)
    gpa: Gpa = None
    looking_for_fields: LookingForFields = Field(default_factory=list)
    position_types: PositionTypes
    city: City | None = None
    about: About = None
    contacts: Contacts = Field(default_factory=Contacts)
    projects: list[ProjectIn] = Field(default_factory=list, max_length=10)
    languages: Languages[LanguageIn] = Field(default_factory=list)
    # None = the key was not sent: create stores none, update keeps the stored entries (015 research R3).
    experiences: list[ExperienceIn] | None = Field(default=None, max_length=10)


class StudentProfileIn(_StudentProfileFields):
    visibility_line_shown: bool = False


class StudentProfileUpdate(_StudentProfileFields):
    version: int


class StudentSectionWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int
    account_id: int


class AboutYouSection(StudentSectionWrite):
    full_name: FullName
    city: City | None
    about: About


class StudiesSection(StudentSectionWrite):
    university: University
    degree: Degree
    major: Major
    graduated: bool  # before study_year: its validator reads it
    study_year: StudyYear
    gpa: Gpa


class LookingForSection(StudentSectionWrite):
    position_types: PositionTypes
    looking_for_fields: LookingForFields


class SectionLanguageIn(LanguageIn):
    model_config = ConfigDict(extra="forbid")


class LanguagesSection(StudentSectionWrite):
    languages: Languages[SectionLanguageIn]


class ContactsSection(StudentSectionWrite):
    phone: Phone
    whatsapp: Phone
    telegram: Telegram
    linkedin_url: Url
    github_url: Url
    website_url: Url


class ProjectWrite(StudentSectionWrite, ProjectIn):
    description: EntryDescription
    url: Url


class ExperienceWrite(StudentSectionWrite, ExperienceIn):
    description: EntryDescription


class ProjectOut(BaseModel):
    title: str
    description: str | None
    url: str | None


class ExperienceOut(BaseModel):
    role: str
    organisation: str
    kind: ExperienceKind
    start: str
    end: str | None
    description: str | None


class OwnProjectOut(ProjectOut):
    id: int


class OwnExperienceOut(ExperienceOut):
    id: int


class LanguageOut(BaseModel):
    language: str
    level: LanguageLevel


class VisibilityUpdate(BaseModel):
    visible: bool


class VisibilityOut(BaseModel):
    visible_to_employers: bool
    visibility_changed_at: UtcDatetime | None
    visibility_notice: bool


class ContactsOut(BaseModel):
    # Stored values are read as-is, not revalidated when saving an unrelated section.
    phone: str | None
    whatsapp: str | None
    telegram: str | None
    linkedin_url: str | None
    github_url: str | None
    website_url: str | None


class StudentProfileOut(VisibilityOut):
    full_name: str
    university: str
    degree: Degree
    major: str
    study_year: int | None
    graduated: bool
    gpa: str | None  # "3.45"
    looking_for_fields: list[VacancyField]
    position_types: list[VacancyType]
    city: City | None
    about: str | None
    contacts: ContactsOut
    projects: list[OwnProjectOut]
    languages: list[LanguageOut]
    experiences: list[OwnExperienceOut]
    version: int
    created_at: UtcDatetime
    updated_at: UtcDatetime


# ---- company ----------------------------------------------------------------------------------


class CompanyProfileIn(BaseModel):
    name: Required(2, 120)
    industry: Industry
    size: CompanySize
    website: Url = None
    city: City | None = None
    description: Optional(1000) = None


class CompanyProfileUpdate(CompanyProfileIn):
    version: int


class CompanyProfileOut(BaseModel):
    name: str
    industry: Industry
    size: CompanySize
    website: str | None
    city: City | None
    description: str | None
    version: int
    created_at: UtcDatetime
    updated_at: UtcDatetime
