from datetime import UTC, datetime

NOW = datetime(2026, 12, 7, 12, tzinfo=UTC)
ORIGINAL = b'%PDF-1.7\n% Invented training CV\n%%EOF'
REPLACEMENT = b'%PDF-1.7\n% Revised invented training CV\n%%EOF'


REQUIRED = ['Python', 'SQL', 'Airflow', 'Git', 'Docker', 'dbt']
NICE = ['Excel', 'Power BI', 'Linux', 'Spark', 'Terraform', 'Tableau']
NOT_AVAILABLE = b'{"detail":{"code":"candidate_not_available","message":"This candidate is not available."}}'


def url(vacancy_id):
    return f'/api/company/vacancies/{vacancy_id}/candidates'
