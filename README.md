# Novio

**A career platform that matches students' skills with internships and junior jobs.**
Students build a skills profile; employers post vacancies and mark each required skill as *Required* or *Nice to have*;
the match between the two drives what everyone sees.

![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Version](https://img.shields.io/badge/version-0.16.1-2f6bff)

| Sign in | Employer vacancies |
|---|---|
| ![Sign in](specs/001-user-auth/design/screens/prototypes_001-user-auth_sign-in_state_default.desktop.png) | ![My vacancies](specs/002-employer-vacancies/design/screens/list.with-applicants.desktop.png) |

| Vacancy page | Skills in the posting wizard | On a phone |
|---|---|---|
| ![Vacancy page](specs/002-employer-vacancies/design/screens/vacancy.closed-by-you.desktop.png) | ![Skills step](specs/002-employer-vacancies/design/screens/new.skills.desktop.png) | <img src="specs/002-employer-vacancies/design/screens/list.default.mobile.png" width="220" alt="Vacancy list on a phone"> |

## Status

Novio is built feature by feature (spec → plan → approved design → tasks → implementation → design QA). Released so far:

| Version | What it adds |
|---|---|
| **0.16.1** | Fix release: removed demo settings actions that reported success without changing account data; old settings addresses lead to the profile pages |
| **0.16.0** | The student profile is edited by section, projects and work experience one entry at a time; changes made in two tabs are both kept |
| **0.15.0** | Work experience in the student profile, read by Profile Analysis, career recommendations and match reasons, and shown to employers |
| **0.14.1** | Fix release: sign-up shows a refused email at the email field; opportunity filters in the address survive early typing |
| **0.14.0** | Non-IT fields for vacancies, student preferences, opportunity filters and career directions; matching works across fields, with an idempotent demo seed |
| **0.13.1** | Fix release: career recommendations enforce the response shape at the provider, preventing malformed JSON failures |
| **0.13.0** | Career recommendations: students choose up to three kinds of work or “Not sure yet” and get up to three evidence-backed career directions with matching open opportunities |
| **0.12.0** | Applications: students apply with a CV and track status; employers review applicants, change stages and send status emails |
| **0.11.0** | Recommended candidates: employers see visible students matching an open vacancy at 25% or more, ranked by match percent; 20 per page with the top three on the vacancy page. Candidate profiles include the vacancy match split, contacts and CV download; students control employer visibility |
| **0.10.0** | Matches: a ranked page of up to 10 opportunities with a match percent, the percent and a skills summary on every opportunity, and short AI reasons via OpenRouter |
| **0.9.4** | Fix release: Find skills no longer drops a random line of listed skills on CVs with more than 30 technologies; databases and cloud/DevOps platforms are a separate skill type |
| **0.9.3** | Fix release: CV upload pages are rendered in grayscale, so long photo-heavy CVs stay under the upload cap |
| **0.9.2** | Fix release: CV skill search redacts the name and contacts and uploads an image-only PDF |
| **0.9.1** | Fix release: CV skill search gets its ScaleDown key in production; fresh stacks pin the AMI and allow Session Manager |
| **0.9.0** | Profile analysis and AI wording via OpenRouter, with per-field feedback, guided steps, rewrites or templates; 5 analyses per 24 hours |
| **0.8.0** | CV skills: find skills in the PDF CV, review and save them, or add them by hand; CV uploads are PDF only |
| **0.7.0** | Student CV: upload, download, replace and remove one private PDF or DOCX |
| **0.6.0** | Public landing page; the role is chosen explicitly at the start of sign-up |
| **0.5.0** | Student opportunities: browse, search, filter and open active vacancies; the Research type |
| **0.4.0** | Student and company profiles: 5-step onboarding with ready-made answers, My profile, editing; employers need a company profile to post |
| **0.3.0** | Employer vacancies: post, edit, list, and manage status (draft, open, paused, closed), automatic closing at the deadline |
| **0.2.0** | Sign up, sign in and password reset for students and employers |
| **0.1.0** | Design system, reference page templates and the design workflow |

Next on the roadmap (see [specs/backlog.md](specs/backlog.md)): see the backlog for upcoming work. See [CHANGELOG.md](CHANGELOG.md).

## Features

**Applications** (`specs/012-applications`)
- Students apply with a CV and optional note, track applications in tabs and withdraw with a 10-second Undo; status appears on opportunity cards, details and Matches.
- Employers review applicants above Candidates, see stage counts and the CV sent with each application, and update stages with interview details and stale-change protection. Interview, Offer, Hired and Not selected emails are queued, retried and sent in order; outside production, `EMAIL_CAPTURE_DIR` captures email files locally instead of sending them.
- Vacancies with no applications can be deleted in any status; applicants are excluded from recommended candidates.

**Recommended candidates** (`specs/011-candidate-matching`)
- Employers see visible students matching each open vacancy at 25% or more, ranked by the same match percent students see (Required 70 / Nice 20 / field 10), 20 at a time; the top three appear below Applicants.
- Candidate pages show the full profile, vacancy match split, sign-in email, contacts and Download CV. Students can hide or show themselves to employers; existing students answer a one-time notice before appearing. Access is checked on every request; no AI is used.

**Accounts** (`specs/001-user-auth`)
- Student and employer roles, chosen on the first sign-up step with nothing preselected; email verified with a 6-digit code.
- 30-day sessions in an HttpOnly cookie that the server can revoke; a password reset signs out other devices.
- Sign-in pause after 5 wrong passwords in a row; no response reveals whether an email has an account.
- Role-based route guards in the SPA and a `require_role` dependency in the API.

**Profiles** (`specs/003-profiles`)
- Students: name, university (searchable list of Kazakhstan universities, short names like KBTU work), degree, major,
  year of study, optional GPA, what they are looking for (or "not sure yet"), city, about, projects, languages, contacts.
- Employers: company name, industry, size, website, city, description; vacancies show the current company name.
- Accounts without a profile go through onboarding first; the API refuses vacancy actions without a company profile.

**Student CV** (`specs/006-cv`)
- A student with a profile uploads one CV (PDF only, up to 5 MB) on the profile page, and can download, replace or remove it.
- The file type is checked by content as well as by name; replacing and removing ask for confirmation.
- Only the student can see and download the CV; employers cannot. The file is stored in the database.

**CV skills** (`specs/007-cv-skills`)
- On `/app/profile/skills` the student starts an analysis of the stored PDF CV. The file is sent to the external
  ScaleDown Extract service; the found skills are suggestions that enter the profile only after the student reviews and saves them.
- Skills can also be added and removed by hand (up to 30, 40 characters each, with suggestions of known skills). My profile shows them.
- Limits: 5 analyses per rolling 24 hours, CV of at most 10 pages. Password-protected, unreadable or too long PDFs are refused before sending and not counted.
- Replacing or removing the CV clears its suggestions; saved skills stay.

**Profile analysis** (`specs/008-profile-analysis`)
- Analysis uses NeuralDeep when configured (`qwen3.6-fp8-noreason` by default); otherwise it uses ScaleDown. NeuralDeep is limited to models hosted in Russia on its own GPUs. CV skill extraction remains on ScaleDown.
- Feedback includes evidence quoted from the student's own text, issues, reasons and actions; profile steps also include an example rewrite with placeholders. Strengths cite evidence. Old analyses continue to show their title and reason. The advice never asks for work experience, and internal ids and keys are not shown.
- At least 5 saved skills and 1 project are required; the page lists missing requirements, and an analysis is hidden while either requirement is unmet. Typed contacts, including bare domains, are masked and contact-like demanded skill labels are dropped; names, contacts, links, city and CV are never sent.
- Limits: notes 120 characters; titles 80; evidence, issues and reasons 220; actions 260; examples 360. Limited to 5 analyses per rolling 24 hours.

**Student opportunities** (`specs/004-student-opportunities`)
- One list of active internships, vacancies and research opportunities, with a details page for each.
- Keyword search; filters by type, work format, city and field; field filters are grouped into IT and non-IT fields; sort by newest or closing soonest; 10 per page.
- Search, filters, sort and page live in the address, so Back returns to the same list.
- Students can apply with a CV and optional note and track applications; employers review applicants and update stages.

**Employer vacancies** (`specs/002-employer-vacancies`)
- Posting wizard (Basics → Skills → Details → Preview), drafts, edit form, "My vacancies" with status groups and search.
- Lifecycle: **Draft → Open ⇄ Paused → Closed → (Reopen)**; closing by hand at any time, or automatically at the end of
  the *Apply by* day (Kazakhstan time) without a background scheduler.
- Two browser tabs cannot overwrite each other's changes; one employer can never see another's vacancy.
- Skills are one shared vocabulary (case-insensitive), searched on the server as you type.

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Open: publish
    Open --> Paused: pause
    Paused --> Open: resume
    Open --> Closed: close / deadline
    Paused --> Closed: close / deadline
    Closed --> Open: reopen (new deadline)
    Draft --> [*]: delete
```

## Tech stack

| Layer | Technology |
|---|---|
| API | Python 3.13, FastAPI, SQLAlchemy 2 (async), pydantic-settings; the schema is created by a `create_tables` script (no migration tool yet) |
| Database | PostgreSQL (psycopg 3) |
| Auth | Opaque server-side sessions (SHA-256 of the token stored), argon2 passwords, email codes via Resend |
| Web app | Vite, React 19, TypeScript (strict), React Router, TanStack Query, Zustand |
| UI | CSS Modules + design tokens in the [affect-ui](design-system/README.md) Light + Classic style, Lucide icons, Inter |
| Quality | pytest + httpx, Playwright + axe (desktop and phone), Stylelint (tokens only), oxlint |

## Getting started

**Prerequisites:** Python 3.13 with [uv](https://docs.astral.sh/uv/), Node.js 22+, PostgreSQL, Google Chrome (for the
browser tests).

```bash
git clone https://github.com/dystrophyless/excelled.cv.git
cd excelled.cv

# 1. Backend
uv sync
cp .env.example .env            # then fill in the values (see below)
uv run python -m src.scripts.create_tables
uv run fastapi dev src/main.py  # API on http://localhost:8000

# 2. Web app (in a second terminal)
cd frontend
npm install
npm run dev                     # http://localhost:5173, /api is proxied to :8000
```

Open <http://localhost:5173/sign-up>, choose a role and register. The verification code is sent by email through
[Resend](https://resend.com); with its test sender, mail is only delivered to your own Resend account address.

**Environment variables** (`.env`, never committed — see [.env.example](.env.example)):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | e.g. `postgresql+psycopg://user:password@localhost:5432/novio` |
| `SECRET_KEY` | random string used to sign email codes |
| `RESEND_API_KEY` | Resend API key for verification and reset emails |
| `RESEND_FROM_EMAIL` | sender address (default: Resend's test sender) |
| `EMAIL_CAPTURE_DIR` | optional directory for local application-email capture; outside production, application emails are not sent unless capture is configured |
| `ENVIRONMENT` | `development` allows the session cookie over plain HTTP on localhost; default is `production` |
| `FRONTEND_ORIGIN` | origin allowed to make state-changing requests (default `http://localhost:5173`) |
| `SCALEDOWN_API_KEY` | optional; key for ScaleDown CV skill extraction, and for profile analysis only if no NeuralDeep key is set. Both features use `https://api.scaledown.ai/v1`. CV skills can still be edited by hand without this key |
| `NEURALDEEP_API_KEY` | optional; enables NeuralDeep for profile analysis. Without either provider key, profile analysis is unavailable |
| `NEURALDEEP_MODEL` | profile analysis model (default `qwen3.6-fp8-noreason`). Only use models served in Russia on NeuralDeep's own GPUs; do not configure models marked “abroad” |
| `NEURALDEEP_BASE_URL` | NeuralDeep OpenAI-compatible HTTPS API base URL (default `https://api.neuraldeep.tech/v1`) |

NeuralDeep Free supports `qwen3.6-fp8`, `qwen3.6-fp8-noreason`, `qwen3.6-35b-a3b` and `qwen3.6-35b-a3b-noreason`.
Its limits are 46,112 input tokens per request including the schema, 5 requests/minute, 3 in parallel, 100 per 3 hours
and 500 per week. Profile analysis caps NeuralDeep requests at 40 KiB and admits at most 3 concurrent runs per process.
If a provider limit is reached, the run fails without automatic retry or provider failover.

Upgrading from an older checkout: `uv run python -m src.scripts.create_tables` adds new tables and migrates data
(0.8.0: four skills tables, and **stored DOCX CVs are deleted** because CVs are PDF only — back up first and follow the upgrade order in the [changelog](CHANGELOG.md); 0.7.0: the `student_cvs` table; 0.4.0: profile tables; vacancies with the old "Data" field move to "Data Analytics"; 0.5.0: the "Research" opportunity type; vacancy salaries become monthly amounts with a currency, and an old text salary that is a plain number such as "200 000 ₸" becomes that amount in tenge, other texts stay in the old column and are listed in the output); it is safe to run again. Add
`--reset-auth` only if the auth tables changed and you can lose development accounts.

## Tests and checks

```bash
# API tests — need an empty PostgreSQL database (the suite never touches DATABASE_URL)
TEST_DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/novio_test uv run pytest

# Web app
cd frontend
npm run build && npm run lint && npm run lint:css
npm run test:e2e                # Playwright + axe; builds and serves the app itself
```

Current baseline: 389 API tests and about 700 browser tests (every flow on desktop and on a phone, including
accessibility checks).

## API overview

All routes are under `/api`; errors look like `{"detail": {"code", "message", ...}}`. Full contracts live next to each
feature: [auth](specs/001-user-auth/contracts/auth-api.md), [vacancies](specs/002-employer-vacancies/contracts/vacancies-api.md), [profiles](specs/003-profiles/contracts/profiles-api.md), [opportunities](specs/004-student-opportunities/contracts/opportunities-api.md), [CV](specs/006-cv/contracts/cv-api.md), [applications](specs/012-applications/contracts/applications-api.md).

| Area | Endpoints |
|---|---|
| Accounts | `POST /auth/register` · `/auth/resend-code` · `/auth/verify-email` · `/auth/token` · `/auth/sign-out` · `GET /auth/me` |
| Password reset | `POST /auth/password-reset/request` · `/verify` · `/confirm` |
| Catalog & skills | `GET /catalog` · `GET /skills?q=` |
| Profiles | `GET/POST/PUT /student/profile` · `GET/POST/PUT /company/profile` · `PUT /student/profile/visibility` · `POST /student/profile/visibility/notice` |
| Candidates (employer) | `GET /company/vacancies/{id}/candidates` · `GET /company/vacancies/{id}/candidates/{profile_id}` · `GET /company/vacancies/{id}/candidates/{profile_id}/cv` |
| Applications (student) | `POST /student/opportunities/{id}/application` · `GET /student/applications` · `POST /student/applications/{id}/withdraw` · `/undo-withdraw` |
| Applicants (employer) | `GET /company/vacancies/{id}/applicants` · `GET /company/vacancies/{id}/applicants/{application_id}` · `GET /company/vacancies/{id}/applicants/{application_id}/cv` · `PUT /company/vacancies/{id}/applicants/{application_id}/stage` |
| CV (student) | `GET/POST /student/cv` · `PUT/DELETE /student/cv/{id}` · `GET /student/cv/{id}/file` |
| Opportunities (student) | `GET /student/opportunities` (`q`, `type`, `format`, `city`, `field`, `sort`, `page`) · `GET /student/opportunities/{id}` |
| Vacancies (employer) | `GET /company/vacancies` · `POST /company/vacancies` · `GET/PUT/DELETE /company/vacancies/{id}` · `POST /company/vacancies/{id}/status` |

## Project structure

```text
src/                  FastAPI backend
├── auth/             sessions, email codes, throttling, password reset
├── users/            accounts and roles
├── vacancies/        vacancy model, lifecycle rules, deadlines, employer API
├── profiles/         student and company profiles
├── skills/ catalog/  shared skills vocabulary and fixed lists
tests/                pytest suites (auth, vacancies, profiles)
frontend/             Vite + React SPA
├── src/components/   UI kit, layout primitives, domain components (see design-system/)
├── src/features/     auth, company-vacancies, profiles (views, pages, hooks, API calls)
├── src/pages/        style guide and reference page templates
└── e2e/              Playwright + axe tests
design-system/        rules for every screen: tokens, components, patterns, templates
specs/                one folder per feature: spec, plan, contracts, ui-spec, tasks, QA report
.specify/ .claude/    SpecKit workflow, constitution and the design agents
```

## How features are built

Novio uses a spec-driven workflow ([SpecKit](https://github.com/github/spec-kit)) with a mandatory design step:
`specify → clarify → plan → design (prototype, reviewed and approved by the product owner) → tasks → implement → design QA`.
The visual style is defined once in [design-system/](design-system/README.md) and enforced by lint rules (no raw colours,
sizes or shadows outside the tokens), so every screen looks like it belongs to the same product. The principles are in
[.specify/memory/constitution.md](.specify/memory/constitution.md).

## Versioning

[Semantic Versioning](https://semver.org/): each delivered feature bumps the minor version while the product is
pre-1.0. Versions are tagged (`vX.Y.Z`) and described in [CHANGELOG.md](CHANGELOG.md).

## License

No license has been chosen yet; all rights are reserved until one is added.
