"""Handwritten, entirely fictional 011 postings and portfolio briefs. No ranking or database access."""

from dataclasses import dataclass
from datetime import date

from src.catalog.enums import City, ExperienceKind as K, VacancyField as F, VacancyType as T, WorkFormat as W


@dataclass(frozen=True)
class Posting:
    key: str
    title: str
    field: F
    city: City
    type: T
    format: W
    required: tuple[str, ...]
    nice: tuple[str, ...]
    description: str


POSTINGS = (
    Posting("analyst", "Junior Data Analyst", F.data_analytics, City.almaty, T.full_time, W.hybrid,
            ("Python", "SQL", "Excel", "Power BI", "Statistics"), ("Pandas", "Tableau", "Git", "Google Sheets"), """
About the team: Aspan Routeworks builds dispatch software for independent retailers. Our Almaty operations team uses delivery and refund data to decide when to add a courier shift or adjust a pickup window. You will work with an analyst and the dispatcher who owns the morning handover.

Tasks: Maintain the weekly on-time delivery report. Reconcile scan events with orders, investigate missing return events with support, and explain changes in the late-delivery rate by depot. Move a spreadsheet that currently takes an hour to update into a dashboard with a documented refresh and a short validation checklist.

Requirements: Show how you join imperfect tables in SQL, check a denominator, and explain a result without jargon. Bring a Python notebook and an example of a report you have built in Excel or Power BI. Coursework and capstones count.

Conditions: Full-time in Almaty, with two office days a week, a laptop, and a weekly review with the lead analyst. The interview uses a small invented orders dataset.
"""),
    Posting("backend", "Java Backend Intern", F.backend, City.astana, T.internship, W.hybrid,
            ("Java", "Spring Boot", "PostgreSQL"), ("REST", "Git"), """
About the team: The partner integration team in Astana maintains the service that accepts booking requests from neighborhood parcel counters. Two backend developers and a support engineer share responsibility for making sure a delayed retry never reserves a locker twice.

Tasks: Add an idempotency key to a sandbox reservation endpoint, write tests for expired reservations, and amend a migration so it keeps existing booking rows readable. Pair with support to turn two recurring error messages into actionable responses. Document the example requests in the team handbook.

Requirements: Show a small Java project with a Spring Boot endpoint and a PostgreSQL schema. Be ready to discuss transaction boundaries and one test that caught a real mistake in your code. A university project is fine.

Conditions: Paid twelve-week internship, twenty-four hours a week on a hybrid schedule. The mentor reviews pull requests every afternoon; exam weeks can be arranged in advance.
"""),
    Posting("frontend", "Junior Frontend Developer", F.frontend, City.almaty, T.full_time, W.hybrid,
            ("TypeScript", "React", "CSS"), ("Accessibility", "Figma"), """
About the team: The merchant tools team in Almaty builds a web console for shop staff who prepare dozens of parcels on a small tablet each afternoon. A designer, two engineers, and an operations coordinator work on the console together.

Tasks: Build a pickup schedule view from the existing API, including a usable empty state and recovery when a request fails. Improve keyboard navigation in the parcel filter and preserve the selected depot when the user follows a detail link and returns. Verify that long Kazakh and Russian strings wrap without hiding the primary action.

Requirements: Bring a React and TypeScript project with readable CSS. Explain how you handled a slow request and demonstrate a workflow that works with the keyboard alone. No commercial experience is required.

Conditions: Full-time hybrid role in Almaty, with pair programming twice a week and a device lab for tablet testing.
"""),
    Posting("mobile", "Android Engineering Intern", F.mobile, City.astana, T.internship, W.on_site,
            ("Kotlin", "Android", "Jetpack Compose"), ("Firebase", "Git"), """
About the team: Our courier app group in Astana maintains the Android screens that drivers use to scan parcels and confirm failed deliveries. The app must be predictable on older phones and when a basement pickup point loses its connection.

Tasks: Add a draft confirmation screen that survives a process restart. In the sandbox, reproduce a duplicate tap, preserve the scan in a local queue, and surface failed uploads without blocking the next stop. Record a short device test matrix and walk a dispatcher through the changes before handing them over.

Requirements: Show a Kotlin app with a Compose screen and explain what state is kept on the device. Experience debugging on a physical Android handset is more useful than a polished portfolio site.

Conditions: Paid three-month placement, on site in Astana. Test devices and a mentor are provided; hours can fit around a final semester timetable.
"""),
    Posting("pipelines", "Data Engineering Intern", F.data_engineering, City.almaty, T.internship, W.hybrid,
            ("Airflow", "dbt", "PostgreSQL"), ("Docker", "Bash"), """
About the team: The reporting infrastructure team in Almaty keeps daily order and depot tables ready for the people who plan delivery shifts. We have three engineers and a small shared warehouse; most incidents start with a partner changing a file unexpectedly.

Tasks: Add freshness and uniqueness checks to the daily depot model. Update an Airflow job to accept a dated backfill without changing yesterday's published counts. Build a small replay fixture for a supplier file with missing columns and write the steps an analyst should follow when a refresh is late.

Requirements: Show how you model a fact table in dbt, reason about a rerun, and use PostgreSQL to find duplicate rows. A reproducible class project is welcome.

Conditions: Paid hybrid internship in Almaty, thirty hours a week for one semester. Changes first run against a sandbox warehouse; senior engineers lead all incident response.
"""),
    Posting("forecast", "Demand Forecasting Research Assistant", F.data_science, City.astana, T.research, W.hybrid,
            ("Python", "scikit-learn", "R"), ("MLflow", "PyTorch"), """
About the team: Our planning group works with a small university lab in Astana on better weekly forecasts for parcel volume. The initial goal is to beat seasonal averages for depots with short histories, not to build an elaborate model for its own sake.

Tasks: Prepare time-based evaluation splits around holiday weeks, compare simple seasonal baselines to a tree model, and summarize which depots see larger errors after schedule changes. Record the data window and assumptions for each run so the planner can reproduce the comparison. Present one honest failure case in a short review.

Requirements: Bring a Python or R forecasting notebook and explain why random splitting can mislead on a time series. Familiarity with scikit-learn and basic evaluation metrics is expected.

Conditions: Four-month paid research placement, hybrid in Astana. The team provides synthetic training data and meets weekly with a faculty supervisor.
"""),
    Posting("qa", "QA Automation Intern", F.qa, City.almaty, T.internship, W.hybrid,
            ("Playwright", "Postman", "Test Design"), ("Jira", "Git"), """
About the team: The release quality group in Almaty checks the booking and merchant flows before every weekly release. You will work with a QA mentor, a developer, and a support specialist who collects unclear behavior from partner shops.

Tasks: Design cases for pickup windows that cross midnight. Add Playwright coverage for the route reschedule flow and build a small Postman collection for invalid booking requests. Triage intermittent test failures by checking test data and traces before filing a ticket. For each confirmed defect, write reproduction steps and describe the customer impact.

Requirements: Show a test suite you wrote, including a negative case, and explain the difference between an application defect and flaky test setup. Coursework or a student club project counts.

Conditions: Paid hybrid internship for twelve weeks in Almaty, with a fixed test environment and a mentor-led release review on Fridays.
"""),
    Posting("design", "Product Design Intern", F.design, City.almaty, T.internship, W.hybrid,
            ("Figma", "Prototyping", "User Research"), ("Accessibility", "Design Systems"), """
About the team: The merchant experience group in Almaty designs pickup and returns flows for shop staff who rarely have time to read an instruction manual. A product designer and a field researcher work with engineers from the merchant tools team.

Tasks: Map the current handoff for a wrongly labeled parcel, interview shop staff with a researcher present, and prototype a clearer correction flow. Test the prototype on a tablet with realistic labels and compare task completion before and after the revision. Write a short handoff describing what should happen when a label cannot be found.

Requirements: Share a Figma case study that shows an early draft, a research observation, and the decision it changed. We value accessibility reasoning and interaction details over polished marketing screens.

Conditions: Paid hybrid internship in Almaty, three or four days a week. The design lead runs a weekly critique and joins field visits.
"""),
    Posting("platform", "Platform Engineering Intern", F.devops, City.astana, T.internship, W.hybrid,
            ("Linux", "Docker", "GitHub Actions"), ("Terraform", "Prometheus"), """
About the team: The platform group in Astana maintains development and staging infrastructure for the dispatch products. Our focus this semester is repeatable test environments so engineers can investigate late scans without requesting production access.

Tasks: Update a staging build to use a pinned Docker image, add a smoke check to GitHub Actions, and write a recovery note that another intern can run without asking for context. Help reproduce noisy alerts from short staging restarts and propose a dashboard that separates deploy activity from a sustained failure.

Requirements: Be comfortable reading Linux logs and explaining how a container gets its configuration. Bring a class or personal project with a repeatable build and at least one check in CI.

Conditions: Paid internship for one semester, hybrid in Astana. No production credentials or on-call duties; a platform engineer signs off on every deployment.
"""),
    Posting("product", "Merchant Product Intern", F.product, City.astana, T.internship, W.hybrid,
            ("Product Analytics", "User Research", "Jira"), ("Amplitude", "Miro"), """
About the team: Our merchant onboarding group in Astana works with independent shops that are adding parcel pickup to their counter service. The team mixes product, design, support, and partner operations rather than passing all merchant questions straight to engineering.

Tasks: Review where invited shops stop during onboarding, organize support notes into themes, and shadow two setup calls. Define a measurable activation event with the analyst, then prepare a small test of a shorter instruction sheet. Turn the results into a recommendation with caveats and a backlog item that an engineer can estimate.

Requirements: Bring a case study that combines user feedback and a clear metric, even if it was for a student project. Explain how you would tell whether a change helped a small cohort.

Conditions: Paid fifteen-week internship, hybrid in Astana. The product manager mentors you and attends all partner calls.
"""),
)

