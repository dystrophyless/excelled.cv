# Career directions catalogue — v2

Status: directions approved by the owner (v1 content). Groups, kinds and the looking-for map were added with design v2
([proposal-ux.md](./proposal-ux.md) §5). This file is the readable source of the asset
`src/career/assets/catalogue.json` (`version: 2`).

Rules (spec FR-001, research R2):

- A student sees at most 3 directions; this list is what the AI chooses from.
- **Field**: the opportunity field the direction's openings live in. Several directions may share a field. Directions
  without a field have no opportunities on Novio yet (non-IT fields are a later feature).
- **Markers**: required skills that place an opening under the direction. Needed when several directions share a field
  (stack splits; roles inside "Other"). An opening is listed only when one of its **required** skills is a marker
  (aliases included); a nice-to-have marker never counts. Directions without markers list every opening of their field.
- **Generic skills never mark anything**: Git, GitHub, SQL, English, Russian, Kazakh, Excel, Microsoft Office, Jira,
  Linux, Docker, HTML, CSS, JavaScript, TypeScript, REST API, OOP, Algorithms, Communication, Teamwork.
- **Junior skills**: what an intern / junior in the direction is typically expected to know (internal reference for
  the AI prompt; not shown to the student).

## IT — 22 directions

| # | Direction | Field | Markers (aliases) | Junior skills | What people do |
|---|---|---|---|---|---|
| 1 | Backend developer · Python | Backend | Python, Django, FastAPI, Flask | Python, Django, FastAPI, PostgreSQL, REST API, Docker, Git, Linux | Build server logic and APIs in Python |
| 2 | Backend developer · Java | Backend | Java, Spring, Spring Boot | Java, Spring Boot, PostgreSQL, REST API, Maven, Docker, Git | Build server applications in Java for banks, telecom and large companies |
| 3 | Backend developer · PHP | Backend | PHP, Laravel, Symfony, Yii | PHP, Laravel, MySQL, REST API, Composer, Git | Build web back ends and online shops in PHP |
| 4 | Backend developer · Node.js | Backend | Node.js (NodeJS, Node), Express, NestJS | Node.js, Express, NestJS, TypeScript, PostgreSQL, MongoDB, REST API | Build APIs and real-time services in JavaScript |
| 5 | Backend developer · .NET | Backend | C#, .NET, ASP.NET (ASP.NET Core) | C#, ASP.NET Core, Entity Framework, MS SQL Server, REST API, Git | Build business systems in C# and .NET |
| 6 | Backend developer · Go | Backend | Go (Golang) | Go, PostgreSQL, gRPC, REST API, Docker, Git | Build fast network services and microservices in Go |
| 7 | Frontend developer · React | Frontend | React (React.js, ReactJS), Next.js, Redux | React, TypeScript, JavaScript, HTML, CSS, Redux, REST API | Build web interfaces with React |
| 8 | Frontend developer · Vue | Frontend | Vue (Vue.js, Vue 3, VueJS), Nuxt, Pinia | Vue, TypeScript, JavaScript, HTML, CSS, Pinia, REST API | Build web interfaces with Vue |
| 9 | Mobile developer · Flutter | Mobile | Flutter, Dart | Flutter, Dart, REST API, Firebase, Git | Build one app for iPhone and Android with Flutter |
| 10 | Mobile developer · Android | Mobile | Kotlin, Android (Android SDK), Jetpack Compose | Kotlin, Android SDK, Jetpack Compose, REST API, Git | Build native Android apps |
| 11 | Mobile developer · iOS | Mobile | Swift, SwiftUI, iOS, UIKit | Swift, SwiftUI, UIKit, REST API, Xcode, Git | Build native iPhone apps |
| 12 | Data analyst | Data analytics | — | SQL, Excel, Python, Power BI, Tableau, Statistics | Turn data into reports and dashboards that answer business questions |
| 13 | Data scientist / ML engineer | Data science | — | Python, Pandas, NumPy, scikit-learn, Statistics, Machine Learning, PyTorch | Build models that predict, classify and recommend |
| 14 | Data engineer | Data engineering | — | Python, SQL, Airflow, Spark, ETL, PostgreSQL, Docker | Build pipelines that collect, clean and store data |
| 15 | QA engineer · manual | QA | — | Manual Testing, Test Cases, Bug Reports, Postman, SQL, Jira | Test software by hand and report bugs before users find them |
| 16 | QA engineer · automation | QA | Selenium, Playwright, Cypress, Appium, Pytest, JUnit, TestNG | Python, Java, Selenium, Playwright, Pytest, Postman, CI/CD | Write automated tests that check software on every change |
| 17 | DevOps engineer | DevOps | — | Linux, Docker, Kubernetes, CI/CD, Bash, AWS, Terraform, Nginx | Keep apps running: servers, cloud, releases, monitoring |
| 18 | Security analyst | Security | — | Networking, Linux, Wireshark, SIEM, OWASP, Python | Find and stop attacks; protect systems and data |
| 19 | UI/UX designer | Design | — | Figma, Prototyping, User Research, Wireframing, Design Systems | Design screens and flows that are clear and easy to use |
| 20 | Product manager | Product | — | Product Discovery, User Research, Analytics, Jira, Roadmapping, A/B Testing | Decide what to build and why, with users and the team |
| 21 | Business analyst | Other | Business Analysis, BPMN, UML, Requirements Gathering | Business Analysis, BPMN, UML, Requirements Gathering, SQL, Confluence | Turn business needs into clear requirements for developers |
| 22 | IT support / system administrator | Other | Help Desk, Active Directory, Windows Server, Networking, System Administration | Windows Server, Active Directory, Networking, Help Desk, Linux | Keep computers, accounts and networks working for a company |

