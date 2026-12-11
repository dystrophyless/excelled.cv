"""Seed invented data for opportunity matching and recommended candidates.

    uv run python -m src.scripts.matching_seed --quickstart   # employer, opportunities A-E, two students
    uv run python -m src.scripts.matching_seed --live-set     # 10 students, 20 opportunities (SC-001/SC-007) + reference
    uv run python -m src.scripts.matching_seed --cold         # 10 more students nobody has opened Matches for (SC-006)

    uv run python -m src.scripts.matching_seed --candidates       # replace the 011 candidates fixture
    uv run python -m src.scripts.matching_seed --candidates --applications  # add the 012 walkthrough
    uv run python -m src.scripts.matching_seed --check-best-fit  # read SC-005 rankings from that fixture

Refuses to run when ENVIRONMENT=production (the default when the variable is unset: set ENVIRONMENT=development).
Writing modes require a loopback connection to an isolated database named novio_test, novio_qs*, or novio_dev*.
Everything is invented: companies, people, e-mails (`@fictional.example`), texts. Every account has the password
`SEED_PASSWORD` so a reviewer can sign in. The 010 opportunities are inserted open with a deadline 30 days from now.
The 011 modes use the dedicated `@candidates-seed.example` domain and a separate labelled reference.

Idempotency in 010: each seed mode runs in one transaction and is all or nothing. A mode whose marker accounts already exist
(its employer for --quickstart, the first employer for --live-set, the first cold student for --cold) writes nothing,
prints "already seeded" and exits 0. To seed again, delete those users first. `--cold` needs the live set (it matches
against its opportunities) and refuses with exit code 1 if it is missing. `--live-set` also (re)writes
`specs/010-opportunity-matching/reference/matching-set.json` (the file needs no database; see `reference_document`).

Best-fit labelling rule (SC-001): for each live-set student, `best` is the opportunity a careful human reviewer would
pick as the one the student should apply to first, judged from the student's profile text, goals, seniority and skills
as a whole. It is NOT the highest percent: the percent only counts shared skill names and the field, so the label is
written down here, by hand, before any run and is never adjusted to the scores afterwards.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import selectors
import sys
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING

from sqlalchemy import delete, func, insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import City, CompanySize, Degree, Industry, LanguageLevel, WorkFormat
from src.catalog.enums import VacancyField as F
from src.catalog.enums import VacancyType as T
from src.matching.score import MIN_PERCENT, match_rank_key, score
from src.profiles.models import experience_period
from src.scripts import applications_seed_data as app_data
from src.scripts.candidates_seed_data import OTHER_POSTING, PORTFOLIOS, POSTINGS, Portfolio, Posting
from src.skills.normalize import skill_key

if TYPE_CHECKING:
    from src.users.models import User

SEED_PASSWORD = "matching-seed-pass"
REFERENCE_PATH = Path(__file__).resolve().parents[2] / "specs" / "010-opportunity-matching" / "reference" / "matching-set.json"
EMAIL_DOMAIN = "fictional.example"
CANDIDATES_DOMAIN = "candidates-seed.example"
BEST_FIT_PATH = REFERENCE_PATH.parents[2] / "011-candidate-matching" / "reference" / "best-fit.json"
LABELLING_RULE = " ".join(__doc__.split("Best-fit labelling rule (SC-001): ")[1].split())


@dataclass(frozen=True)
class Opp:
    key: str
    title: str
    type: T
    field: F
    required: tuple[str, ...]
    nice: tuple[str, ...]
    description: str
    employer: int = 0
    city: City = City.almaty


@dataclass(frozen=True)
class Student:
    slug: str
    name: str
    university: str
    major: str
    year: int | None  # None = graduated
    fields: tuple[F, ...]
    types: tuple[T, ...]
    skills: tuple[str, ...]
    about: str
    projects: tuple[tuple[str, str], ...]  # 1-3 (title <= 80, description <= 300)
    degree: Degree = Degree.bachelor
    best: str = ""  # live set only: key of the labelled best-fit opportunity
    why: str = ""
    # (role, organisation, period text as shown to the AI, description); the 015 experience set only, never seeded
    experiences: tuple[tuple[str, str, str, str | None], ...] = ()

    @property
    def email(self) -> str:
        return f"{self.slug}@{EMAIL_DOMAIN}"


@dataclass(frozen=True)
class Employer:
    email: str
    name: str
    industry: Industry
    size: CompanySize
    description: str


# Posting texts live in one table so the Opp rows below stay readable. They are written like real Almaty
# postings: a company paragraph, concrete tasks, requirements and conditions; a third of them in Russian.
# Only the TEXT may change here: skills, field and type decide the percent and must not be edited for style.
DESC = {
    "A": """\
Quickstart Works is a small product company in Almaty: eleven engineers, two designers and a support lead who sits next to the developers. We build an internal toolkit that other teams of the group use every day, and the platform team keeps it running.

What you will do
- Add small endpoints to the internal parcel-label service in Python and cover them with unit and API tests.
- Write SQL queries for the weekly usage summary that the support lead reads on Monday, and check the numbers against the raw tables.
- Reproduce bugs from support tickets locally, find the cause with your mentor and send a fix for review.
- Review one pull request a week from a teammate to learn how the code is organised.
- Describe every service you touch in a short README: how to start it, which tables it reads, what breaks first.

Requirements
- Python basics (functions, classes, virtual environments) and simple SQL: joins and grouping.
- You can explain your own pet project or coursework in a few sentences.
- Docker is a plus, not a must.

Conditions
- 3 months, 20-25 hours a week, hybrid: two days a week in our office near Dostyk Avenue, the rest from home.
- A mentor from the platform team, a weekly one-to-one, a paid internship with a possible offer for a junior role.""",
    "B": """\
Мы — небольшая команда продаж и аналитики в компании Quickstart Works. Менеджеры задают много вопросов к данным, а отвечать на них сейчас приходится вручную из нескольких выгрузок. Ищем аналитика, который наведёт в этом порядок.

Чем заниматься
- Каждую неделю собирать отчёт по продажам в Excel и SQL: выручка по регионам, средний чек, доля повторных заказов.
- Отвечать на вопросы менеджеров по продажам: почему просела конверсия в Шымкенте, какие клиенты не заказывали больше двух месяцев.
- Сверять данные из CRM с выгрузками бухгалтерии и находить расхождения.
- Описывать, как считается каждый показатель, чтобы цифры одинаково понимали все.
- Раз в месяц показывать руководителю отдела короткую презентацию с выводами и предложениями.

Требования
- Уверенный SQL (JOIN, группировки, оконные функции будут плюсом) и Excel (сводные таблицы, ВПР).
- Внимательность к цифрам и умение объяснять результат простыми словами.
- Python для обработки данных приветствуется.

Условия
- Полная занятость, офис в Алматы, график 9:00–18:00, пятница сокращённая.
- Оформление по ТК РК, оплачиваемый отпуск, обучение за счёт компании.
- Наставник — ведущий аналитик отдела.""",
    "C": """\
The product owner of our internal tools has a long list of screens that still look like they were drawn in 2014. Quickstart Works is looking for a design intern to redraw them with her, one tool at a time. You will not be alone: a developer joins every review and tells you honestly what is easy to build.

What you will do
- Redesign the request form of the equipment booking tool in Figma: fewer fields, clearer errors, one primary button.
- Sit with colleagues from the warehouse and the office while they use the tool and write down where they hesitate.
- Prepare clickable prototypes and walk the product owner and the developer through them on Thursday reviews.
- Build a small set of reusable components (buttons, tables, form rows) so the next screens go faster.
- Hand the final screens to developers with spacing, states and short notes.

Requirements
- Figma at a confident level; a portfolio or a course project with at least two screens you can explain.
- Basic understanding of how forms and tables work on the web.
- You are comfortable hearing that your first option is not the best one.

Conditions
- 3 months, 4 days a week, in the office in Almaty with the option to work from home on Fridays.
- Internship stipend; mentor: the product owner.""",
    "D": """\
Quickstart Works runs a billing service that issues invoices to about four hundred corporate customers. The API is written in Python with a PostgreSQL database. Two developers maintain it now and we need a third pair of hands before the quarter close.

What you will do
- Maintain the billing API: fix bugs found by finance, extend existing endpoints with new fields.
- Write tests for every new endpoint before it is merged and add missing tests for old ones.
- Optimise two or three slow SQL queries behind the monthly invoice export.
- Investigate failed payment callbacks: read logs, find the pattern, propose a fix.
- Take part in code reviews and the weekly release.

Requirements
- Python 3 and SQL at the level of a first job; you have written an API or a service before, even at university.
- Git, pull requests, reading someone else's code.
- Nice to have: Docker, experience with payment or accounting data.

Conditions
- Full time, hybrid (3 days in the Almaty office), flexible start of the day.
- Salary discussed after a technical conversation, a probation period of 3 months, health insurance after probation.""",
    "E": """\
Мы ищем помощника в офис компании Quickstart Works в Алматы. Офис небольшой: сорок сотрудников на двух этажах, переговорная, кухня и склад канцелярии. Нужен человек, который держит этот порядок и с которым приятно общаться.

Чем заниматься
- Встречать гостей и кандидатов на собеседования, предупреждать сотрудников и провожать в переговорную.
- Заказывать воду, кофе, канцелярию и расходники для принтеров, сверять накладные и вести список закупок.
- Вести общий календарь: бронь переговорных, визиты, дни рождения команды, выезды.
- Принимать курьеров и почту, раскладывать документы по папкам и передавать их бухгалтерии.
- Следить, чтобы оргтехника работала: при поломке вызывать мастера и контролировать ремонт.
- Организовывать небольшие корпоративные встречи и обеды по пятницам.

Требования
- Грамотная речь, вежливость, аккуратность.
- Уверенная работа с почтой, календарём и таблицами.
- Казахский или английский язык будет плюсом.

Условия
- Частичная занятость, 4 часа в день по графику 2/2 или по договорённости, офис в Алматы.
- Оплата ежемесячно, возможно оформление на полный день позже.""",
    "backend-python": """\
Brightfield Systems is an Almaty software company of about a hundred and twenty people. We started fifteen years ago with a single warehouse program for a regional distributor and today we build logistics software: route planning, parcel tracking, driver apps and the dashboards that dispatchers watch all day. Our customers are retailers, pharmacy chains and delivery services in Kazakhstan and Uzbekistan, and when something stops working at six in the morning, a real truck waits at a real gate. That is why we care about boring things: tests, code review, clear logs and calm releases.

The platform team is eight engineers. We own the internal services that every product depends on: authentication, notifications, a shared address directory, a file store for waybills. Most of the code is Python with PostgreSQL, deployed in containers. The team works in two-week iterations, holds a short stand-up in the morning and a longer engineering review on Thursdays where anybody can bring a problem, including interns. Interns have joined us for four summers in a row; three of them now work in the company full time. Each intern gets a mentor, a laptop, a desk next to the team and a real, small corner of the system that is theirs by the end of the first month. We do not hand out slides to read for three weeks. We would rather give you a ticket on day three and help you finish it.

Our office is on the fifth floor of a business centre in the Bostandyk district, ten minutes from the metro. The kitchen has a table-football table that nobody plays on, a shelf of books lent by colleagues, and a whiteboard where the team draws every architecture decision before it is written in code. Lunch is together at one o'clock, and interns are invited from the first day.

What you will do
- Build small internal APIs in Python, for example an endpoint that returns delivery time windows for an address.
- Write unit and integration tests and run them in the CI pipeline.
- Review SQL queries together with your mentor and fix slow ones in the address directory.
- Fix bugs reported by the support team and write a short note for each fix.
- Present what you built at the Thursday review.

Requirements: Python, SQL, Git; basic understanding of HTTP. Docker is a plus.
Conditions: 3 months, 25 hours a week, hybrid, stipend, a decision on a junior offer at the end.""",
    "backend-java": """\
Brightfield Systems — разработчик ПО для логистики из Алматы, около 120 сотрудников. Наши продукты ежедневно используют службы доставки и розничные сети: маршрутизация, трекинг посылок, мобильные приложения курьеров.

Ищем Junior Java Backend Developer в команду сервиса заказов. Это сердце платформы доставки: через него проходят все заказы, от создания до вручения. В команде пять разработчиков, тестировщик и аналитик.

