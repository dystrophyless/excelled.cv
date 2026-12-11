from datetime import UTC, datetime

NOW = datetime(2026, 12, 7, 12, tzinfo=UTC)
ORIGINAL = b'%PDF-1.7\n% Invented training CV\n%%EOF'
REPLACEMENT = b'%PDF-1.7\n% Revised invented training CV\n%%EOF'


REQUIRED = ['Python', 'SQL', 'Airflow', 'Git', 'Docker', 'dbt']
NICE = ['Excel', 'Power BI', 'Linux', 'Spark', 'Terraform', 'Tableau']
NOT_AVAILABLE = b'{"detail":{"code":"candidate_not_available","message":"This candidate is not available."}}'


def url(vacancy_id):
    return f'/api/company/vacancies/{vacancy_id}/candidates'


def invented_experience():
    """Three invented entries saved in an order that differs from the canonical one (015 R2)."""
    from datetime import date

    from src.catalog.enums import ExperienceKind
    from src.profiles.models import StudentExperience

    return [
        StudentExperience(position=0, role='Library volunteer', organisation='Riverside Library',
                          kind=ExperienceKind.volunteering, start_month=date(2024, 9, 1), end_month=date(2025, 5, 1),
                          description='Sorted donated books.'),
        StudentExperience(position=1, role='QA intern', organisation='Brightline Soft', kind=ExperienceKind.internship,
                          start_month=date(2026, 6, 1), end_month=None, description='Wrote test cases for a booking app.'),
        StudentExperience(position=2, role='Freelance designer', organisation='Self-employed',
                          kind=ExperienceKind.freelance, start_month=date(2025, 6, 1), end_month=date(2025, 8, 1),
                          description=None),
    ]


EXPERIENCE_JSON = [
    {'role': 'QA intern', 'organisation': 'Brightline Soft', 'kind': 'internship', 'start': '2026-06', 'end': None,
     'description': 'Wrote test cases for a booking app.'},
    {'role': 'Freelance designer', 'organisation': 'Self-employed', 'kind': 'freelance', 'start': '2025-06',
     'end': '2025-08', 'description': None},
    {'role': 'Library volunteer', 'organisation': 'Riverside Library', 'kind': 'volunteering', 'start': '2024-09',
     'end': '2025-05', 'description': 'Sorted donated books.'},
]
