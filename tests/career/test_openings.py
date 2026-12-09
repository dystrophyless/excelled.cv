from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from src.career.catalogue import CATALOGUE
from src.career.inputs import answers_fp, profile_fp, read_inputs
from src.career.models import CareerResult
from src.career.schemas import Answers
from src.catalog.enums import VacancyField
from src.matching.repository import read_matches
from src.student_skills.models import StudentSkill
from src.users.models import UserRole
from src.vacancies.models import Vacancy, VacancyStatus
from tests.career.test_runs import api, check, make_api  # noqa: F401


@pytest.fixture
async def post(make_user, make_company_profile, make_vacancy):
    owner = await make_user(email='openings-owner@example.test', role=UserRole.employer)
    await make_company_profile(owner, name='Example Workshop')
    now = datetime.now(UTC)

    async def publish(title, required, *, field=VacancyField.backend, days=1, **overrides):
        values = dict(status=VacancyStatus.open, field=field, published_at=now - timedelta(days=days),
                      closes_at=now + timedelta(days=1)) | overrides
        return await make_vacancy(owner, title=title, required=required, **values)

    return publish


async def seed_result(api, db, *ids):
    answers = Answers.model_validate(check(await api.put(), 200)['answers'])
    inputs = await read_inputs(db, api.profile_id)
    db.add(CareerResult(profile_id=api.profile_id, made_at=datetime(2026, 12, 9, tzinfo=UTC),
                        catalogue_version=CATALOGUE.version, profile_fp=profile_fp(inputs, CATALOGUE.version),
                        answers_fp=answers_fp(answers), not_sure=False,
                        directions=[dict(id=id_, evidence=[], why_clauses=[]) for id_ in ids]))
    await db.commit()


async def openings(api):
    return {direction['id']: direction['openings'] for direction in (await api.get())['result']['directions']}


def ids(section):
    return [item['id'] for item in section['items']]


async def test_backend_stack_uses_required_markers_and_group_uses_whole_field(api, db, post):
    await seed_result(api, db, 'backend-python', 'backend-java', 'backend')
    python = await post('Backend Python', ['Python'], days=3)
    java = await post('Backend Java', ['Java', 'SQL', 'Git'], days=2)
    generic = await post('Backend generic', ['SQL', 'Git'])
    rows = await openings(api)
    assert ids(rows['backend-python']) == [python.id]
    assert ids(rows['backend-java']) == [java.id]
    assert ids(rows['backend']) == [generic.id, java.id, python.id]
    assert all(item['percent'] is None for item in rows['backend']['items'])
    both = await post('Backend two stacks', ['Python', 'Java'])
    rows = await openings(api)
    assert set(ids(rows['backend-python'])) == {python.id, both.id}
    assert set(ids(rows['backend-java'])) == {java.id, both.id}


async def test_react_uses_skill_aliases_and_not_nice_to_have_or_other_fields(api, db, post):
    await seed_result(api, db, 'frontend-react', 'accountant-auditor')
    await post('Backend with React', ['React'])
    await post('Frontend with Vue', ['Vue'], field=VacancyField.frontend, nice=['React'])
    rows = await openings(api)
    assert rows['frontend-react'] == dict(state='none_now', items=[], all_link=True,
                                         field=dict(value='frontend', label='Frontend'))
    assert rows['accountant-auditor'] == dict(state='no_field', items=[], all_link=False, field=None)
    alias = await post('Frontend with React.js', ['React.js'], field=VacancyField.frontend)
    assert ids((await openings(api))['frontend-react']) == [alias.id]


async def test_other_requires_direction_specific_markers_and_manual_qa_is_catch_all(api, db, post):
    await seed_result(api, db, 'business-analyst', 'it-support', 'qa-manual')
    analyst = await post('Analyze requirements', ['BPMN'], field=VacancyField.other)
    support = await post('Support systems', ['Active Directory'], field=VacancyField.other)
    await post('Unrelated Other', ['Git'], field=VacancyField.other, nice=['UML', 'Help Desk'])
    qa = await post('Test software', ['Selenium'], field=VacancyField.qa)
    rows = await openings(api)
    assert ids(rows['business-analyst']) == [analyst.id] and not rows['business-analyst']['all_link']
    assert ids(rows['it-support']) == [support.id] and not rows['it-support']['all_link']
    assert ids(rows['qa-manual']) == [qa.id] and rows['qa-manual']['all_link']


async def test_openings_rank_with_010_and_keep_postings_below_threshold(api, db, post):
    db.add(StudentSkill(profile_id=api.profile_id, position=0, key='python', name='Python'))
    await db.commit()
    await seed_result(api, db, 'backend-python', 'backend-java')
    best = await post('Best score', ['Python'], days=5)
    older_tie = await post('Older tie', ['Python', 'SQL'], days=3)
    newer_tie = await post('Newer tie', ['Python', 'Git'], days=2)
    await post('Fourth', ['Python', 'SQL', 'Git'], days=1)
    below = await post('Below threshold', ['Java'], days=1)
    rows = await openings(api)
    assert ids(rows['backend-python']) == [best.id, newer_tie.id, older_tie.id]
    matches = await read_matches(api.profile_id, datetime.now(UTC))
    percents = {pair.opportunity.id: pair.opportunity.match.percent for pair in matches.pairs}
    assert rows['backend-python']['items'] == [
        dict(id=item.id, title=item.title, company='Example Workshop', type='internship', work_format='hybrid',
             city='almaty', percent=percents[item.id]) for item in (best, newer_tie, older_tie)
    ]
    detail = await api.client.get(f'/api/student/opportunities/{best.id}', headers=api.headers)
    assert detail.status_code == 200 and detail.json()['match']['percent'] == percents[best.id]
    assert rows['backend-java']['items'][0]['id'] == below.id
    assert rows['backend-java']['items'][0]['percent'] is None


async def test_openings_are_live_and_do_not_stale_or_replace_result(api, db, post):
    await seed_result(api, db, 'backend-python')
    first = await post('Closes', ['Python'])
    second = await post('Pauses', ['Python'])
    third = await post('Deadline', ['Python'])
    initial = (await api.get())['result']
    assert set(ids(initial['directions'][0]['openings'])) == {first.id, second.id, third.id}
    await db.execute(update(Vacancy).where(Vacancy.id == first.id).values(status=VacancyStatus.closed))
    await db.execute(update(Vacancy).where(Vacancy.id == second.id).values(status=VacancyStatus.paused))
    await db.execute(update(Vacancy).where(Vacancy.id == third.id).values(closes_at=datetime.now(UTC)))
    await db.commit()
    await post('Unpublished', ['Python'], published_at=None)
    remaining = await post('Still open', ['Python'])
    current = (await api.get())['result']
    assert current['made_at'] == initial['made_at'] and current['stale'] == []
    assert ids(current['directions'][0]['openings']) == [remaining.id]