Чем заниматься
- Исправлять баги в сервисе заказов: разбирать логи, воспроизводить проблему, писать тест и исправление.
- Расширять REST-эндпоинты на Java и Spring Boot, например добавить в заказ признак «хрупкий груз» и передать его курьерскому приложению.
- Писать и поддерживать SQL-запросы к PostgreSQL, следить за индексами в таблице статусов заказов.
- Участвовать в код-ревью: и показывать свой код, и разбирать чужой.
- Помогать с интеграцией с партнёрами: сопоставлять поля в обмене заказами, проверять ответы сторонних API.
- Участвовать в ежемесячных релизах и дежурстве по очереди с коллегами (после испытательного срока).

Требования
- Java (Core, коллекции, исключения), основы Spring Boot или желание быстро их освоить.
- SQL на уровне соединений и агрегаций, Git.
- Опыт дипломного или учебного проекта на Java, который вы можете показать.
- Docker и Linux — плюс.

Условия
- Полная занятость, гибрид: три дня в офисе, два дня удалённо.
- Испытательный срок 3 месяца, наставник из команды заказов, компенсация обучения и конференций.
- Медицинская страховка, оплачиваемые 24 дня отпуска.""",
    "frontend-intern": """\
We are the frontend team of Brightfield Systems' customer portal: three developers and a designer who sit together and share one backlog. Customers log in to follow their deliveries, download invoices and ask for changes in their contracts, and the dashboard is the first page they open every morning.

You'll work on

1. Moving a few old pages of the merchant web cabinet to Vue 3 and the Composition API, one page at a time, together with a developer who has done the same for the delivery history page.
2. Building the "late deliveries" widget for the customer dashboard from the designer's mock-up: a table with filters, an empty state and a loading state.
3. Fixing layout bugs reported from phones, mostly in CSS: overflowing tables, buttons under the keyboard, cut-off dates.
4. Writing small unit tests for the components you touch.
5. Checking forms for keyboard navigation and visible focus, as asked by our accessibility checklist.

You'll learn how a task goes from a design file to production: review, preview environment, release on Tuesday. Expect pair programming and small, well-defined tasks during the first month; later you take tickets on your own.

What we expect: JavaScript, HTML and CSS you can show in a pet project or a course assignment; Git. Any modern framework knowledge helps; React is a plus and we will teach the rest.

Format: internship for 3 months, 20 hours a week, you can combine it with classes; offices in Almaty, with remote work on Wednesdays. A stipend is paid every month.""",
    "react-junior": """\
Quillmark Studio is a product and design studio with a bench of twenty people in Almaty. We build web products for clients who value taste: a booking platform for guesthouses in the Altai and the Tian Shan, a loyalty app for a coffee roaster, a portal for a small private clinic.

The role is a junior developer on the booking web app. You join a squad of two developers, a designer and a project manager, and work on the guest-facing flow: search, availability calendar, checkout.

Responsibilities
- Build features in React and TypeScript from design hand-off to release: for instance a price breakdown panel that updates when the guest changes dates or the number of guests.
- Connect screens to our REST API and handle slow responses and errors gracefully.
- Write component tests in Jest for the pieces that have business logic, like the discount calculator.
- Review the designer's Figma files before development and ask the questions that save a week later.
- Fix production bugs found by guesthouse owners within the day, with the help of a teammate on duty.

Requirements
- JavaScript, TypeScript and React: hooks, state, forms. A project on GitHub is the best CV.
- A good eye for details in CSS.
- Git workflow with pull requests; English to read documentation.

We offer
- Full-time position, 5-day week, hybrid with two office days in Almaty.
- A mentor for the first three months, a budget for courses and a MacBook.
- Salary reviewed after six months.""",
    "android-intern": """\
Quillmark Studio is building an Android ticketing app for a network of regional theatres and concert halls. The first version is in the Play Store and the audience is growing faster than we planned, so the mobile squad needs one more pair of hands. You would work with two Android developers and a designer.

You will:
* implement new screens in Kotlin from Figma, such as the seat-picker for a hall or the "my tickets" list with a QR code;
* fix defects reported by users and by the QA engineer, with a clear description and steps to reproduce them;
* write simple unit tests for view models;
* learn our release process: build variants, internal testing track, staged rollout, release notes in two languages;
* join a weekly demo where each of us shows a result to the project manager.

You should know Kotlin basics and Git, and have tried the Android SDK in at least one course or hobby project (ideally you can show an APK or a repository). English to read documentation is a plus.

We give you a real device for testing, a mentor from the squad, and a stipend. The internship lasts 3 months, 20 hours a week, in the Almaty office or remote by agreement.""",
    "data-analyst": """\
Northgate Data Works — аналитическая консалтинговая компания в Алматы. Мы помогаем розничным сетям, дистрибьюторам и операторам связи понимать свои продажи и операции. У нас 35 человек, большая часть — аналитики и инженеры данных. Новичков мы не бросаем в воду: первые недели вы работаете в паре с опытным коллегой.

Что делать
- Готовить еженедельные отчёты по продажам и операциям для клиентов: динамика по филиалам, остатки, возвраты.
- Поддерживать в порядке отчётные таблицы в базе данных: проверять, что загрузка отработала и цифры сходятся с источником.
- Писать SQL-запросы по запросам аккаунт-менеджеров, например найти товары, у которых за две недели вдвое выросли возвраты.
- Строить дашборды в Tableau или Looker по макету и дорабатывать их после обратной связи.
- Презентовать выводы аккаунт-менеджерам и клиентам, отвечать на вопросы по методике расчёта.
- Автоматизировать повторяющиеся расчёты на Python, когда это экономит время.

Требования
- SQL (JOIN, подзапросы, агрегаты) и Excel (сводные таблицы, формулы).
- Внимательность и аккуратность в цифрах, умение коротко объяснять результат.
- Приветствуется Python, опыт с Tableau или Looker.

Условия
- Полный день, гибридный формат (офис в Алматы три дня в неделю).
- Наставник, ежеквартальный разбор роста, оплата профессиональных курсов.
- Работа с реальными клиентами с первого месяца.""",
    "bi-intern": """\
Harbor Lane Services — сервисная компания, которая ведёт бэк-офис для банков и страховых: расчёты, отчётность, поддержка клиентов. Финансовая команда готовит ежемесячную управленческую отчётность, и сейчас большая её часть живёт в Excel-файлах, которые знает только их автор.

Ищем стажёра на BI-отчётность. Вы поможете перенести ключевые отчёты в дашборды и описать, как считается каждая цифра.

Задачи
- Собрать в Power BI дашборд по расходам департаментов: план, факт, отклонение и комментарий владельца бюджета.
- Написать SQL-запросы к хранилищу для отчёта по дебиторской задолженности и сравнить результат с текущим Excel-отчётом.
- Составить словарь показателей: название, формула, источник, ответственный.
- Найти и описать расхождения между отчётами разных подразделений.
- Подготовить короткую инструкцию для коллег по обновлению дашборда.

Мы ждём
- Excel и базовый SQL, интерес к Power BI (достаточно учебного дашборда).
- Внимание к деталям, умение задавать уточняющие вопросы.
- Английский и знание моделирования данных — преимущество.

Условия: стажировка 3 месяца, 20 часов в неделю, офис в Алматы, гибкий график под занятия, стипендия, наставник из финансовой аналитики.""",
    "ml-research": """\
The applied research group of Northgate Data Works studies how to forecast demand for retail and distribution customers. We are four people and a rotating group of interns from local universities. We publish internal notes, sometimes a paper, and mostly we answer a practical question: which simple model is good enough for this customer, and when does it fail?

This summer the group works on weekly demand forecasts for around two thousand products of a beverage distributor. The data is messy: promotions, stock-outs, holidays like Nauryz and shifting delivery days.

Your tasks
- Clean the sales history: find stock-out weeks, duplicated invoices and returns booked as negative sales.
- Train baseline models (seasonal naive, exponential smoothing, gradient boosting on lag features) in Python with Pandas and compare them on a held-out period.
- Run experiments with a research mentor and record each one in a notebook with parameters and results.
- Check the statistical quality of forecasts: error by product group, bias, confidence intervals.
- Write a short result note (one to two pages) after each experiment: what was tried, what happened, what you would try next.

Requirements: Python with Pandas, statistics (distributions, hypothesis tests, regression), Git. Time-series experience is a plus but not required.
Format: research internship, 3 to 4 months, 20 hours a week, hybrid; stipend; possible co-authorship of the internal report.""",
    "data-engineer": """\
Northgate Data Works is an analytics consultancy in Almaty with thirty-five people. Most of our clients are retailers and distributors who do not have their own data team, so we run theirs: we collect their files, load them into a warehouse, check them and give analysts clean tables to work on. The business is not glamorous, and that is exactly why it works. Customers pay for tables that are on time, complete and explainable.

The data engineering group is three engineers and a lead. We operate roughly forty daily and weekly pipelines. Partners send us CSV and Excel files by SFTP and e-mail, sometimes in a format that changed overnight without a word of warning. Our job is to notice before the analysts do. Pipelines are written in Python, orchestrated by Airflow, packed in Docker images and load into a PostgreSQL warehouse. We keep infrastructure simple, document every pipeline in the repository and review every change.

For a long time we handled failures by hand, and one of the engineers carried the pager every second week. We are changing that: better checks, clearer alerts, fewer surprises. The person we hire will take part in exactly this work and will become a full member of the group within half a year.

A typical week in the group looks like this: on Monday we look at what failed over the weekend, on Tuesday and Wednesday we build and review changes, on Thursday we meet the analysts to hear what they need, and on Friday we write down what we learned. Nobody works at night unless something is really on fire, and then two people do.

What you will do
- Monitor daily jobs in Airflow, find the reason for a failure and fix it.
- Add data checks (row counts, null shares, duplicate keys) and wire alerts to chat.
- Maintain loaders for partner files and adapt them to format changes.

Requirements: Python, SQL, Docker; Git. Airflow is a plus.
Conditions: full time, hybrid in Almaty, mentor, 3 months probation.""",
    "qa-intern": """\
Brightfield Systems выпускает новые версии веб-портала для клиентов каждые две недели. Перед релизом портал проверяет команда тестирования: два инженера и стажёры. Вы будете работать с ними, и с первой недели ваши найденные дефекты попадут в реальный релиз.

Чем заниматься
- Тестировать новые функции портала по требованиям: например, выгрузку счетов в PDF или смену тарифа клиентом.
- Писать тест-кейсы для регресса и обновлять существующие, когда меняется поведение.
- Заводить дефекты с понятными шагами воспроизведения, скриншотами и ожидаемым результатом.
- Проверять данные в базе запросами SQL: сумма в счёте должна совпадать с суммой позиций.
- Перепроверять исправленные дефекты и вести статус в трекере.
- Помогать автоматизировать самые скучные проверки (если знаете Python или Selenium — покажем, как это делается у нас).

Требования
- Понимание, что такое тест-кейс, дефект, регресс, приёмочное тестирование.
- Базовый SQL: SELECT, WHERE, JOIN.
- Внимательность и терпение; умение писать ясно.

Условия
- Стажировка 3 месяца, 20–25 часов в неделю, офис в Алматы или гибрид после первого месяца.
- Стипендия, наставник, обучение на реальных проектах, возможность остаться в команде.""",
    "design-intern": """\
Quillmark Studio is designing the mobile ticketing app for regional theatres together with a client team, and the design lead needs an intern for the next three months. This is a place where your work is shown to the client every second Friday and ends up in people's phones.

You will
- Design and test screens for the app: event page, seat selection, checkout, ticket wallet. Start from sketches and finish with an interactive prototype in Figma.
- Take part in short usability sessions with five to eight people, note where they get stuck and bring the findings to the team.
- Present two or three options to the team every week and explain why you prefer one.
- Keep your components tidy so developers can reuse them: states, spacing, text styles.
- Prepare icons and small illustrations for empty states and onboarding.

We are looking for
- Figma and prototyping, a portfolio with at least two case studies (university projects count).
- Confident, friendly communication; you can disagree politely.
- HTML and CSS basics are a plus, as is a feeling for illustration.

Format: 3 months, 4 days a week, in the studio in Almaty. A stipend is paid. You get a mentor, access to the client team and a reference at the end.""",
    "product-designer": """\
