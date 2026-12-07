from datetime import timedelta
from decimal import Decimal

import pytest

from src.catalog.enums import City, LanguageLevel, VacancyField
from src.cv.models import CvFormat, StudentCv
from src.profiles.models import StudentLanguage, StudentProject
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.candidates.helpers import NICE, NOW, ORIGINAL, REQUIRED

@pytest.fixture
def candidate_factory(db, make_user, make_student_profile):
    async def make(label, skills=('Python', 'SQL'), *, told=True, visible=True, at=NOW, with_cv=False):
        user = await make_user(email=f'{label}@example.test')
        profile = await make_student_profile(
            user, full_name=f'{label.title()} Example', university='Example Technical University',
            major='Information Systems', city=City.almaty, gpa=Decimal('3.62'), telegram='bike_share_student',
            about='I built a bike-share dashboard that compares station traffic on class days and weekends.',
            updated_at=at, visible_to_employers=visible, visibility_told_at=NOW if told else None,
            looking_for_fields=[VacancyField.data_analytics],
            projects=[StudentProject(position=0, title='Bike-share dashboard',
                                     description='Tracked peak demand by station and hour.',
                                     url='https://example.test/bikes')],
            languages=[StudentLanguage(position=0, language='English', level=LanguageLevel.fluent)],
        )
        for position, name in enumerate(skills):
            db.add(StudentSkill(profile_id=profile.id, key=skill_key(name), name=name, position=position))
        cv = None
        if with_cv:
            cv = StudentCv(profile_id=profile.id, file_name='Bike_share_CV.pdf', format=CvFormat.pdf,
                           size_bytes=len(ORIGINAL), content=ORIGINAL, uploaded_at=NOW)
            db.add(cv)
        await db.commit()
        return profile.id, cv.id if cv else None
    return make


@pytest.fixture
def candidate_clock(freeze_now):
    freeze_now(NOW)


@pytest.fixture
def opportunity_factory(employer, make_vacancy):
    async def make(**overrides):
        return await make_vacancy(employer, **(dict(
            title='Junior Data Analyst', field=VacancyField.data_analytics, status=VacancyStatus.open,
            closes_at=NOW + timedelta(days=7), required=REQUIRED, nice=NICE,
            description='Clean bike-share trip data and build a weekly dashboard for station planners.',
        ) | overrides))
    return make