OTHER_POSTING = Posting("other-owner", "Route Planning Data Intern", F.data_analytics, City.astana, T.internship,
                        W.on_site, ("SQL", "Excel"), ("Google Sheets",), """
About the team: Sarybel Fieldmaps prepares route summaries for small greenhouse suppliers. Our three-person planning team in Astana helps drivers coordinate morning collection windows with packing crews who work outside the city.

Tasks: Consolidate sample pickup sheets into a weekly table with consistent site names, then audit missed collections with the planner. Build a short Excel workbook comparing planned and actual collection times by route. Write a plain-language note on how you handled duplicates and how the next intern can reproduce the report.

Requirements: Be comfortable with SQL joins, spreadsheet filters, and basic date calculations. A class project that explains what changed after cleaning a dataset is enough experience.

Conditions: Paid ten-week placement on site in Astana, twenty hours a week. The planner reviews your work every Wednesday and provides anonymized training tables and a laptop.
""")


@dataclass(frozen=True)
class Experience:
    """One invented work-experience entry (015); months are first days, end None means present."""

    role: str
    organisation: str
    kind: K
    start: date
    end: date | None
    description: str | None = None


@dataclass(frozen=True)
class Portfolio:
    slug: str
    name: str
    interest: str
    first: tuple[str, str]
    second: tuple[str, str]
    skills: tuple[str, ...]
    field: F = F.data_analytics
    experience: tuple[Experience, ...] = ()


