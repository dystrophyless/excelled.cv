"""Invented non-IT quickstart data. Run with python -m src.scripts.non_it_seed.

Accounts use @non-it.test and password matching-seed-pass. Existing email accounts are skipped.
"""
import asyncio
import os
import sys
from datetime import UTC, datetime

from src.auth.utils import hash_password
from src.career.catalogue import CATALOGUE
from src.career.inputs import answers_fp, build_records, profile_fp, read_inputs
from src.career.models import CareerAnswers, CareerResult
from src.catalog.enums import CompanySize, Industry, VacancyField as F, VacancyType as T
from src.database import SessionMaker, async_engine
from src.scripts.matching_seed import (
    SEED_PASSWORD, Employer, Opp, Student, _employer, _exists, _opportunity, _require_seed_target, _student,
)

EMPLOYERS = (
    Employer('finance@non-it.test', 'Fictional Ledger', Industry.finance, CompanySize.s11_50, 'An invented accounting firm.'),
    Employer('marketing-employer@non-it.test', 'Fictional Signal', Industry.media, CompanySize.s11_50, 'An invented marketing agency.'),
    Employer('engineering@non-it.test', 'Fictional Workshop', Industry.other, CompanySize.s11_50, 'An invented engineering firm.'),
)

OPPORTUNITIES = (
    Opp('accounting', 'Accounting intern', T.internship, F.finance, ('1C', 'Excel'), (), 'Help prepare accounts.', 0),
    Opp('audit', 'Audit intern', T.internship, F.finance, ('IFRS',), (), 'Help review financial reports.', 0),
    Opp('analysis', 'Financial analyst intern', T.internship, F.finance, ('Financial Modeling',), (), 'Help prepare forecasts.', 0),
    Opp('marketing', 'Marketing intern', T.internship, F.marketing, ('SMM',), (), 'Help plan campaigns.', 1),
    Opp('ads', 'Advertising intern', T.internship, F.marketing, ('Google Ads',), (), 'Help review campaigns.', 1),
    Opp('sales', 'Sales intern', T.internship, F.sales, ('Communication',), (), 'Help contact customers.', 1),
    Opp('mechanical', 'Mechanical intern', T.internship, F.engineering, ('SolidWorks',), (), 'Help design components.', 2),
    Opp('civil', 'Civil intern', T.internship, F.engineering, ('Revit',), (), 'Help prepare building plans.', 2),
    Opp('general', 'Engineering assistant', T.internship, F.engineering, ('Excel',), (), 'Help maintain project records.', 2),
)

STUDENTS = (
    Student('accounting', 'Alex Ledger', 'Invented University', 'Accounting', 3, (F.finance,), (T.internship,),
            ('1C', 'IFRS', 'Excel'), 'I enjoy preparing financial reports.',
            (('Campus accounts', 'I prepared a financial report for a student club.'),)),
    Student('marketing', 'Robin Signal', 'Invented University', 'Marketing', 3, (F.marketing,), (T.internship,),
            ('SMM', 'Google Ads'), 'I enjoy planning campaigns.',
            (('Campus campaign', 'I planned a social media campaign for a student club.'),)),
    Student('mechanical', 'Morgan Workshop', 'Invented University', 'Mechanical Engineering', 3, (F.engineering,), (T.internship,),
            ('SolidWorks', 'AutoCAD'), 'I enjoy designing mechanical components.',
            (('Campus mechanism', 'I designed a mechanism for a student project.'),)),
)


async def _career(db, profile_id, kinds, directions, now):
    answers = CareerAnswers(profile_id=profile_id, kinds=kinds, not_sure=False, saved_at=now)
    db.add(answers)
    await db.flush()
    inputs = await read_inputs(db, profile_id)
    records, anchors = build_records(inputs)
    saved = []
    for direction, source, field, kind in directions:
        record = next(record for record in records if record['kind'] == source)
        anchor = anchors[record['source_id']]
        evidence = {'id': 'e1', 'source': anchor.source, 'label': anchor.label, 'quote': record[field],
                    'kind': kind, 'record_hash': anchor.record_hash, 'field': field}
        saved.append({'id': direction, 'evidence': [evidence], 'why_clauses': []})
    db.add(CareerResult(profile_id=profile_id, made_at=now, catalogue_version=CATALOGUE.version,
                        profile_fp=profile_fp(inputs, CATALOGUE.version), answers_fp=answers_fp(answers),
                        not_sure=False, directions=saved))


async def seed(db, now=None):
    await _require_seed_target(db)
    now = now or datetime.now(UTC)
    password_hash = hash_password(SEED_PASSWORD)
    for index, employer in enumerate(EMPLOYERS):
        if await _exists(db, employer.email):
            continue
        owner = await _employer(db, employer, password_hash)
        for order, opp in enumerate(OPPORTUNITIES):
            if opp.employer == index:
                await _opportunity(db, opp, owner, now, order)
    for student in STUDENTS:
        email = f'{student.slug}@non-it.test'
        if await _exists(db, email):
            continue
        profile_id = await _student(db, student, password_hash, email=email,
                                    profile_values={'visible_to_employers': True, 'visibility_told_at': now})
        if student.slug == 'accounting':
            await _career(db, profile_id, ['money'], [
                ('accountant-auditor', 'project', 'description', 'done'),
                ('financial-analyst', 'studies', 'major', 'related'),
            ], now)
        elif student.slug == 'mechanical':
            await _career(db, profile_id, ['engineering'], [
                ('mechanical', 'project', 'description', 'done'),
                ('civil', 'studies', 'major', 'related'),
            ], now)


async def main():
    if os.environ.get('ENVIRONMENT', 'production') == 'production':
        raise RuntimeError('Refusing to seed in production')
    try:
        async with SessionMaker.begin() as db:
            await seed(db)
    finally:
        await async_engine.dispose()


if __name__ == '__main__':
    if sys.platform == 'win32':
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