Quillmark Studio began in a flat in Almaty with two friends, a graphics tablet and a booking site for a mountain guesthouse. Eight years later we are twenty people, we still sit in one room, and we still believe that a good product is made by a designer who has talked to the person who will use it. We work with clients in travel, health, retail and education. Some of them have a product team, others have only a founder and an idea, and we join as their product team for a few months.

Our design practice has a few habits. Every project starts with interviews; we do not accept a brief without speaking to at least five real users. Designers present their work in weekly crits, and the first question is always "what did you learn from users?" before anybody comments on colours. We keep one shared design system for the studio so that a new project starts from tested components instead of a blank file. Developers join design reviews from the first week, and designers join code reviews of visual changes, so hand-off is a conversation rather than a document.

We are now hiring a junior product designer for the project with a private clinic: an app where patients book visits and read results.

The clinic project is a good one to begin with. The client is thoughtful, the users are real people who sometimes feel anxious about their health, and every unclear word on a screen costs a phone call to the reception. We want the product to be calm, clear and kind, and we need a person who cares about that as much as about the pixels.

Your tasks
- Run short interviews with patients and administrators and summarise them.
- Turn findings into user flows and prototypes in Figma.
- Extend the design system with the components the project needs.
- Hand designs over to developers and check the implementation.

Requirements: Figma, prototyping, user research, design systems. English is a plus.
Conditions: full time, office in Almaty, mentor, probation 3 months.""",
    "devops-intern": """\
The infrastructure group of Brightfield Systems has three engineers who look after build pipelines, test servers and the shared tooling of about ninety developers. Nothing in this work is flashy; most of it is making sure that when a developer pushes a commit, a build starts in a minute, tests pass or fail honestly, and a test environment is there when the tester needs it.

As an intern you will:
- keep the Linux build servers healthy: disk space, outdated images, hung jobs, expired certificates;
- automate routine tasks with Bash and small Python scripts, such as cleaning old Docker images or creating a user with the right access;
- add steps to our CI pipelines, for instance a linter or a container scan;
- write runbooks for the situations the group has solved already: "the build queue is stuck", "the test database is full";
- answer questions from developers in the infrastructure chat together with the engineer on duty.

Required: Linux command line, Docker, Git, Bash. Python and CI/CD (Jenkins, GitLab CI) are welcome.

The internship lasts three months, 25 hours a week. Work in the Almaty office. The mentor is a senior engineer of the group. Stipend and an option to join the team.""",
    "cloud-junior": """\
Brightfield Systems has been running its products on its own servers for a decade. Two years ago we began to move customer-facing parts to AWS, and today most new customers land in the cloud. It is not a story about big words: the move came from customers who want a vendor that can survive a data-centre failure, and from our own wish to stop replacing disks at night. We moved the routing service first, then notifications, then the customer portal. Each step taught us something, usually after an outage, and each outage ended with a written post-mortem that anyone in the company can read.

Today the cloud team is four people: two senior engineers, one mid-level engineer and a team lead. We run staging and production for a SaaS product with around three hundred business customers. The infrastructure is described in Terraform, services run in containers on managed Kubernetes in some places and plain instances in others, and we are deliberately slowly unifying that. We keep a calm on-call rota, a monthly cost review and a quarterly game day when we break something on purpose and watch how we react.

We need a junior engineer to share the load. You will work in a pair with a senior colleague from day one, and by the end of the probation you will take on-call shifts together with a senior.

We are proud of the culture around this work: no heroics, no blame, and a shared habit of writing things down. A new engineer gets access step by step, never a full set of keys on the first day, and every change goes through review, including ours.

Your tasks
- Operate staging and production on AWS: deployments, backups, scaling, access.
- Keep Terraform code tidy and review changes.
- Improve alerts and dashboards; write runbooks.
- Automate routine work in Python and Bash.

Requirements: Linux, Docker, AWS basics. Terraform, Kubernetes are a plus.
Conditions: full time, hybrid in Almaty, mentor, certification budget.""",
    "security-intern": """\
Brightfield Systems keeps customer data of retailers and delivery services, and the small security team of two analysts and a lead has more logs than hours in the day. We are looking for an intern who likes reading logs more than reading about reading logs.

Day to day
- Review authentication and firewall logs and mark suspicious patterns such as repeated failed logins from one network.
- Help triage alerts from the monitoring system: decide whether it is noise, a misconfiguration or something to escalate, and write the reason down.
- Write simple Python scripts that check server configurations against a baseline (open ports, SSH settings, outdated packages) and produce a report for administrators.
- Look up the history of a suspicious address or file in internal records and public threat databases.
- Take part in the monthly access review: compare accounts in the directory with the list of employees.

You should have
- Linux and networking basics (TCP/IP, DNS, ports, firewalls).
- Python for scripting; SQL for queries on log tables is a plus.
- Care, patience and the habit of writing down what you did.

Conditions: 3-month internship, 20 hours a week, Almaty office, a stipend, mentorship by a security analyst and a path to a junior position.""",
    "product-intern": """\
Мы — команда продукта Quillmark Studio, работаем над мобильным приложением для билетов в театры и приложением клиники. Продакт-менеджеров у нас двое, и им нужна помощь с повседневной работой: пользователи пишут много, идей ещё больше, а бэклог растёт быстрее, чем мы успеваем его разбирать.

Что делать
- Собирать обратную связь пользователей из отзывов в магазинах приложений, обращений в поддержку и опросов, группировать по темам и считать, как часто тема повторяется.
- Проводить короткие интервью с пользователями (по 20 минут) и записывать выводы для команды.
- Оценивать небольшие функции вместе с разработчиками и дизайнером: размер, риски, что именно мы получим.
- Следить за порядком в бэклоге: убирать дубли, уточнять формулировки, расставлять приоритеты по договорённым критериям.
- Считать в Excel простые метрики: доля пользователей, дошедших до оплаты, количество обращений на тысячу заказов.
- Готовить к планированию короткую сводку на одну страницу.

Требования
- Коммуникабельность, структурное мышление, письменная речь.
- Excel; SQL и английский — плюс.
- Любой опыт общения с пользователями: учебный проект, стартап, волонтёрство.

Условия: стажировка 3 месяца, 20 часов в неделю, офис в Алматы или удалённо по договорённости, стипендия, наставник — старший продакт-менеджер.""",
    "business-analyst": """\
Harbor Lane Services handles back-office work for banks and insurers: claims, settlements, reporting, customer requests. Processes grew over the years, and now many of them live in people's heads and in spreadsheets. The operations department of eighty people has asked for help in describing and improving them, and the business analysis group needs an intern.

What the work looks like
- Interview operations specialists and team leads about how they process a claim or a refund today, and record every step.
- Describe processes in diagrams (Visio or similar) and short text so that a new colleague can follow them.
- Collect requirements for changes in the internal claims system and write them as clear user stories with acceptance criteria.
- Check weekly reports against the source data in SQL: if the report shows 412 closed claims, the database must agree.
- Prepare meeting notes and track open questions until somebody answers them.
- Suggest two or three small improvements that save time, with an estimate of how much.

We expect
- Excel, SQL basics, good communication skills.
- Documentation habit: you write down what was agreed. Knowing Visio or draw.io helps.

Conditions: 3-month internship, 25 hours a week, in our Almaty office near the Medeu district, stipend, a mentor from the business analysis group. Strong interns are offered a junior position.""",
    "it-support": """\
Harbor Lane Services — сервисная компания с офисом в Алматы на 300 рабочих мест. Мы ищем помощника в службу IT-поддержки на неполный день: для студента это возможность совмещать учёбу и работу рядом с домом или университетом.

Чем заниматься
- Принимать обращения сотрудников из системы заявок и по телефону: не включается ноутбук, нет доступа к папке, не печатает принтер.
- Настраивать новые рабочие места: устанавливать Windows и программы по списку, подключать к сети и учётной записи.
- Создавать, блокировать и сбрасывать пароли в корпоративном каталоге по заявке и после проверки личности сотрудника.
- Обслуживать принтеры и МФУ: менять картриджи, устранять замятия, вызывать сервис при серьёзных поломках.
- Вести список оборудования в таблице и обновлять его при выдаче и возврате техники.
- Проверять работу локальной сети и Wi-Fi в переговорных перед важными встречами.
- Анализировать повторяющиеся заявки в системе Service Desk и предлагать сценарии, которые можно автоматизировать или описать в инструкции для сотрудников.

Требования
- Уверенный пользователь Windows, базовые знания сетей (IP, DHCP, Wi-Fi).
- Вежливость и терпение в общении с коллегами, которые не любят технику.
- Linux будет плюсом.

Условия: график 4 часа в день или три полных дня в неделю на выбор, оплата почасовая, офис в Алматы, обучение внутри команды.""",
    "tech-writer": """\
Our internal tools at Harbor Lane Services are used by hundreds of colleagues, but the documentation lives in half a dozen places and some of it describes a version that no longer exists. We want a technical writer intern to bring the guides and API notes of the tools back under one roof, a Git repository with Markdown files.

What you will do
- Update the user guide of the claims-handling tool: walk through each screen yourself, fix outdated screenshots and steps, and ask developers when something is unclear.
- Write API notes for the settlement service: what each endpoint does, an example request and response, typical errors.
- Create a short "first day" guide for new colleagues: accounts, access requests, where to find help.
- Review changes of other authors in pull requests for clarity, terminology and typos.
- Keep a glossary of terms (claim, settlement, case) so the same word means the same thing everywhere.
- Test every instruction before you publish it.

Requirements
- Very good written English; Russian helps for meetings with the operations team.
- Git basics: branches, commits, pull requests; you do not need to be a developer.
- Markdown is a plus.

Conditions: part time, 20 hours a week, 3 to 6 months, remote or in the Almaty office, hourly pay, feedback on each text from a senior writer.""",
    "nlp-research": """\
Northgate Data Works is running a small study of customer feedback texts for a telecom client: tens of thousands of comments from the app, call-centre notes and e-mails in Russian, Kazakh and English. The client wants to know which topics are growing and whether our automatic topic labels can be trusted. We need a research assistant who can help the group answer the second question honestly.

You will
- Collect samples of texts from the exported feedback files, mixing sources and months.
- Label a few hundred comments by topic and sentiment following a written guide, and note the cases where the guide is unclear.
- Compute simple statistics in Python: label frequencies, agreement between you and a second annotator, differences between channels.
- Try basic text-mining steps: tokenisation, frequent words and phrases per topic, short word lists for each category.
- Write a half-page summary of what you found and where the labels disagree.