# The first 19 analytics portfolios have >38%; the next two have 38% and share an edit timestamp.
# The five after the tie include exactly 25%. Last come the five exclusions (24%, hidden, untold twice, no skills).
PORTFOLIOS = (
    Portfolio("aruzhan-imer", "Aruzhan Imer", "I want to build reports that an operations team can use during a shift handover.",
              ("Parcel handover dashboard", "Joined 18,400 mock order and scan rows, resolved repeated scans and published on-time rates by depot in Power BI."),
              ("Returns audit", "Reconciled disputed returns in Excel against a SQL extract and wrote a checklist for explaining unmatched records."),
              ("Python", "SQL", "Excel", "Power BI", "Statistics", "Pandas", "Git", "Google Sheets"),
              experience=(
                  Experience("Reporting intern", "Northwind Parcel Demo Ltd", K.internship, date(2026, 6, 1), date(2026, 8, 1),
                             "Prepared the weekly depot on-time summary in Excel.\nChecked scan counts against the shift log before each handover."),
              )),
    Portfolio("dias-tolen", "Dias Tolen", "I like figuring out why two apparently identical metrics tell different stories.",
              ("Bike station downtime", "Grouped 8,100 fictional trip records by station, checked outliers against simulated weather and charted confidence intervals in Tableau."),
              ("Parts queue report", "Prototyped a tracker in Google Sheets and built a Power BI page separating missing maintenance logs from overdue work."),
              ("Python", "SQL", "Excel", "Power BI", "Statistics", "Pandas", "Tableau", "Git", "Google Sheets")),
    Portfolio("mira-saim", "Mira Saim", "I am interested in what makes a dashboard useful to people who do not work with data.",
              ("Campus library usage", "Compared visits to study-room reservations and documented the difference between bookings and people served."),
              ("Workshop attendance", "Added Tableau filters for cohort and week, with a note on missing check-ins."),
              ("SQL", "Statistics", "Excel", "Tableau", "Google Sheets")),
    Portfolio("nurlan-beket", "Nurlan Beket", "I am looking for my first analyst role with regular feedback on my work.",
              ("Canteen stock variance", "Joined sample delivery and point-of-sale tables to locate ingredients with large recurring count differences."),
              ("Lunch rush tracker", "Built an hourly Power BI view with a separate flag for days when the till was offline."),
              ("Python", "SQL", "Excel", "Power BI", "Pandas")),
    Portfolio("aidana-moldir", "Aidana Moldir", "I enjoy translating a vague question into a metric that can actually be checked.",
              ("Scholarship funnel", "Used synthetic admissions records to compare completion rates across stages and validated the counts manually."),
              ("Study group survey", "Calculated confidence intervals from 140 fictional responses and wrote a note on response bias."),
              ("Python", "SQL", "Statistics", "Pandas", "Git")),
    Portfolio("ramil-esin", "Ramil Esin", "I want to work with inventory and order data after graduation.",
              ("Spare parts ageing", "Built a SQL age-bucket report for 900 sample parts and separated out stock with no receipt date."),
              ("Warehouse walk-through", "Designed an Excel model that estimates walking time under two alternative shelf layouts."),
              ("SQL", "Excel", "Power BI", "Google Sheets")),
    Portfolio("saule-orin", "Saule Orin", "My preferred projects combine data checks with a briefing for the people making decisions.",
              ("Clinic appointment gaps", "Cleaned synthetic schedules and compared cancellations by time band without using patient details."),
              ("Reminder timing study", "Used Python to simulate appointment reminders and report uncertainty on the estimated change."),
              ("Python", "Excel", "Statistics", "Pandas", "Tableau")),
    Portfolio("ilyas-darhan", "Ilyas Darhan", "I like calendar-based reports where the same question can be asked every week.",
              ("Forage delivery calendar", "Built an Excel tracker for a simulated co-op and separated late pickups from calendar mistakes."),
              ("Cold room checks", "Used SQL to identify missing daily readings and visualized the gaps in Power BI."),
              ("SQL", "Excel", "Power BI", "Git")),
    Portfolio("zara-orsen", "Zara Orsen", "I am interested in measuring how well community services reach different neighborhoods.",
              ("Mobile library coverage", "Mapped stops from an invented route timetable and compared weekly service gaps by neighborhood."),
              ("Volunteer shift summary", "Built a Tableau dashboard showing fill rates and documented the treatment of abandoned sign-ups."),
              ("Python", "SQL", "Statistics", "Tableau")),
    Portfolio("asil-narek", "Asil Narek", "I like to make spreadsheet work easier to hand off.",
              ("Stationery purchasing workbook", "Made an Excel stock workbook with versioned sources and a separate reconciliation tab."),
              ("Price history snapshots", "Joined example invoices in SQL and flagged contradictory unit sizes before charting prices."),
              ("SQL", "Excel", "Statistics", "Google Sheets")),
    Portfolio("dana-olkei", "Dana Olkei", "I want to work on data quality in a small product team.",
              ("Parcel label checks", "Created rules for empty and duplicate package IDs in a mock export and counted failures per rule."),
              ("Depot exception report", "Built a Power BI view for repeat failures and compared its totals with a manual sample."),
              ("Python", "SQL", "Power BI", "Git")),
    Portfolio("zhan-taral", "Zhan Taral", "I am interested in how transport timetables affect waiting times.",
              ("Bus arrival study", "Computed median and worst-decile waits on a simulated route during term and exam weeks."),
              ("Transfer windows", "Summarized missed connections in Excel and checked them against hand-calculated examples."),
              ("Python", "Excel", "Statistics", "Pandas")),
    Portfolio("aliya-serem", "Aliya Serem", "I enjoy asking what kind of data would change a recommendation.",
              ("Student market demand", "Compared stall sales by weather and date from fictional receipts without combining incomparable periods."),
              ("Equipment sign-outs", "Used SQL to track unreturned lab equipment, then charted the outstanding balance by week in Tableau."),
              ("SQL", "Excel", "Statistics", "Tableau")),
    Portfolio("erlan-korei", "Erlan Korei", "I would like an analyst placement with some contact with field staff.",
              ("Repair desk snapshot", "Built a Power BI dashboard from a synthetic repair timeline and checked dates against job notes."),
              ("Seasonal route recap", "Used SQL to compare service times across two depot zones and documented missing deliveries."),
              ("SQL", "Power BI", "Git")),
    Portfolio("malika-nesip", "Malika Nesip", "I want to learn how an analyst designs checks before publishing a weekly report.",
              ("Film club ticket renewals", "Explained repeated buyer IDs and tabulated renewals by membership cohort in Excel."),
              ("Evening session occupancy", "Plotted seat counts and waitlists with separate denominators for online and walk-in events."),
              ("Excel", "Statistics", "Google Sheets", "Tableau")),
    Portfolio("temir-arken", "Temir Arken", "I am interested in automation that leaves a clear audit trail.",
              ("Heating sensor audit", "Flagged improbable readings in a simulated telemetry file and checked them against a known clock offset."),
              ("Device replacement log", "Prepared an Excel repair register and wrote a repeatable summary of switches per month."),
              ("Python", "Excel", "Pandas", "Git")),
    Portfolio("lina-kasym", "Lina Kasym", "I like making a report readable without hiding its assumptions.",
              ("Museum desk counts", "Joined weekly ticket scans to session capacity in SQL and compared results with desk estimates."),
              ("Visitor group notes", "Used Google Sheets to review unusual days and label the holiday schedule corrections."),
              ("SQL", "Excel", "Google Sheets")),
    Portfolio("samir-zhans", "Samir Zhans", "I am looking for a junior analyst role that gives me room to improve my SQL.",
              ("Shared lab capacity", "Used sample reservations to chart laboratory room occupancy and find hours with a queue."),
              ("Tool checkout errors", "Built a Power BI report on overdue items with filters for return location and borrowing period."),
              ("SQL", "Power BI", "Google Sheets")),
    Portfolio("adil-norts", "Adil Norts", "My best coursework involves making decisions with incomplete records.",
              ("Class shuttle reliability", "Calculated a wait-time distribution in Python and checked that a timestamp gap did not count as a delay."),
              ("Exam room allocation", "Used Tableau to compare day and evening utilization on a simulated allocation list."),
              ("Python", "Statistics", "Tableau")),
    Portfolio("tie-kamila", "Kamila Sharyn", "I want to practice maintaining reports as well as building them.",
              ("Transit pass ledger", "Joined invented card reloads and rides in SQL, then checked a disputed balance with a short Python script."),
              ("Stop-level load report", "Used route and stop identifiers to check which runs had no boarding records."),
              ("Python", "SQL")),
    Portfolio("tie-arman", "Arman Tulek", "I prefer work where a report ends with a question the team can act on.",
              ("Cafeteria ordering study", "Aggregated mock meal orders in SQL and summarized the busiest half-hours in Python."),
              ("Menu pilot recap", "Compared waste counts across two sample weeks and annotated the effect of a class cancellation."),
              ("Python", "SQL")),
    Portfolio("fit-25", "Amina Barys", "I am transitioning from survey work into data analytics and looking for an internship.",
              ("Language club survey", "Cleaned 190 invented response rows with Pandas, kept the notebook in Git and tracked corrections in Google Sheets."),
              ("Meeting time poll", "Summarized preferences for students with evening class blocks and shared a reusable spreadsheet."),
              ("Pandas", "Git", "Google Sheets"),
              experience=(
                  Experience("Survey interviewer", "Example Field Research Studio", K.part_time, date(2025, 9, 1), None,
                             "Ran 15-minute street interviews and entered each answer sheet the same day.\nFlagged unclear answers for the supervisor."),
                  Experience("Event volunteer", "Sample City Book Fair", K.volunteering, date(2025, 4, 1), date(2025, 4, 1)),
              )),
    Portfolio("askar-kulen", "Askar Kulen", "Most of my experience is with small reporting workbooks.",
              ("Computer room ledger", "Used Excel to compare sample booking records against a sign-in sheet and flagged repeated no-shows."),
              ("Peer tutor register", "Set up a Google Sheets table with a term filter and a check for mismatched session lengths."),
              ("Excel", "Google Sheets"),
              experience=(
                  Experience("Barista", "Demo Corner Cafe", K.part_time, date(2025, 2, 1), date(2026, 5, 1),
                             "Served up to 120 guests per shift and counted the till at closing."),
              )),
    Portfolio("adina-tas", "Adina Tas", "I like collecting messy records and making them usable by others.",
              ("Archive inventory", "Used SQL to find missing shelf codes across three invented accession tables."),
              ("Reading room traffic", "Used Tableau to mark peak weeks and included days when front-desk records were not collected."),
              ("SQL", "Tableau")),
    Portfolio("tair-merei", "Tair Merei", "I want to get better at investigating small repeated reporting errors.",
              ("Volunteer food basket runs", "Built a Python script to standardize pickup names and tracked edits to the map in Git."),
              ("Packing count recap", "Compared planned and actual counts by box type and annotated a day when the source file was incomplete."),
              ("Python", "Git")),
    Portfolio("no-cv", "Indira Talsyn", "I am looking for a first internship and keep a portfolio rather than a CV for now.",
              ("Student printing volumes", "Charted weekly printer use in Power BI and noted print counts missing from old log files."),
              ("Stationery shelf checklist", "Used Google Sheets and Git to track changes to the sample price list and tidy unit descriptions."),
              ("Power BI", "Google Sheets", "Git")),
    Portfolio("fit-24", "Damir Nesen", "I am starting with small automation tasks and want to learn analytics.",
              ("Weather log cleanup", "Used Python to parse station labels and flag duplicate readings before making a summary."),
              ("Class equipment receipts", "Wrote a simple script to compare serial numbers on an inventory list with sample receipt files."),
              ("Python",)),
    Portfolio("hidden", "Dinara Azem", "I am interested in last-mile bottlenecks and have been building a small portfolio independently.",
              ("Locker utilization study", "Cleaned invented locker scans and reported occupancy by branch and hour in Power BI."),
              ("Overflow triage", "Joined reservation and return examples in SQL and reviewed false alarms against a hand-labelled sample."),
              ("Python", "SQL", "Power BI", "Statistics", "Pandas")),
    Portfolio("untold-ok", "Nuray Tumar", "I am happiest making analyses someone else can reproduce.",
              ("Campus pass renewals", "Compared renewal totals by cohort with SQL and kept a written explanation of lost records."),
              ("Help desk channels", "Built a Power BI summary for a fictional student service desk and validated daily totals in Excel."),
              ("SQL", "Excel", "Power BI", "Git")),
    Portfolio("untold-hide", "Serik Altau", "I want to work in operations and particularly enjoy investigating exceptions.",
              ("Route volume model", "Compared pickup loads by simulated route in Python, using a separate flag for missing depot scans."),
              ("Courier shift sheets", "Built an Excel workbook from mock rosters and checked for double-booked drivers with SQL."),
              ("Python", "SQL", "Excel", "Pandas")),
    Portfolio("no-skills", "Zere Naim", "I have finished two introductory labs but have not filled out my saved skills yet.",
              ("Lecture check-ins", "Grouped sample attendance sheets into weekly summaries and documented how repeat entries were handled."),
              ("Book swap totals", "Reconciled printed lending forms with the class register and listed the most common errors."),
              ()),
    Portfolio("azamat-teleu", "Azamat Teleu", "I want to build reliable service endpoints where retrying is safe.",
              ("Lab locker reservation API", "Added client-generated idempotency keys to a Spring Boot reservation endpoint and tested two concurrent retries against PostgreSQL."),
              ("Library loan migrations", "Wrote a reversible schema change in a group project and kept expired loans available to readers of the old API."),
              ("Java", "Spring Boot", "PostgreSQL", "REST", "Git"), F.backend),
    Portfolio("aisulu-kezen", "Aisulu Kezen", "I like frontend work on tools people use repeatedly under time pressure.",
              ("Workshop schedule console", "Built a responsive React schedule with typed API responses, keyboard filters and retry when timetable data failed to load."),
              ("Accessible campus map list", "Used CSS to test long Kazakh labels at tablet width and sent a focus-order fix to the course team."),
              ("TypeScript", "React", "CSS", "Accessibility", "Figma"), F.frontend),
    Portfolio("ulan-aitar", "Ulan Aitar", "I want to make Android workflows usable even on an unreliable network.",
              ("Offline greenhouse rounds", "Kept inspection entries in a local queue, restored Compose form state after a restart and retried sync when coverage returned."),
              ("Campus parcel scanner", "Added a Kotlin guard for double scans and compared behavior using two test phones."),
              ("Kotlin", "Android", "Jetpack Compose", "Firebase", "Git"), F.mobile),
    Portfolio("meruert-talin", "Meruert Talin", "I enjoy making batch pipelines safe to rerun and simple to hand off.",
              ("Timetable warehouse", "Built an Airflow backfill job and dbt freshness checks for PostgreSQL fact tables fed by changing sample timetables."),
              ("Supplier replay lab", "Packaged a batch feed in Docker and replayed one week without inserting duplicate records."),
              ("Airflow", "dbt", "PostgreSQL", "Docker", "Bash"), F.data_engineering),
    Portfolio("ansar-oren", "Ansar Oren", "I am researching interpretable short-horizon forecasts for irregular time series.",
              ("Market delivery forecast", "Compared seasonal baselines to scikit-learn regressors with holiday-aware splits and documented which simulated sites did worse."),
              ("Forecast reproducibility lab", "Tracked date windows in MLflow and compared Python results with an R baseline for every fold."),
              ("Python", "scikit-learn", "R", "MLflow", "PyTorch"), F.data_science),
    Portfolio("saniya-kerem", "Saniya Kerem", "I like test work that catches real workflow failures rather than checking page labels.",
              ("Courier sandbox flow tests", "Tested time windows crossing midnight in Playwright, fixed unstable test setup and attached traces to Jira reports."),
              ("Workshop booking API cases", "Built a Postman collection covering rejected dates and duplicate submissions for a class project."),
              ("Playwright", "Postman", "Test Design", "Jira", "Git"), F.qa),
    Portfolio("aigerim-nural", "Aigerim Nural", "I want to design service workflows with the people who use them at a counter.",
              ("Student print counter prototype", "Interviewed staff for a design studio project, prototyped a wrong-ticket correction in Figma and iterated after tablet tests."),
              ("Accessible tool lending", "Tested a clickable return flow and documented the fallback when the loan number could not be found."),
              ("Figma", "Prototyping", "User Research", "Accessibility", "Design Systems"), F.design),
    Portfolio("bekzat-aiman", "Bekzat Aiman", "I want to help teams build staging environments that are easy to reproduce.",
              ("Staging deploy lab", "Pinned Docker images, added Linux smoke checks to GitHub Actions and collected startup failures on a Prometheus dashboard."),
              ("Rollback drill", "Rebuilt a class team's service from Terraform definitions and wrote a rollback runbook another student followed."),
              ("Linux", "Docker", "GitHub Actions", "Terraform", "Prometheus"), F.devops),
    Portfolio("madina-shert", "Madina Shert", "I enjoy testing small onboarding improvements before a team builds large changes.",
              ("Student seller onboarding", "Paired interviews with an Amplitude funnel, defined an activation event and tested a shorter setup guide with an invented merchant cohort."),
              ("Club materials ordering", "Mapped sources of drop-off in Miro and gave the student developer two Jira items with acceptance notes."),
              ("Product Analytics", "User Research", "Jira", "Amplitude", "Miro"), F.product),
)
