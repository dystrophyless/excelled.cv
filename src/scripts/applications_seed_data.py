"""Invented applications for the 012 walkthrough and performance fixture."""

from src.catalog.enums import City

UNIVERSITIES = {
    City.almaty: ("Saryozek Institute of Applied Studies", "Kokterek Polytechnic College",
                  "Jelarka University of Systems", "Tumar Valley School of Computing"),
    City.astana: ("Taldaryn Technical University", "Aqshyn School of Informatics", "Ornek Planning Institute"),
}

SCENARIO_STUDENTS = {
    "apply": "Amina Tureli",
    "double-send": "Timur Karel",
    "interview-to-withdraw": "Dana Orbek",
    "cv-replaced": "Mira Serev",
    "reapplied": "Arman Naret",
    "email-stages": "Leila Toren",
    "email-reject": "Asel Oreni",
    "stale-change": "Samat Turen",
    "paused-applicant": "Jasmin Sorel",
    "closed-applicant": "Daniyar Sapen",
    "withdrawn-only": "Alina Isarel",
}

# Reserve exact identities so a user who happens to use the fixture's email domain is not deleted.
FIRST_NAMES = ("Aida", "Aigul", "Aiman", "Aisara", "Alina", "Amir", "Anara", "Aral", "Asel", "Aya",
               "Banu", "Dalen", "Dana", "Daria", "Dias", "Emina", "Ilyas", "Irina", "Jasmin", "Kamil",
               "Lina", "Madina", "Marat", "Meri", "Nura")
LAST_NAMES = ("Akseli", "Arvani", "Bekari", "Dalanov", "Ermadi", "Isarel", "Jorani", "Karel", "Marenov", "Naret",
              "Oreni", "Pavren", "Raveli", "Sapen", "Serev", "Talimov", "Toren", "Ulkeni", "Varlen", "Zarkei")
PIPELINE_STUDENTS = {f"pipeline-{i + 1:02d}": f"{first} Yeldar" for i, first in enumerate(FIRST_NAMES[:24])}
LOAD_STUDENTS = {f"load-{i + 1:03d}": f"{first} {last}"
                 for i, (first, last) in enumerate((first, last) for first in FIRST_NAMES for last in LAST_NAMES)}

NOTES = (
    "At a campus equipment desk, I turned a sign-out sheet into a weekly count of late returns. The hardest part was "
    "deciding when a second scan was a new loan rather than a duplicate. I'd like to bring that habit of checking the "
    "source records before changing a dashboard to your delivery reporting.",
    "I put together a small SQL report for a student-run repair desk. We initially counted reopened tickets as new "
    "repairs, so I wrote a reconciliation query and sat with the intake volunteers to check the tricky cases. "
    "I would enjoy doing that kind of work with a dispatch team.",
    "My capstone compared scheduled pickups with actual handovers using fictional parcel data. I kept a separate "
    "category for orders that had no scan, because calling them all late hid the real issue. I'd be happy to walk "
    "through the notebook and show how I checked the weekly totals.",
    "I used Power BI to report which study rooms went unused even though they were booked. The report got more useful "
    "once I added a simple refresh checklist and asked the front-desk team what they could act on. "
    "I'm looking for a role where I can keep working that closely with the people using the numbers.",
    "For a coursework project I joined a mock returns export to its original orders and found that one depot used an "
    "older code for exchanges. Rather than relabeling everything in Excel, I documented the mapping in SQL and checked "
    "it with a sample. I'd like to learn how your team handles that sort of change in a live report.",
    "I helped a volunteer coordinator understand why her weekly inventory totals kept shifting. It turned out that photos "
    "of the same delivery were being entered twice, and our dates also crossed a reporting cutoff. I wrote down the "
    "exceptions and left her a workbook she could refresh without me.",
    "Our class built a route dashboard, and I took responsibility for checking the denominator behind the on-time rate. "
    "We had accidentally included canceled stops in one tab but not the others. I enjoyed tracking down the difference "
    "and explaining the fix to people who hadn't seen the SQL.",
    "I used Python and a spreadsheet to check when an evening help desk needed a second person on duty. One large "
    "event had skewed the average, so I showed the quiet weeks separately and included a note about the outlier. "
    "That is the kind of small, useful analysis I'd like to do on your team.",
    "I recently rebuilt a dashboard for a practice dataset with two years of order history. My first version worked but "
    "was difficult for someone else to update, so I split the cleanup into repeatable steps and added checks for missing "
    "weeks. I can share both versions and talk through what I changed.",
    "I worked on a capstone about seeing delays before the end of a shift. We tested a few alerts on sample dispatch "
    "records and cut the ones that fired for normal activity. I'd be interested in learning which warning signs the "
    "ops team actually checks each morning and making the underlying report easier to trust.",
    "I built an Excel tracker for donated books and used a SQL extract to verify that the same box wasn't being counted "
    "at both pickup and arrival. The useful part was leaving a short explanation of what the numbers didn't cover. "
    "I'd like to build that kind of handover report in my first analyst role.",
    "I compared two methods for reconciling purchase and delivery records using a mock parts catalogue. I kept a log of "
    "the cases that only one method could match, and that helped our group spot a unit conversion mistake. "
    "I am happy to show the reconciliation instead of just presenting the final chart.",
)

REAPPLY_NOTE = (
    "I withdrew my first application when my exam timetable changed. The dates have been confirmed now, and I can make "
    "the two office days listed in the posting. I also added a short walkthrough of my order reconciliation notebook "
    "so you can see how I flagged missing scans without folding them into the late-delivery figures."
)
INTERVIEWS = (
    ("Aspan Routeworks office, reception desk on level 2",
     "Please tell reception you are meeting the operations reporting team. Bring one dashboard or workbook that you can "
     "talk through in ten minutes. We will share a small practice file, so you do not need to prepare slides."),
    ("https://meet.example/asp-routeworks/reporting-intro",
     "We'll spend the first half getting to know your project and the rest checking a few parcel records together. "
     "Please join a couple of minutes early if you want to test screen sharing. A notebook or spreadsheet is equally fine."),
)