Requirements: Python, good English, a statistics course (agreement measures, confidence intervals). Pandas is a plus; Kazakh language skills are welcome.
Format: research assistant position, 3 months, 15 hours a week, flexible schedule, remote with weekly meetings in the Almaty office.""",
}

EMPLOYER_TEXT = {
    "qs": "Quickstart Works is a small product company in Almaty with about twenty-five people: engineers, two designers, a support lead and a very patient office assistant. We build internal tools for logistics and billing that other teams of the group use every day, and we try to keep them simple enough that a new colleague can learn them in an afternoon. We hire interns every spring and every autumn, and most of them stay with us as juniors. This account exists only for the matching quickstart and everything in it is invented.",
    0: "Brightfield Systems is a software company in Almaty with about 120 employees. For fifteen years we have built logistics software: route planning, parcel tracking, driver apps and dashboards for dispatchers at retail chains, pharmacy networks and delivery services in Kazakhstan and Uzbekistan. Products are written mostly in Python and Java, run in containers and move step by step to the cloud. We run a paid internship programme every summer, give every newcomer a mentor and value tests, code review and calm releases over heroics. The company is invented for testing purposes.",
    1: "Northgate Data Works is an analytics consultancy with thirty-five people in Almaty. We run data teams for retailers, distributors and telecom operators that do not have their own: we collect their files, load them into a warehouse, check the quality and build the reports and models their managers use. Our analysts work with SQL, Python and Tableau, our engineers with Airflow and PostgreSQL, and our research group tests forecasting and text-analysis methods on real customer data. New colleagues start in pairs with an experienced mentor. The company is invented for testing purposes.",
    2: "Quillmark Studio is a product and design studio of about twenty people in Almaty. We design and build web and mobile products for clients in travel, health, retail and culture: a booking platform for guesthouses, a ticketing app for regional theatres, a patient app for a private clinic. Every project starts with talking to real users, designers and developers sit in one room, and a shared design system saves us from drawing the same button twice. We take interns and juniors who like to learn in public. The studio is invented for testing purposes.",
    3: "Harbor Lane Services is a services company with about 600 employees and an office with 300 workplaces in Almaty. We run back-office operations for banks and insurers: settlements, claims handling, reporting and customer requests. Processes are numerous and strict, so the company values people who describe things clearly, check numbers twice and are patient with colleagues. We offer student part-time work and internships in finance, business analysis, IT support and documentation, with a mentor for each intern. The company is invented for testing purposes.",
}

ABOUT = {
    "quickstart-student-1": ("I enjoy turning repetitive administrative work into small, dependable services. Last spring I spent a "
        "semester as a volunteer developer for the campus library, where lending records were kept in a shared "
        "spreadsheet that broke every exam week. I replaced it with a small web service, wrote tests for the "
        "endpoints and learned to check the numbers behind a weekly report before anybody read it. The librarians"
        " now see overdue loans on Monday morning instead of discovering them in June. I want a first internship "
        "where a mentor reads my pull requests. Reach me at +7 700 000 0000 (invented number)."),
    "quickstart-student-2": ("I am curious about how people find their way around unfamiliar places. Outside class I have been "
        "collecting accessibility notes for campus events and experimenting with maps. Last autumn I helped a "
        "student club of eleven people organise a film festival, and my part was to walk the venue with a "
        "wheelchair user and write down every step, door and slope. Programming for me is a way to make such "
        "notes useful to others. I have not worked on a team codebase yet and would like to start. Reach me at +7"
        " 700 000 0000 (invented number)."),
    "liveset-student-01": ("I am a third-year Information Systems student and I like small web services that quietly save people an "
        "hour a day. Last summer I spent two months at Sandpiper Labs, a start-up making tools for courier "
        "companies, where I added three endpoints to a Python service that stores delivery time windows and wrote"
        " the tests for them. A mentor reviewed every pull request and taught me to read query plans, so I cut "
        "one slow report from 12 seconds to under 2. At the faculty I help the lab technicians to move our course"
        " servers into Docker containers. I am looking for a summer internship in backend development where I can"
        " write production code and be corrected early."),
    "liveset-student-02": ("I graduated in Software Engineering this summer. My thesis was a parcel-order tracking service in Java "
        "with Spring Boot and PostgreSQL, and I defended it with a live demo where the committee created orders "
        "from their phones. Before that I did a four-month internship at Lakehouse Couriers, a small delivery "
        "company, where I fixed bugs in an order status service and learned to write a failing test first. I "
        "enjoy reading other people's code and I am not afraid of logs at night. I am looking for a first full-"
        "time job in backend development in Almaty, preferably in a team with code review."),
    "liveset-student-03": ("I graduated in Computer Science this year and I build interfaces for people who are not in a hurry to "
        "read manuals. For two years I made websites for small businesses on weekends; the one I am proudest of "
        "is a booking page for a family guesthouse near Lake Issyk, where guests choose dates, see the total "
        "price and pay a deposit. Bookings through the site grew from a few a month to almost thirty in the first"
        " season. At university I also led the accessibility review of our faculty site and fixed contrast and "
        "focus problems. I would like to join a product team where I can own small features and keep learning "
        "TypeScript."),
    "liveset-student-04": ("I am in my second year and I write Android apps in Kotlin in my spare time. I started with a habit "
        "tracker for myself because I could not find one without ads. My friends tried it and told me what "
        "annoyed them, so I redesigned the main screen twice. In the university robotics club I wrote the small "
        "phone app that shows the robot's battery level. I am looking for an internship where I can learn how a "
        "real Android app is released and supported."),
    "liveset-student-05": ("In my fourth year I run the sales reports of a campus shop as a part-time job, and I like it when a "
        "messy export turns into a page that a manager reads in two minutes. Every Monday I take the till "
        "exports, load them into SQL tables, check totals against the cashier's sheet and update a Power BI "
        "dashboard with sales by category, returns and best-selling days. Thanks to it the owner moved a delivery"
        " day and stopped running out of sandwiches on Wednesdays. I would like to move into a company where I "
        "answer questions of account managers and clients, and to grow from reports to forecasts."),
    "liveset-student-06": ("I am a first-year master's student in Applied Mathematics and my main interest is forecasting. In my "
        "bachelor thesis I compared simple models, seasonal naive, exponential smoothing and a gradient boosting "
        "model, on a public retail dataset with promotions and missing weeks. I learned that a model that wins on"
        " average can lose badly on the products that matter, so I now always look at error by group. I also "
        "assisted a lecturer in a statistics course, preparing exercises on hypothesis tests. I am looking for a "
        "research internship where I can run experiments with a mentor and write down the results carefully."),
    "liveset-student-07": ("I am a final-year Information Systems student interested in pipelines that run every night without "
        "anyone watching. For a course I built an Airflow pipeline that loads public transport data into "
        "PostgreSQL, checks it for gaps and sends a message when a source file arrives late. During the spring I "
        "spent a month at Kestrel Retail, helping an analyst to track why a daily sales file sometimes loaded "
        "twice; the cause was a retry that I found and described. I want to work on data engineering for real and"
        " learn how a team supports dozens of jobs."),
    "liveset-student-08": ("I am a third-year Digital Design student, and testing a prototype with real people is my favourite part "
        "of the work. Last term I redesigned the map of our campus app: I drew the screens in Figma, asked eight "
        "students to find a lecture room with it and watched where they hesitated. After two rounds the share of "
        "people who found the room without help rose from three out of eight to seven out of eight. I also design"
        " posters for the student theatre. I am looking for a design internship with a mentor and a team of "
        "developers to learn how to hand over work properly."),
    "liveset-student-09": ("I am a third-year Computer Science student and I like finding the case that the developer did not think "
        "about. During a summer internship at Marlow Software I checked the checkout flow of an online shop by "
        "hand, wrote test cases in a spreadsheet and reported around forty defects, five of them with wrong order"
        " totals. Then I wrote a small Selenium suite in Python that repeats the most important checks, and the "
        "team still runs it before releases. I am applying for a QA internship where I can keep testing and learn"
        " more about automation."),
    "liveset-student-10": ("I am a fourth-year Management student. In the campus startup Quickbite, a lunch delivery service for "
        "dormitories, I ran twelve user interviews and kept the product backlog, and I wrote the specification "
        "for every new feature. I learned that students asked for faster delivery, but what they really wanted "
        "was to know the exact arrival time. We built a notification and complaints dropped by a third. I count "
        "the numbers in Excel and sometimes write SQL queries to check them. I am looking for an internship in "
        "product management where I can work with users and developers every day."),
    "cold-student-01": ("I am a third-year student interested in backend work. I work part time at the Marlow Print Shop, where I"
        " keep the price list and the order sheet. Last term I took a hackathon weekend with two friends and we "
        "made a notes service in Python, which taught me how to split work in a team. I want to find out what a "
        "real software team does all day."),
    "cold-student-02": ("I graduated in Software Engineering in June. My diploma was a hotel booking service in Spring Boot with "
        "a SQL database, and I did a three-month internship at Ashgrove Hotels, where I fixed small defects in "
        "the room availability API. I like backend work because the result is a system that other people rely on."
        " I am looking for a junior Java role."),
    "cold-student-03": ("I am a third-year student and I enjoy cooking more than anything else. I started a recipe sharing app "
        "for my friends so that nobody would lose the notes in our group chat. I learn frontend by building it, "
        "and my friends test it over dinner. I help to run the university cooking club."),
    "cold-student-04": ("I am in my second year and play in the university chess team, which takes most of my free time. When I "
        "am not at the board I write small Android apps to try the language. I have no work experience yet and "
        "want to learn from people who do this every day."),
    "cold-student-05": ("I am a fourth-year Business Informatics student who likes reports and charts. As a part-time job I "
        "prepare monthly attendance statistics for a language school, which I clean in Excel and publish as a "
        "short dashboard. I used SQL for the first time for a course on databases and I liked how quickly it "
        "answered questions. I am looking for an internship or a junior analyst role."),
    "cold-student-06": ("I am a master's student in statistics. For a course on predictive models I built a churn model on a "
        "public dataset and compared it with a simple baseline. I find it more interesting to understand why a "
        "model fails than to make it slightly more accurate. I want a research placement where I can test ideas "
        "on real data."),
    "cold-student-07": ("I am a final-year Information Systems student who likes automation. In my part-time work as an assistant"
        " of a university system administrator I check server logs, clean old files and restart services when a "
        "disk fills up. To make it easier I wrote a Dockerised job that loads the logs into PostgreSQL, and now "
        "we search them with SQL. I am looking for an internship where I can combine administration and "
        "programming."),
    "cold-student-08": ("I am a third-year Digital Design student and I draw almost every day, mostly characters and posters. At "
        "the university I took a course on interface design where I redesigned a library lending app. I am still "
        "learning how to explain my choices to people who are not designers. I would like an internship in a "
        "studio with a friendly lead."),
    "cold-student-09": ("I am a third-year student who enjoys testing. In a university course I tested a demo login page: I wrote"
        " the test cases, found a case where a locked account could still sign in, and wrote a Selenium script "
        "that repeats the check. I like to be precise and to write bug reports that a developer can reproduce in "
        "a minute. I am looking for a QA internship."),
    "cold-student-10": ("I am a fourth-year management student interested in product work. For a course on research methods I "
        "surveyed sixty students about their commute and wrote a report with three recommendations for the "
        "transport office. I also manage the budget of the student sailing club. I am still deciding between "
        "product and marketing and want to try the former."),
}

PROJECTS = {
    "quickstart-student-1": (
        ("Library API",
         ("I built a FastAPI service backed by PostgreSQL to record loans and returns. I added endpoint tests and "
         "SQL queries for a weekly lending summary, which helped volunteers spot overdue items.")),
        ("Shift Swap Bot",
         ("A chat bot in Python that lets volunteers swap library shifts. It keeps the schedule in SQLite and sends"
         " a reminder the evening before each shift.")),
    ),
    "quickstart-student-2": (
        ("Campus Access Map",
         ("I assembled a map of step-free entrances from notes gathered by student volunteers. A small Python "
         "script checked the location data before I shared a printable guide with the event team.")),
    ),
    "liveset-student-01": (
        ("Library API",
         ("A REST service in FastAPI with PostgreSQL for lending books in a student library, with tests for every "
         "endpoint and a weekly overdue report in SQL.")),
        ("Lab Containers",
         ("Docker Compose files and a short guide that let first-year students start the course database and web "
         "server with one command.")),
    ),
    "liveset-student-02": (
        ("Order Tracker",
         ("A Spring Boot service that tracks parcel orders with a PostgreSQL database: create, change status, "
         "history of events, REST API with validation.")),
        ("Courier Bot",
         ("A Telegram bot in Java that notifies customers about changes of parcel status and lets them reschedule a"
         " delivery by choosing a new time window.")),
    ),
    "liveset-student-03": (
        ("Trip Planner",
         ("A React and TypeScript app for planning group trips with a shared checklist, a date picker and a cost "
         "split between travellers.")),
        ("Guesthouse Booking Page",
         ("A booking page for a guesthouse: availability calendar, price breakdown by number of guests and nights, "
         "deposit form and e-mail confirmation.")),
    ),
    "liveset-student-04": (
        ("Habit Tracker",
         ("An Android app in Kotlin that tracks daily habits and stores them locally; streaks, reminders and a "
         "weekly chart.")),
    ),
    "liveset-student-05": (
        ("Sales Dashboard",
         ("A Power BI dashboard on monthly sales of a campus shop, built from SQL exports: category mix, returns, "
         "peak days and a plan against fact view.")),
        ("Survey Cleaner",
         ("An Excel and Python routine that removes duplicate answers from student surveys and checks that totals "
         "match the source.")),
    ),
    "liveset-student-06": (
        ("Demand Forecast",
         ("A Python notebook comparing simple forecasting baselines on public retail data, with error by product "
         "group and a note on when each one fails.")),
    ),
    "liveset-student-07": (
        ("Open Data Pipeline",
         ("An Airflow pipeline in Docker that loads public transport data into PostgreSQL, with checks for gaps and"
         " duplicates and an alert when a file is late.")),
        ("Duplicate Finder",
         ("A Python script that finds repeated rows in daily CSV files before they are loaded into the warehouse "
         "and writes a short report.")),
    ),
    "liveset-student-08": (
        ("Campus Map Redesign",
         ("A Figma prototype of a campus map app, tested with eight students in two rounds; the report lists the "
         "problems found and what was changed.")),
        ("Theatre Posters",
         "A set of posters and a small illustration kit for the student theatre's spring season."),
    ),
    "liveset-student-09": (
        ("Shop Test Suite",
         ("A Selenium test suite in Python for a demo online shop: login, search, cart and checkout, with a report "
         "of failed steps.")),
        ("Defect Notebook",
         ("A collection of 60 test cases and defect reports from the Marlow Software internship, rewritten as a "
         "guide for new testers.")),
    ),
    "liveset-student-10": (
        ("Startup Interviews",
         ("Twelve user interviews and a prioritised feature list for a campus delivery startup, with a one-page "
         "summary for the founders.")),
    ),
    "cold-student-01": (
        ("Notes API",
         "A small notes service in Python with SQLite: create, search and tag notes, with a command-line client."),
    ),
    "cold-student-02": (
        ("Booking Service",
         ("A Spring Boot booking service with a SQL database: rooms, availability by date, reservations and "
         "cancellation rules.")),
    ),
    "cold-student-03": (
        ("Recipe Board",
         "A React app for sharing and rating recipes, with tags, a shopping list and photo upload."),
    ),
    "cold-student-04": (
        ("Budget Buddy",
         "An Android app in Kotlin that tracks small expenses and shows a monthly summary by category."),
    ),
    "cold-student-05": (
        ("Survey Report",
         ("A dashboard of a campus survey built in Power BI, with answers by faculty and year and a summary of "
         "free-text comments.")),
    ),
    "cold-student-06": (
        ("Churn Model",
         ("A logistic regression baseline for a public churn dataset, with a calibration plot and an error table by"
         " customer segment.")),
    ),
    "cold-student-07": (
        ("Log Loader",
         ("A Dockerised job that loads server logs into PostgreSQL every hour and lists the most frequent error "
         "lines in a daily report.")),
    ),
    "cold-student-08": (
        ("Library App Redesign",
         "A Figma redesign of a library lending app: new home screen, book page and a simpler return flow."),
    ),
    "cold-student-09": (
        ("Login Tests",
         ("A set of test cases and a Selenium script for a demo login page, with a defect report for a locked-"
         "account bug.")),
    ),
    "cold-student-10": (
        ("Campus Survey",
         "A survey of 60 students about their commute and a short findings report with three recommendations."),
    ),
}

# ---------------------------------------------------------------- quickstart (quickstart.md)

QS_EMPLOYER = Employer("quickstart-employer@" + EMAIL_DOMAIN, "Quickstart Works", Industry.it, CompanySize.s11_50,
                       EMPLOYER_TEXT["qs"])
QS_OPPS = (
    # E is legacy data: no skills at all, which the employer UI no longer allows.
    Opp("A", "Backend intern", T.internship, F.backend,
        ("Python", "SQL"), ("Docker",),
        DESC["A"]),
    Opp("B", "Data analyst", T.full_time, F.data_analytics,
        ("SQL", "Excel"), ("Python",),
        DESC["B"]),
    Opp("C", "Designer", T.internship, F.design,
        ("Figma",), (),
        DESC["C"]),
    Opp("D", "Backend junior", T.full_time, F.backend,
        ("Python", "SQL"), (),
        DESC["D"]),
    Opp("E", "Office assistant", T.part_time, F.other,
        (), (),
        DESC["E"]),
)
QS_STUDENTS = (
    Student("quickstart-student-1", "Dana Quickstart", "Northern Plains University", "Information Systems", 3,
            (F.backend,), (T.internship,),
            ("Python", "SQL", "Git"),
            ABOUT["quickstart-student-1"],
            PROJECTS["quickstart-student-1"]),
    Student("quickstart-student-2", "Arman Quickstart", "Northern Plains University", "Information Systems", 3,
            (F.backend,), (T.internship,),
            ("Python", "SQL", "Git"),
            ABOUT["quickstart-student-2"],
            PROJECTS["quickstart-student-2"]),
)
QS_PERCENTS = {"A": 80, "B": 55, "C": 0, "D": 100, "E": None}  # quickstart.md, scenario 1

# ---------------------------------------------------------------- live set: 4 employers, 20 opportunities

EMPLOYERS = (
    Employer("liveset-brightfield@" + EMAIL_DOMAIN, "Brightfield Systems", Industry.it, CompanySize.s51_200,
             EMPLOYER_TEXT[0]),
    Employer("liveset-northgate@" + EMAIL_DOMAIN, "Northgate Data Works", Industry.consulting, CompanySize.s11_50,
             EMPLOYER_TEXT[1]),
    Employer("liveset-quillmark@" + EMAIL_DOMAIN, "Quillmark Studio", Industry.media, CompanySize.s11_50,
             EMPLOYER_TEXT[2]),
    Employer("liveset-harborlane@" + EMAIL_DOMAIN, "Harbor Lane Services", Industry.finance, CompanySize.s201_1000,
             EMPLOYER_TEXT[3]),
)

OPPS = (
    Opp("backend-python", "Backend Developer Intern (Python)", T.internship, F.backend,
        ("Python", "SQL", "Git"), ("Docker",),
        DESC["backend-python"], 0),
    Opp("backend-java", "Junior Java Backend Developer", T.full_time, F.backend,
        ("Java", "SQL", "Git"), ("Spring Boot", "Docker"),
        DESC["backend-java"], 0),
    Opp("frontend-intern", "Frontend Developer Intern", T.internship, F.frontend,
        ("JavaScript", "HTML", "CSS", "Git"), ("React",),
        DESC["frontend-intern"], 2),
    Opp("react-junior", "Junior React Developer", T.full_time, F.frontend,
        ("JavaScript", "React", "TypeScript"), ("Git", "CSS", "Jest"),
        DESC["react-junior"], 2),
    Opp("android-intern", "Android Developer Intern", T.internship, F.mobile,
        ("Kotlin", "Git"), ("Android SDK", "English"),
        DESC["android-intern"], 2),
    Opp("data-analyst", "Junior Data Analyst", T.full_time, F.data_analytics,
        ("SQL", "Excel"), ("Python", "Tableau", "Looker"),
        DESC["data-analyst"], 1),
    Opp("bi-intern", "BI Reporting Intern", T.internship, F.data_analytics,
        ("Excel", "SQL", "Power BI"), ("English", "Communication", "Data Modeling"),
        DESC["bi-intern"], 1),
    Opp("ml-research", "Machine Learning Research Intern", T.research, F.data_science,
        ("Python", "Statistics", "Pandas"), ("Git",),
        DESC["ml-research"], 1),
    Opp("data-engineer", "Junior Data Engineer", T.full_time, F.data_engineering,
        ("Python", "SQL", "Docker"), ("Airflow", "Git"),
        DESC["data-engineer"], 1),
    Opp("qa-intern", "QA Engineer Intern", T.internship, F.qa,
        ("Manual Testing", "Test Cases", "SQL"), ("Python", "Selenium"),
        DESC["qa-intern"], 0),
    Opp("design-intern", "UI/UX Design Intern", T.internship, F.design,
        ("Figma", "Prototyping", "Communication"), ("HTML", "CSS", "Illustration"),
        DESC["design-intern"], 2),
    Opp("product-designer", "Junior Product Designer", T.full_time, F.design,
        ("Figma", "User Research", "Prototyping", "Design Systems"), ("English",),
        DESC["product-designer"], 2),
    Opp("devops-intern", "DevOps Intern", T.internship, F.devops,
        ("Linux", "Docker", "Git", "Bash"), ("Python", "CI/CD"),
        DESC["devops-intern"], 0),
    Opp("cloud-junior", "Junior Cloud Engineer", T.full_time, F.devops,
        ("Linux", "Docker", "AWS"), ("Terraform", "Kubernetes", "Python"),
        DESC["cloud-junior"], 0),
    Opp("security-intern", "Security Analyst Intern", T.internship, F.security,
        ("Linux", "Networking", "Python"), ("SQL",),
        DESC["security-intern"], 0),
    Opp("product-intern", "Product Management Intern", T.internship, F.product,
        ("Communication", "Excel", "User Research"), ("SQL", "English"),
        DESC["product-intern"], 2),
    Opp("business-analyst", "Business Analyst Intern", T.internship, F.other,
        ("Excel", "SQL", "Communication"), ("Documentation", "Visio"),
        DESC["business-analyst"], 3),
    Opp("it-support", "IT Support Assistant", T.part_time, F.other,
        ("Communication", "Windows", "Networking"), ("Linux",),
        DESC["it-support"], 3),
    Opp("tech-writer", "Technical Writer Intern", T.part_time, F.other,
        ("English", "Documentation", "Git"), ("Markdown",),
        DESC["tech-writer"], 3),
    Opp("nlp-research", "Research Assistant, Text Analytics", T.research, F.data_science,
        ("Python", "English", "Statistics", "Text Mining"), ("Pandas",),
        DESC["nlp-research"], 1),
)

LIVE_STUDENTS = (
    Student("liveset-student-01", "Aigerim Sample", "Northern Plains University", "Information Systems", 3,
            (F.backend, F.devops), (T.internship,),
            ("Python", "SQL", "Git", "Docker", "FastAPI", "Linux", "English", "Communication"),
            ABOUT["liveset-student-01"],
            PROJECTS["liveset-student-01"],
            best="backend-python",
            why="Python backend with FastAPI and Docker, third-year student seeking an internship."),
    Student("liveset-student-02", "Bekzat Sample", "Lakeshore Technical Institute", "Software Engineering", None,
            (F.backend,), (T.full_time,),
            ("Java", "Spring Boot", "SQL", "Git", "Docker", "Linux", "English", "Communication"),
            ABOUT["liveset-student-02"],
            PROJECTS["liveset-student-02"],
            best="backend-java",
            why="Graduated, wants full-time, Java and Spring Boot are the core of the role."),
    Student("liveset-student-03", "Camila Sample", "Eastern Ridge University", "Computer Science", None,
            (F.frontend, F.design), (T.full_time,),
            ("JavaScript", "TypeScript", "React", "HTML", "CSS", "Git", "Figma", "English", "Communication", "SQL", "Excel", "Documentation"),
            ABOUT["liveset-student-03"],
            PROJECTS["liveset-student-03"],
            best="react-junior",
            why="Graduate who wants a full-time job and has React and TypeScript projects: the junior React role fits, not the frontend internship."),
    Student("liveset-student-04", "Dias Sample", "Northern Plains University", "Computer Science", 2,
            (F.mobile, F.backend), (T.internship,),
            ("Kotlin", "Android SDK", "Java", "Git", "SQL", "English", "Communication", "Figma"),
            ABOUT["liveset-student-04"],
            PROJECTS["liveset-student-04"],
            best="android-intern",
            why="Kotlin and Android projects, second year, internship wanted."),
    Student("liveset-student-05", "Elmira Sample", "Lakeshore Technical Institute", "Business Informatics", 4,
            (F.data_analytics,), (T.full_time, T.internship),
            ("SQL", "Excel", "Python", "Tableau", "Power BI", "Statistics", "Data Modeling", "English", "Communication"),
            ABOUT["liveset-student-05"],
            PROJECTS["liveset-student-05"],
            best="data-analyst",
            why="Dashboard and SQL work, near graduation and open to full-time: the junior analyst role matches her seniority better than a reporting internship."),
    Student("liveset-student-06", "Farhat Sample", "Eastern Ridge University", "Applied Mathematics", 1,
            (F.data_science, F.data_analytics), (T.research, T.internship),
            ("Python", "Pandas", "Statistics", "SQL", "Git", "English", "Excel", "Communication"),
            ABOUT["liveset-student-06"],
            PROJECTS["liveset-student-06"],
            degree=Degree.master, best="ml-research",
            why="Master's student with forecasting work, research track."),
    Student("liveset-student-07", "Gulnara Sample", "Northern Plains University", "Information Systems", 4,
            (F.data_engineering, F.devops), (T.full_time, T.internship),
            ("Python", "SQL", "Docker", "Airflow", "Linux", "Git", "AWS", "English"),
            ABOUT["liveset-student-07"],
            PROJECTS["liveset-student-07"],
            best="data-engineer",
            why="Airflow, Docker and SQL pipeline project matches the data engineer role almost exactly."),
    Student("liveset-student-08", "Hamza Sample", "Lakeshore Technical Institute", "Digital Design", 3,
            (F.design, F.product), (T.internship,),
            ("Figma", "Prototyping", "User Research", "HTML", "CSS", "Communication", "English", "Excel", "SQL", "Documentation", "Git"),
            ABOUT["liveset-student-08"],
            PROJECTS["liveset-student-08"],
            best="design-intern",
            why="Third-year design student seeking an internship; prototype testing is the day-to-day of the design role, a product internship is a side step."),
    Student("liveset-student-09", "Inara Sample", "Eastern Ridge University", "Computer Science", 3,
            (F.qa, F.backend), (T.internship,),
            ("Manual Testing", "Test Cases", "SQL", "Python", "Selenium", "Git", "English", "Communication"),
            ABOUT["liveset-student-09"],
            PROJECTS["liveset-student-09"],
            best="qa-intern",
            why="Manual testing and Selenium experience, internship wanted."),
    Student("liveset-student-10", "Jarkyn Sample", "Northern Plains University", "Management", 4,
            (F.product, F.other), (T.internship,),
            ("Communication", "Excel", "SQL", "User Research", "English", "Documentation", "Power BI", "Git"),
            ABOUT["liveset-student-10"],
            PROJECTS["liveset-student-10"],
            best="product-intern",
            why="User interviews and prioritisation are the core of the product intern role."),
)

# 015 T022: invented work-experience students (ids 11-16 in matching_round; slug suffix = id), used by
# `matching_round --experience`. They are not written to the database and not part of the live-set reference.
# In 11-13 the experience description is the only description of that work; 16 is the holdout.
EXPERIENCE_STUDENTS = (
    Student("experience-student-11", "Xenia Sample", "Northern Plains University", "Information Systems", 3,
            (F.qa,), (T.internship,), ("Manual Testing", "Jira", "SQL", "Git", "English"),
            "", (), best="qa-intern", why="Manual regression testing in a QA internship.",
            experiences=(("QA intern", "Orbitly Labs", experience_period(date(2026, 6, 1), date(2026, 8, 1)),
                          "Ran manual regression test cases for the checkout flow and filed reproducible bug reports in Jira."),)),
    Student("experience-student-12", "Yerlan Sample", "Eastern Ridge University", "Computer Science", 3,
            (F.backend, F.frontend), (T.internship,), ("Python", "FastAPI", "PostgreSQL", "SQL", "Git", "React"),
            "", (("Booking page", "I built a React page where visitors pick a time slot and see a confirmation."),),
            best="backend-python", why="Freelance Python API work.",
            experiences=(("Backend developer", "a local bakery", experience_period(date(2026, 3, 1), date(2026, 5, 1)),
                          "Built a FastAPI order endpoint and a PostgreSQL table for pickup orders."),)),
    Student("experience-student-13", "Zarina Sample", "Lakeshore Technical Institute", "Translation Studies", 3,
            (F.other,), (T.part_time, T.internship), ("English", "Documentation", "Markdown", "Git"),
            "", (), best="tech-writer", why="Translated and edited user manuals; writing for users.",
            experiences=(("Translator and editor", "freelance clients", experience_period(date(2026, 1, 1), None),
                          "Translated user manuals for small appliances into English and kept the terminology consistent across them."),)),
    Student("experience-student-14", "Alua Sample", "Northern Plains University", "Software Engineering", 3,
            (F.backend,), (T.internship, T.full_time), ("Java", "SQL", "Git", "Spring Boot"),
            "", (("Coursework API", "I implemented a Java REST API for reserving lab equipment in a coursework assignment."),),
            best="backend-java", why="Java API coursework, no work experience."),
    Student("experience-student-15", "Bolat Sample", "Northern Plains University", "Computer Science", 2,
            (F.mobile,), (T.internship,), ("Kotlin", "Android SDK", "Git", "English"),
            ("I write small Android apps to try the language. I have no work experience yet and want to learn from "
             "people who do this every day."),
            (("Budget Buddy", "I built an Android app in Kotlin that tracks small expenses and shows a monthly summary by category."),),
            best="android-intern", why="Kotlin Android project; the About states a lack of experience."),
    Student("experience-student-16", "Dina Sample", "Lakeshore Technical Institute", "Business Informatics", 4,
            (F.data_analytics,), (T.internship,), ("SQL", "Excel", "Python"),
            "", (("Attendance dashboard", "I cleaned weekly attendance data in Excel and built a dashboard that compares attendance by workshop."),),
            best="bi-intern", why="Holdout: one piece of work written down twice (project and experience entry).",
            experiences=(("Reporting assistant", "a language school", experience_period(date(2026, 2, 1), None),
                          "Cleaned weekly attendance data in Excel and built a dashboard comparing attendance by workshop."),)),
)

# 10 more students of the same shape (broad skill overlap with the live set). Nobody opens Matches for them before SC-006.
COLD_STUDENTS = (
    Student("cold-student-01", "Kamila Cold", "Northern Plains University", "Information Systems", 3,
            (F.backend,), (T.internship,),
            ("Python", "SQL", "Git", "Linux", "Docker", "English", "Communication", "Excel"),
            ABOUT["cold-student-01"],
            PROJECTS["cold-student-01"]),
    Student("cold-student-02", "Lev Cold", "Lakeshore Technical Institute", "Software Engineering", None,
            (F.backend,), (T.full_time,),
            ("Java", "SQL", "Git", "Spring Boot", "Docker", "Linux", "English", "Communication"),
            ABOUT["cold-student-02"],
            PROJECTS["cold-student-02"]),
    Student("cold-student-03", "Madina Cold", "Eastern Ridge University", "Computer Science", 3,
            (F.frontend,), (T.internship,),
            ("JavaScript", "HTML", "CSS", "React", "Git", "English", "Figma", "Communication", "SQL", "Excel", "Documentation"),
            ABOUT["cold-student-03"],
            PROJECTS["cold-student-03"]),
    Student("cold-student-04", "Nurlan Cold", "Northern Plains University", "Computer Science", 2,
            (F.mobile,), (T.internship,),
            ("Kotlin", "Android SDK", "Git", "Java", "SQL", "English", "Communication", "Excel", "Documentation", "Python"),
            ABOUT["cold-student-04"],
            PROJECTS["cold-student-04"]),
    Student("cold-student-05", "Olga Cold", "Lakeshore Technical Institute", "Business Informatics", 4,
            (F.data_analytics,), (T.internship, T.full_time),
            ("SQL", "Excel", "Python", "Power BI", "Statistics", "English", "Communication", "Tableau", "Data Modeling"),
            ABOUT["cold-student-05"],
            PROJECTS["cold-student-05"]),
    Student("cold-student-06", "Pavel Cold", "Eastern Ridge University", "Applied Mathematics", 2,
            (F.data_science,), (T.research,),
            ("Python", "Pandas", "Statistics", "Git", "SQL", "English", "Excel", "Communication"),
            ABOUT["cold-student-06"],
            PROJECTS["cold-student-06"],
            degree=Degree.master),
    Student("cold-student-07", "Qanat Cold", "Northern Plains University", "Information Systems", 4,
            (F.data_engineering, F.devops), (T.internship,),
            ("Python", "SQL", "Docker", "Linux", "Git", "AWS", "Airflow", "English"),
            ABOUT["cold-student-07"],
            PROJECTS["cold-student-07"]),
    Student("cold-student-08", "Rauan Cold", "Lakeshore Technical Institute", "Digital Design", 3,
            (F.design,), (T.internship,),
            ("Figma", "Prototyping", "User Research", "Communication", "English", "HTML", "CSS", "Excel", "SQL", "Documentation", "Git"),
            ABOUT["cold-student-08"],
            PROJECTS["cold-student-08"]),
    Student("cold-student-09", "Saltanat Cold", "Eastern Ridge University", "Computer Science", 3,
            (F.qa,), (T.internship,),
            ("Manual Testing", "Test Cases", "SQL", "Python", "Git", "English", "Communication", "Selenium"),
            ABOUT["cold-student-09"],
            PROJECTS["cold-student-09"]),
    Student("cold-student-10", "Timur Cold", "Northern Plains University", "Management", 4,
            (F.product, F.other), (T.internship,),
            ("Communication", "Excel", "SQL", "User Research", "English", "Documentation", "Git", "Power BI"),
            ABOUT["cold-student-10"],
            PROJECTS["cold-student-10"]),
)

# ---------------------------------------------------------------- pure helpers (no database)


def percent(student: Student, opp: Opp) -> int | None:
    """The percent matching shows for this pair, by the production scoring function."""
    skills = [(skill_key(name), name, kind)
              for kind, names in (("required", opp.required), ("nice", opp.nice)) for name in names]
    result = score([skill_key(name) for name in student.skills], list(student.fields), skills, opp.field)
    return None if result is None else result.percent


def shown_matches(student: Student, opps: tuple[Opp, ...] = OPPS) -> list[tuple[int, Opp]]:
    """What Matches lists: a shared skill and at least 25 %, best first (ties: earlier in `opps` first, as they are published later)."""
    keys = {skill_key(name) for name in student.skills}
    rows = []
    for index, opp in enumerate(opps):
        value = percent(student, opp)
        if value is not None and value >= MIN_PERCENT and keys & {skill_key(name) for name in opp.required + opp.nice}:
            rows.append((value, index, opp))
    rows.sort(key=lambda row: match_rank_key(row[0], -row[1], row[1] + 1), reverse=True)
    return [(value, opp) for value, _, opp in rows]


def reference_document() -> dict:
    """The labels for the live set, built without a database (written before any live run)."""
    by_key = {opp.key: opp for opp in OPPS}
    return {
        "labelling_rule": LABELLING_RULE,
        "students": [{
            "email": student.email,
            "name": student.name,
            "best_fit": {"key": student.best, "title": by_key[student.best].title,
                         "company": EMPLOYERS[by_key[student.best].employer].name},
            "why": student.why,
        } for student in LIVE_STUDENTS],
    }


def write_reference(path: Path = REFERENCE_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(reference_document(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- database writes


@dataclass
class Seeded:
    created: bool = True
    students: dict[str, int] = field(default_factory=dict)  # email -> profile id
    opportunities: dict[str, int] = field(default_factory=dict)  # key -> vacancy id
    employers: list[int] = field(default_factory=list)


async def _exists(db: AsyncSession, email: str) -> bool:
    from src.users.models import User

    return bool(await db.scalar(select(func.count()).select_from(User).where(User.email == email)))


async def _employer(db: AsyncSession, employer: Employer, password_hash: str) -> User:
    from src.profiles.models import CompanyProfile
    from src.users.models import User, UserRole

    user = User(email=employer.email, hashed_password=password_hash, role=UserRole.employer)
    db.add(user)
    await db.flush()
    db.add(CompanyProfile(user_id=user.id, name=employer.name, industry=employer.industry, size=employer.size,
                          city=City.almaty, description=employer.description))
    return user


async def _student(
    db: AsyncSession, student: Student, password_hash: str, *, email: str | None = None,
    profile_values: dict | None = None, project_base_url: str | None = None,
) -> int:
    from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
    from src.student_skills.models import StudentSkill, StudentSkillState
    from src.users.models import User, UserRole

    user = User(email=email or student.email, hashed_password=password_hash, role=UserRole.student)
    db.add(user)
    await db.flush()
    profile = StudentProfile(
        user_id=user.id, full_name=student.name, university=student.university, degree=student.degree,
        major=student.major, study_year=student.year, graduated=student.year is None,
        looking_for_fields=list(student.fields), position_types=list(student.types), about=student.about,
        **({"city": City.almaty} | (profile_values or {})),
    )
    db.add(profile)
    await db.flush()
    db.add_all([StudentSkill(profile_id=profile.id, key=skill_key(name), name=name, position=position)
                for position, name in enumerate(student.skills)])
    db.add(StudentSkillState(profile_id=profile.id, skills_version=1))
    db.add_all([StudentProject(profile_id=profile.id, position=position, title=title, description=description,
                               url=f"{project_base_url}/{position + 1}" if project_base_url else None)
                for position, (title, description) in enumerate(student.projects)])
    db.add(StudentLanguage(profile_id=profile.id, position=0, language="English", level=LanguageLevel.fluent))
    return profile.id


async def _opportunity(db: AsyncSession, opp: Opp, owner: User, now: datetime, order: int) -> int:
    from src.vacancies import repository, rules
    from src.vacancies.deadlines import closes_at_for
    from src.vacancies.models import Vacancy, VacancyStatus

    apply_by = (now + timedelta(days=30)).date()
    vacancy = Vacancy(
        employer_id=owner.id, title=opp.title, type=opp.type, field=opp.field, city=opp.city,
        format=(WorkFormat.hybrid, WorkFormat.on_site, WorkFormat.remote)[order % 3],
        description=opp.description, apply_by=apply_by, closes_at=closes_at_for(apply_by), status=VacancyStatus.open,
        # Distinct publication times keep the order of equal percents stable.
        published_at=now - timedelta(hours=order + 1),
    )
    db.add(vacancy)
    await db.flush()
    required, nice = rules.resolve_skills(list(opp.required), list(opp.nice))
    await repository.set_skills(db, vacancy.id, required, nice)
    return vacancy.id


async def _require_seed_target(db: AsyncSession) -> None:
    connection = await db.connection()
    database = await connection.scalar(text("SELECT current_database()"))
    # Inspect the libpq connection, not DATABASE_URL: connection options can override the URL host.
    info = (await connection.get_raw_connection()).driver_connection.info
    if (
        info.host not in {"localhost", "127.0.0.1", "::1"}
        or info.hostaddr not in {"127.0.0.1", "::1"}
        # Production also uses the name novio and can be reached over a loopback tunnel.
        or not (database == "novio_test" or (database and database.startswith(("novio_qs", "novio_dev"))))
    ):
        raise RuntimeError(
            "Refusing to seed: the connected database must be novio_test, novio_qs*, or novio_dev* "
            "on localhost, 127.0.0.1, or ::1. Use an isolated local database such as novio_qs011."
        )


async def seed_quickstart(db: AsyncSession, now: datetime | None = None) -> Seeded:
    from src.auth.utils import hash_password

    await _require_seed_target(db)
    now = now or datetime.now(UTC)
    if await _exists(db, QS_EMPLOYER.email):
        return Seeded(created=False)
    password_hash = hash_password(SEED_PASSWORD)
    owner = await _employer(db, QS_EMPLOYER, password_hash)
    result = Seeded(employers=[owner.id])
    for order, opp in enumerate(QS_OPPS):
        result.opportunities[opp.key] = await _opportunity(db, opp, owner, now, order)
    for student in QS_STUDENTS:
        result.students[student.email] = await _student(db, student, password_hash)
    return result


async def seed_live_set(db: AsyncSession, now: datetime | None = None, reference: Path | None = REFERENCE_PATH) -> Seeded:
    from src.auth.utils import hash_password

    await _require_seed_target(db)
    now = now or datetime.now(UTC)
    if await _exists(db, EMPLOYERS[0].email):
        return Seeded(created=False)
    password_hash = hash_password(SEED_PASSWORD)
    owners = [await _employer(db, employer, password_hash) for employer in EMPLOYERS]
    result = Seeded(employers=[owner.id for owner in owners])
    for order, opp in enumerate(OPPS):
        result.opportunities[opp.key] = await _opportunity(db, opp, owners[opp.employer], now, order)
    for student in LIVE_STUDENTS:
        result.students[student.email] = await _student(db, student, password_hash)
    if reference is not None:
        write_reference(reference)
    return result


async def seed_cold(db: AsyncSession) -> Seeded:
    from src.auth.utils import hash_password

    await _require_seed_target(db)
    if await _exists(db, COLD_STUDENTS[0].email):
        return Seeded(created=False)
    if not await _exists(db, EMPLOYERS[0].email):
        raise RuntimeError("The live set is missing: run --live-set first (cold students match against its opportunities).")
    password_hash = hash_password(SEED_PASSWORD)
    result = Seeded()
    for student in COLD_STUDENTS:
        result.students[student.email] = await _student(db, student, password_hash)
    return result


# ---------------------------------------------------------------- 011 candidates fixture


CANDIDATE_EMPLOYERS = (
    Employer(f"employer@{CANDIDATES_DOMAIN}", "Aspan Routeworks", Industry.it, CompanySize.s51_200,
             "Dispatch and parcel tracking tools for independent retailers in Kazakhstan."),
    Employer(f"other-employer@{CANDIDATES_DOMAIN}", "Sarybel Fieldmaps", Industry.consulting, CompanySize.s11_50,
             "Route planning and pickup schedules for small greenhouse suppliers."),
)

_UNTOLD = {"untold-ok", "untold-hide"}
_UNIVERSITIES = {
    City.almaty: ("Al-Farabi Kazakh National University", "KBTU", "Satbayev University", "IITU"),
    City.astana: ("Astana IT University", "L. N. Gumilyov Eurasian National University", "Nazarbayev University"),
}
_MAJORS = {
    F.data_analytics: ("Information Systems", "Business Analytics", "Applied Mathematics", "Economics"),
    F.backend: ("Software Engineering",), F.frontend: ("Computer Science",),
    F.mobile: ("Software Engineering",), F.data_engineering: ("Information Systems",),
    F.data_science: ("Applied Mathematics",), F.qa: ("Software Engineering",),
    F.design: ("Interaction Design",), F.devops: ("Computer Engineering",), F.product: ("Management",),
}


def _cv_pdf(name: str, university: str, major: str, portfolio: Portfolio) -> bytes:
    """One page with actual text and a byte-accurate xref, no assets or external renderer."""
    lines = (f"{name} | Invented demo CV", f"{major} - {university}",
             f"Project: {portfolio.first[0]}", f"Project: {portfolio.second[0]}",
             "Skills: " + (", ".join(portfolio.skills) or "not listed"))
    stream = b"BT /F1 11 Tf 15 TL 48 780 Td\n"
    for line in lines:
        text = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream += f"({text}) Tj T*\n".encode("ascii")
    stream += b"ET\n"
    objects = (
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"endstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    )
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(b"%d 0 obj\n" % number + obj + b"\nendobj\n")
    xref = len(pdf)
    pdf.extend(b"xref\n0 %d\n0000000000 65535 f \n" % len(offsets))
    for offset in offsets[1:]:
        pdf.extend(b"%010d 00000 n \n" % offset)
    pdf.extend(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(offsets), xref))
    return bytes(pdf)


async def _candidate_student(
    db: AsyncSession, portfolio: Portfolio, order: int, now: datetime, password_hash: str, *,
    application_fixture: bool = False, load_profile: bool = False,
) -> int:
    from src.cv.models import CvFormat, StudentCv
    from src.profiles.models import StudentExperience, StudentLanguage

    slug = portfolio.slug
    job = next(post for post in POSTINGS if post.field == portfolio.field)
    city = job.city if portfolio.field != F.data_analytics or order % 4 else City.astana
    if slug == "aruzhan-imer":
        city = City.almaty
    universities = (app_data.UNIVERSITIES if application_fixture else _UNIVERSITIES)[city]
    university = universities[order % len(universities)]
    majors = _MAJORS[portfolio.field]
    major = majors[order % len(majors)]
    degree = Degree.master if slug == "ansar-oren" or order % 11 == 7 else Degree.bachelor
    year = (1 + order % 2) if degree == Degree.master else (None, 4, 3, 2)[order % 4]
    types = (job.type,) if portfolio.field != F.data_analytics else (
        (T.full_time, T.internship) if year in (None, 4) else (T.internship,)
    )
    about = " ".join((portfolio.interest, portfolio.first[1], portfolio.second[1]))
    student = Student(slug, portfolio.name, university, major, year, (portfolio.field,), types,
                      portfolio.skills, about, (portfolio.first, portfolio.second), degree=degree)

    # The boundary students share both score and edit time, exercising the final ID tie-break during pagination.
    days_since_edit = 10 if slug in ("tie-kamila", "tie-arman") else 2 + order
    site = f"https://{CANDIDATES_DOMAIN}/portfolio/{slug}"
    contacts = ({"website_url": site} if order % 2 else {"github_url": f"https://{CANDIDATES_DOMAIN}/code/{slug}"})
    if slug == "fit-25":
        contacts = {}  # the sign-in email is still returned to the matching employer
    profile_id = await _student(
        db, student, password_hash, email=f"{slug}@{CANDIDATES_DOMAIN}", project_base_url=f"{site}/projects",
        profile_values={
            "city": city, "gpa": Decimal(300 + (order * 13) % 91) / 100,
            "created_at": now - timedelta(days=120), "updated_at": now - timedelta(days=days_since_edit),
            "visible_to_employers": slug != "hidden" and not load_profile,
            "visibility_told_at": None if slug in _UNTOLD else now,
            "visibility_changed_at": now if slug == "hidden" else None, **contacts,
        },
    )
    for position, entry in enumerate(portfolio.experience, start=1):
        db.add(StudentExperience(
            profile_id=profile_id, position=position, role=entry.role, organisation=entry.organisation,
            kind=entry.kind, start_month=entry.start, end_month=entry.end, description=entry.description))
    db.add(StudentLanguage(profile_id=profile_id, position=1, language="Kazakh",
                           level=LanguageLevel.native if order % 4 else LanguageLevel.fluent))
    if order % 3 != 0:
        db.add(StudentLanguage(profile_id=profile_id, position=2, language="Russian",
                               level=LanguageLevel.fluent if order % 3 == 1 else LanguageLevel.intermediate))
    if slug != "no-cv":
        pdf = _cv_pdf(portfolio.name, university, major, portfolio)
        db.add(StudentCv(profile_id=profile_id, file_name=f"{portfolio.name.replace(' ', '_')}_CV.pdf",
                         format=CvFormat.pdf, size_bytes=len(pdf), content=pdf,
                         uploaded_at=now - timedelta(days=40) if application_fixture else now))
    return profile_id


async def _candidate_opportunity(db: AsyncSession, posting: Posting, owner: User, now: datetime, order: int) -> int:
    from src.vacancies import repository, rules
    from src.vacancies.deadlines import closes_at_for
    from src.vacancies.models import ClosedBy, Vacancy, VacancyStatus

    status = {"paused": VacancyStatus.paused, "draft": VacancyStatus.draft,
              "closed": VacancyStatus.closed}.get(posting.key, VacancyStatus.open)
    apply_by = max(date(2027, 1, 31), (now + timedelta(days=45)).date())
    vacancy = Vacancy(
        employer_id=owner.id, title=posting.title, type=posting.type, field=posting.field, city=posting.city,
        format=posting.format, description=posting.description.strip(), apply_by=apply_by,
        closes_at=closes_at_for(apply_by), status=status,
        published_at=None if status == VacancyStatus.draft else now - timedelta(hours=order + 1),
        closed_by=ClosedBy.employer if status == VacancyStatus.closed else None,
        closed_at=now if status == VacancyStatus.closed else None,
    )
    # Direct insertion is intentional: the normal publish rule rejects the two legacy skill lists.
    db.add(vacancy)
    await db.flush()
    required, nice = rules.resolve_skills(list(posting.required), list(posting.nice))
    await repository.set_skills(db, vacancy.id, required, nice)
    return vacancy.id


def _candidate_email(slug: str) -> str:
    return f"{slug}@{CANDIDATES_DOMAIN}"


async def _clear_candidate_fixture(db: AsyncSession) -> None:
    from src.applications.models import Application, ApplicationEmail
    from src.profiles.models import StudentProfile
    from src.users.models import User
    from src.vacancies.models import Vacancy

    employer_ids = select(User.id).where(User.email.in_([employer.email for employer in CANDIDATE_EMPLOYERS]))
    extra_students = app_data.SCENARIO_STUDENTS | app_data.PIPELINE_STUDENTS | app_data.LOAD_STUDENTS
    slugs = [portfolio.slug for portfolio in PORTFOLIOS] + list(extra_students)
    student_ids = select(User.id).where(User.email.in_([_candidate_email(slug) for slug in slugs]))
    # Lock referenced parents before checking the boundary, so new applications cannot slip in.
    vacancy_ids = list(await db.scalars(select(Vacancy.id).where(Vacancy.employer_id.in_(employer_ids))
                                       .order_by(Vacancy.id).with_for_update(of=Vacancy)))
    profile_ids = list(await db.scalars(select(StudentProfile.id).where(StudentProfile.user_id.in_(student_ids))
                                        .order_by(StudentProfile.id).with_for_update(of=StudentProfile)))
    from_fixture_student = Application.profile_id.in_(profile_ids)
    to_fixture_vacancy = Application.vacancy_id.in_(vacancy_ids)
    crossing = (from_fixture_student & ~to_fixture_vacancy) | (to_fixture_vacancy & ~from_fixture_student)
    if await db.scalar(select(select(Application.id).where(crossing).exists())):
        raise RuntimeError("Refusing to reset the candidates fixture: a non-fixture application references a fixture "
                           "vacancy or student. Leave the data in place and use a separate isolated seed database.")
    fixture_apps = select(Application.id).where(from_fixture_student, to_fixture_vacancy)
    await db.execute(delete(ApplicationEmail).where(ApplicationEmail.application_id.in_(fixture_apps)))
    await db.execute(delete(Application).where(from_fixture_student, to_fixture_vacancy))
    await db.execute(delete(User).where(User.id.in_(student_ids) | User.id.in_(employer_ids)))


async def seed_candidates(db: AsyncSession, now: datetime | None = None, *, applications: bool = False) -> Seeded:
    from src.auth.utils import hash_password

    await _require_seed_target(db)
    now = now or datetime.now(UTC)
    await _clear_candidate_fixture(db)
    password_hash = hash_password(SEED_PASSWORD)
    owners = [await _employer(db, employer, password_hash) for employer in CANDIDATE_EMPLOYERS]
    result = Seeded(employers=[owner.id for owner in owners])
    analyst = POSTINGS[0]
    extras = (
        replace(analyst, key="paused", title="Paused — Fulfillment Analyst"),
        replace(analyst, key="draft", title="Draft — Reporting Analyst"),
        replace(analyst, key="closed", title="Closed — Delivery Performance Analyst"),
        replace(analyst, key="legacy-empty", title="Legacy Analyst (No Skills)", required=(), nice=()),
        replace(analyst, key="legacy-optional", title="Legacy Analyst (Nice to Have Only)", required=(),
                nice=("Power BI", "Tableau")),
    )
    for order, posting in enumerate((*POSTINGS, *extras, OTHER_POSTING)):
        owner = owners[1] if posting.key == OTHER_POSTING.key else owners[0]
        result.opportunities[posting.key] = await _candidate_opportunity(db, posting, owner, now, order)
    for order, portfolio in enumerate(PORTFOLIOS):
        result.students[_candidate_email(portfolio.slug)] = await _candidate_student(
            db, portfolio, order, now, password_hash, application_fixture=applications)
    if applications:
        await _seed_applications(db, result, owners[0], now, password_hash)
    return result


_APPLICATION_POSTINGS = (
    ("double-send-vacancy", "Delivery Records Intern"),
    ("deletable", "Dispatch Metrics Intern (Delete Demo)"),
    ("withdrawn-only", "Route Reporting Placement"),
    ("load-test", "Load test: Data Intern"),
)


async def _seed_applications(db: AsyncSession, result: Seeded, owner: User, now: datetime, password_hash: str) -> None:
    from uuid import uuid4

    from src.applications.models import Application, ApplicationCv, ApplicationStage as Stage
    from src.cv.models import StudentCv
    from src.profiles.models import StudentProfile
    from src.vacancies.models import Vacancy

    analyst = POSTINGS[0]
    for order, (key, title) in enumerate(_APPLICATION_POSTINGS):
        result.opportunities[key] = await _candidate_opportunity(
            db, replace(analyst, key=key, title=title, type=T.internship), owner, now, order)
    jobs = result.opportunities
    tracked_jobs = ("analyst", "paused", "closed", "withdrawn-only", "load-test")
    await db.execute(update(Vacancy).where(Vacancy.id.in_([jobs[key] for key in tracked_jobs]))
                     .values(published_at=now - timedelta(days=30)))
    templates = [portfolio for portfolio in PORTFOLIOS if portfolio.field == F.data_analytics and portfolio.skills]
    roster = app_data.SCENARIO_STUDENTS | app_data.PIPELINE_STUDENTS | app_data.LOAD_STUDENTS
    for order, (slug, name) in enumerate(roster.items(), len(PORTFOLIOS)):
        template = templates[order % len(templates)]
        result.students[_candidate_email(slug)] = await _candidate_student(
            db, replace(template, slug=slug, name=name), order, now, password_hash,
            application_fixture=True, load_profile=slug in app_data.LOAD_STUDENTS)

    cases = (
        ("cv-replaced", "analyst", Stage.new),
        ("email-stages", "analyst", Stage.new),
        ("email-reject", "analyst", Stage.new),
        ("stale-change", "analyst", Stage.new),
        ("hidden", "analyst", Stage.new),
        ("reapplied", "analyst", Stage.new),
        ("interview-to-withdraw", "analyst", Stage.interview),
        ("zara-orsen", "analyst", Stage.interview),
        ("dias-tolen", "analyst", Stage.shortlisted),
        ("mira-saim", "analyst", Stage.offer),
        ("ramil-esin", "analyst", Stage.hired),
        ("saule-orin", "analyst", Stage.rejected),
        ("reapplied", "analyst", Stage.withdrawn),
        ("paused-applicant", "paused", Stage.shortlisted),
        ("closed-applicant", "closed", Stage.offer),
        ("withdrawn-only", "withdrawn-only", Stage.withdrawn),
        *((slug, "analyst", Stage.new) for slug in app_data.PIPELINE_STUDENTS),
        *((slug, "load-test", Stage.new) for slug in app_data.LOAD_STUDENTS),
    )
    entries = []
    for order, (slug, job, stage) in enumerate(cases):
        applied = now - timedelta(days=1, minutes=order * 11)
        note = app_data.NOTES[order % len(app_data.NOTES)]
        details = {}
        if stage == Stage.withdrawn:
            applied -= timedelta(days=14)
            details.update(withdrawn_from=Stage.shortlisted, withdrawn_at=applied + timedelta(days=2))
        elif slug == "reapplied":
            note = app_data.REAPPLY_NOTE
        elif stage == Stage.interview:
            location, interview_note = app_data.INTERVIEWS[order % len(app_data.INTERVIEWS)]
            details.update(interview_at=now + timedelta(days=3 + order % 2), interview_location=location,
                           interview_note=interview_note)
        changed_at = details.get("withdrawn_at", applied + timedelta(hours=4)) if stage != Stage.new else applied
        entries.append(Application(
            profile_id=result.students[_candidate_email(slug)], vacancy_id=jobs[job], stage=stage, note=note,
            applied_at=applied, stage_changed_at=changed_at, version=1 if stage == Stage.new else 2, **details,
        ))
    db.add_all(entries)
    await db.flush()
    await db.execute(insert(ApplicationCv).from_select(
        ["application_id", "file_name", "format", "size_bytes", "content", "copied_at"],
        select(Application.id, StudentCv.file_name, StudentCv.format, StudentCv.size_bytes, StudentCv.content,
               Application.applied_at).join(StudentCv, StudentCv.profile_id == Application.profile_id)
        .where(Application.id.in_([entry.id for entry in entries])),
    ))
    # Replace the profile CV after the sent copy was stored. Do not queue any historical emails.
    profile_id = result.students[_candidate_email("cv-replaced")]
    profile = await db.get(StudentProfile, profile_id)
    revised = replace(templates[0], first=("Updated depot report", "Added a weekly return-rate audit."))
    pdf = _cv_pdf(profile.full_name, profile.university, profile.major, revised)
    await db.execute(update(StudentCv).where(StudentCv.profile_id == profile_id).values(
        id=uuid4(), file_name=f"{profile.full_name.replace(' ', '_')}_CV_v2.pdf", size_bytes=len(pdf), content=pdf,
        uploaded_at=now - timedelta(hours=3),
    ))


def _print_application_fixture(result: Seeded) -> None:
    print("Applications walkthrough:")
    scenario_vacancies = {
        "double-send": "double-send-vacancy", "paused-applicant": "paused", "closed-applicant": "closed",
        "withdrawn-only": "withdrawn-only",
    }
    titles = dict(_APPLICATION_POSTINGS) | {
        "analyst": "Junior Data Analyst", "paused": "Paused — Fulfillment Analyst", "closed": "Closed — Delivery Performance Analyst",
    }
    for slug in (*app_data.SCENARIO_STUDENTS, "no-cv", "hidden", "saule-orin"):
        job = scenario_vacancies.get(slug, "analyst")
        print(f"  {slug}: {_candidate_email(slug)} — {titles[job]} (vacancy {result.opportunities[job]})")
    for job in ("deletable", "load-test"):
        print(f"  {job}: {titles[job]} (vacancy {result.opportunities[job]})")


async def check_best_fit() -> int:
    """Print the frozen SC-005 labels against the actual first three candidates per vacancy."""
    from src.candidates.repository import read_candidates
    from src.database import SessionMaker
    from src.profiles.models import StudentProfile
    from src.users.models import User
    from src.vacancies.models import Vacancy

    reference = json.loads(BEST_FIT_PATH.read_text(encoding="utf-8"))
    labels = reference["opportunities"]
    async with SessionMaker() as db:
        await _require_seed_target(db)
        employer_id = await db.scalar(select(User.id).where(User.email == reference["employer_email"]))
        if employer_id is None:
            raise RuntimeError("Candidates fixture is missing: run --candidates first.")
        vacancies = (await db.execute(select(Vacancy.title, Vacancy.id).where(Vacancy.employer_id == employer_id))).all()
        students = dict((await db.execute(
            select(User.email, StudentProfile.id).join(StudentProfile, StudentProfile.user_id == User.id)
            .where(User.email.in_([label["student_email"] for label in labels]))
        )).tuples().all())

    now = datetime.now(UTC)
    total = 0
    for label in labels:
        title, email = label["title"], label["student_email"]
        ids = [vacancy_id for vacancy_title, vacancy_id in vacancies if vacancy_title == title]
        if len(ids) != 1 or email not in students:
            raise RuntimeError(f"Missing or ambiguous fixture data for {title}: run --candidates to restore it.")
        snapshot = await read_candidates(employer_id, ids[0], now, after=None, limit=3)
        in_top_three = any(item.profile_id == students[email] for item in snapshot.items)
        print(f"{title}: {'yes' if in_top_three else 'no'} ({email})")
        total += in_top_three
    print(f"{total} of {len(labels)} best-fit students in the top 3")
    return total


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed invented data for opportunity matching.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--quickstart", action="store_true")
    group.add_argument("--live-set", action="store_true")
    group.add_argument("--cold", action="store_true")
    group.add_argument("--candidates", action="store_true")
    group.add_argument("--check-best-fit", action="store_true")
    parser.add_argument("--applications", action="store_true", help="Add the 012 fixture to --candidates.")
    args = parser.parse_args(argv)
    if args.applications and not args.candidates:
        parser.error("--applications requires --candidates")
    if not (args.quickstart or args.live_set or args.cold or args.candidates or args.check_best_fit):
        parser.error("Select a seed mode (see --help).")

    from src.config import settings

    if settings.environment == "production":
        print("Refusing to run: ENVIRONMENT=production. Set ENVIRONMENT=development.", file=sys.stderr)
        return 2

    async def run() -> Seeded | None:
        from src.database import SessionMaker, async_engine

        try:
            if args.check_best_fit:
                await check_best_fit()
                return None
            async with SessionMaker.begin() as db:
                if args.quickstart:
                    return await seed_quickstart(db)
                if args.live_set:
                    return await seed_live_set(db)
                if args.candidates:
                    return await seed_candidates(db, applications=args.applications)
                return await seed_cold(db)
        finally:
            await async_engine.dispose()

    kwargs = {"loop_factory": lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())} if sys.platform == "win32" else {}
    try:
        result = asyncio.run(run(), **kwargs)
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    if result is None:
        return 0
    if not result.created:
        print("already seeded: nothing written")
    else:
        print(f"seeded: {len(result.employers)} employers, {len(result.opportunities)} opportunities, "
              f"{len(result.students)} students (password: {SEED_PASSWORD})")
    if args.candidates:
        print("Employers:", ", ".join(employer.email for employer in CANDIDATE_EMPLOYERS))
        if args.applications:
            _print_application_fixture(result)
        else:
            print("Students:", ", ".join(result.students))
    return 0


if __name__ == "__main__":
    sys.exit(main())