## Non-IT — 18 directions (no opportunity field yet)

| # | Direction | Family | Junior skills | What people do |
|---|---|---|---|---|
| 23 | Accountant / auditor | Finance | Accounting, IFRS, 1C, Excel, Tax Accounting, Financial Reporting | Keep a company's books and check that reports are correct |
| 24 | Financial analyst | Finance | Financial Modeling, Excel, Corporate Finance, Valuation, Power BI | Analyse money: budgets, forecasts and investment decisions |
| 25 | Economist | Finance | Econometrics, Statistics, Excel, Macroeconomics, Stata | Study markets and prices to advise companies and the state |
| 26 | Digital marketer | Marketing and sales | SMM, Google Ads, Meta Ads, SEO, Google Analytics, Copywriting | Bring customers online through ads, social media and search |
| 27 | Sales / business development | Marketing and sales | B2B Sales, CRM, Negotiation, Presentations, Cold Calling | Find clients and close deals |
| 28 | HR specialist / recruiter | People | Recruiting, Interviewing, HR Administration, Labor Law, Onboarding | Hire people and take care of them at work |
| 29 | Logistics / supply chain specialist | Operations | Logistics, Supply Chain Management, 1C, Excel, Procurement, Incoterms | Plan how goods are bought, stored and delivered |
| 30 | Project manager | Operations | Project Management, Scrum, Agile, Risk Management, Jira, MS Project | Lead a project to finish on time and within budget |
| 31 | Mechanical / industrial engineer | Engineering | AutoCAD, SolidWorks, Technical Drawing, Manufacturing Processes | Design machines and improve how factories work |
| 32 | Civil engineer | Engineering | AutoCAD, Revit, Structural Analysis, Construction Estimating | Design and supervise buildings, roads and bridges |
| 33 | Oil and gas engineer | Engineering | Petroleum Engineering, Reservoir Engineering, Drilling, Petrel | Find and produce oil and gas safely |
| 34 | Electrical / power engineer | Engineering | Electrical Engineering, AutoCAD Electrical, Power Systems, PLC | Design and maintain electrical and power systems |
| 35 | Teacher | Education | Lesson Planning, Classroom Management, Pedagogy, Assessment | Teach and help students learn |
| 36 | Physician / medical resident | Healthcare | Clinical Skills, Diagnostics, Patient Care, Medical Documentation | Diagnose and treat patients |
| 37 | Lawyer / legal counsel | Law | Contract Law, Legal Research, Legal Writing, Corporate Law | Advise on the law, draft contracts, protect a client's interests |
| 38 | Journalist / content editor | Media | Writing, Editing, Interviewing, Content Strategy, SEO | Find stories and write or edit texts for media and brands |
| 39 | Graphic designer | Creative | Adobe Photoshop, Adobe Illustrator, Branding, Typography, Figma | Create visual identities, posters and illustrations |
| 40 | Translator / interpreter | Languages | Translation, Interpreting, CAT Tools, Editing | Translate texts and speech between languages |

## Any-stack groups — 3 directions

A stack direction is returned only when a profile quote names one of its markers. Otherwise the server returns its
group (research R4). Groups have no markers, so their openings are the whole field.

| Id | Direction | Field | Stack directions in it |
|---|---|---|---|
| `backend` | Backend developer | Backend | 1–6 |
| `frontend` | Frontend developer | Frontend | 7–8 |
| `mobile` | Mobile developer | Mobile | 9–11 |

## Work kinds — the 12 tiles of the one question

| Id | Label · description | Directions |
|---|---|---|
| `build-software` | Write code · Websites, apps and the services behind them | 1–11 and the 3 groups |
| `design` | Design screens and visuals · App screens, logos, posters | 19, 39 |
| `data` | Work with data · Tables, charts, finding patterns in numbers | 12, 13, 14 |
| `quality` | Test software · Try apps and catch bugs before users do | 15, 16 |
| `systems` | Run computers and networks · Servers, cloud, office IT, security | 17, 18, 22 |
| `product` | Plan products and projects · Talk to users, write requirements, keep a team on schedule | 20, 21, 30 |
| `money` | Count and manage money · Accounting, budgets, investments, prices and markets | 23, 24, 25 |
| `customers` | Sell and promote · Ads, social media, finding clients | 26, 27 |
| `people` | Hire and teach people · Recruiting, teaching, helping newcomers | 28, 35 |
| `engineering` | Build and move real things · Machines, buildings, power, oil and gas, deliveries | 29, 31, 32, 33, 34 |
| `words` | Write, translate, draft contracts · Articles, translation, legal documents | 37, 38, 40 |
| `health` | Treat patients · Diagnose, treat and look after people | 36 |

Every direction is covered by exactly one kind. This is checked at import.

## Looking-for map (prefill only)

| 003 "looking for" fields | Kind |
|---|---|
| Backend, Frontend, Mobile | `build-software` |
| Data analytics, Data science, Data engineering | `data` |
| QA | `quality` |
| DevOps, Security | `systems` |
| Design | `design` |
| Product | `product` |
| Other | — |

The major is never used for prefill. The question is prefilled only when the map gives 1–3 kinds.
