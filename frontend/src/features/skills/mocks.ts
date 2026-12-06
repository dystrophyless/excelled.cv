import type { SkillsAnalysis, SkillsCv } from "./model";

/* Mock data for the 007-cv-skills prototype (invented people and skills). "Today" is 25 Nov 2026, 14:20 (UTC+5). */

export const SKILLS_CV: SkillsCv = { id: "cv-1", fileName: "Maya_Akhmetova_CV.pdf", sizeBytes: 482 * 1024, uploadedAt: "2026-11-25" };

export const SAVED: string[] = ["Python", "FastAPI", "SQL", "Git", "PostgreSQL", "Linux"];
export const SAVED_FEW: string[] = ["Python", "SQL", "Git"];

export const SAVED_LONG: string[] = [
  "Python", "Large language model fine-tuning", "Natural language processing in Kazakh", "Distributed systems reliability",
  "Машинное обучение", "SQL", "Git", "Test-driven development", "Continuous integration and delivery",
];

/** 30 real names; SAVED_MAX continues them to the limit. */
const SAVED_BASE: string[] = [
  "Python", "FastAPI", "Django", "Flask", "SQL", "PostgreSQL", "Redis", "Docker", "Kubernetes", "Git",
  "Linux", "Bash", "REST APIs", "GraphQL", "Celery", "RabbitMQ", "Pandas", "NumPy", "Scikit-learn", "Jupyter",
  "Data analysis", "Statistics", "Unit testing", "pytest", "CI/CD", "GitHub Actions", "Agile", "Scrum", "Technical writing", "Public speaking",
];

/** Generated names "Skill 31" … up to `total`, after the given list. */
const filled = (base: string[], total: number): string[] => [
  ...base, ...Array.from({ length: total - base.length }, (_, i) => `Skill ${base.length + i + 1}`),
];

/** Exactly 100: the limit. */
export const SAVED_MAX: string[] = filled(SAVED_BASE, 100);

/** Found in the CV; none of them is in SAVED. */
export const SUGGESTED: string[] = [
  "Docker", "Redis", "Django", "REST APIs", "Pandas", "Data analysis", "Unit testing", "Celery", "Jupyter", "Scikit-learn", "Agile", "GitHub Actions",
];

/** A second analysis finds a different set (the prototype alternates). */
export const SUGGESTED_NEXT: string[] = ["Docker", "Kubernetes", "NumPy", "Statistics", "Scrum", "Bash", "GraphQL", "pytest"];

/** More suggestions than free places when SAVED_NEAR_FULL is saved (94 + 14 > 100). */
export const SUGGESTED_MANY: string[] = [
  "CI/CD", "GitHub Actions", "Agile", "Scrum", "Technical writing", "Public speaking", "MySQL", "MongoDB", "Terraform", "Airflow", "Spark",
  "Tableau", "Matplotlib", "Selenium",
];
/** 94 saved, none of them in SUGGESTED_MANY: room for 6. */
export const SAVED_NEAR_FULL: string[] = filled(SAVED_BASE.filter((x) => !SUGGESTED_MANY.includes(x)), 94);

/** 30 long names (30 to 40 characters), continued to 100: the list scrolls inside its card. */
const LONG_BASE: string[] = [
  "Distributed systems reliability", "Large language model fine-tuning", "Natural language processing in Kazakh", "Test-driven development practice",
  "Continuous integration and delivery", "Relational database schema design", "Data pipeline orchestration", "Cloud infrastructure cost control",
  "Machine learning model evaluation", "REST and GraphQL API design", "Container orchestration with Kubernetes", "Technical documentation writing",
  "Statistical hypothesis testing", "Exploratory data analysis", "Time series forecasting methods", "Message queue based architectures",
  "Code review and pair programming", "Performance profiling and tuning", "Secure authentication and sessions", "Event driven microservices",
  "Feature engineering for tabular data", "Dashboard design for analytics", "Browser automation testing", "Agile sprint planning and retrospectives",
  "Unix shell scripting and tooling", "Version control branching strategies", "Observability, logging and tracing", "Асинхронное программирование на Python",
  "Анализ требований и документация", "Public speaking and presentations",
];
export const SAVED_MAX_LONG: string[] = [
  ...LONG_BASE, ...Array.from({ length: 100 - LONG_BASE.length }, (_, i) => `Long skill name for the scroll check ${LONG_BASE.length + i + 1}`),
];

/** 28 suggestions: more than the panel shows at once (it scrolls inside). */
export const SUGGESTED_LOTS: string[] = [
  "Docker", "Redis", "Django", "REST APIs", "Pandas", "Data analysis", "Unit testing", "Celery", "Jupyter", "Scikit-learn", "Agile", "GitHub Actions",
  "Kubernetes", "NumPy", "Statistics", "Scrum", "Bash", "GraphQL", "pytest", "MySQL", "MongoDB", "Terraform", "Airflow", "Spark", "Tableau",
  "Matplotlib", "Selenium", "Technical writing",
];

/** 50 suggestions, the most one analysis gives, short and long names mixed. */
export const SUGGESTED_50: string[] = [
  ...SUGGESTED_LOTS,
  "Kafka", "Elasticsearch", "Nginx", "Ansible", "Selenium Grid", "Data visualisation", "Feature engineering", "Time series forecasting",
  "Natural language processing in Kazakh", "Message queue based architectures", "Requirements analysis", "User interviews", "Prometheus",
  "Grafana", "OpenAPI", "OAuth 2.0", "SQLAlchemy", "Alembic", "asyncio", "Type annotations", "Code review", "Public speaking",
];

/** Known skills offered by the "Add a skill" field (the shared catalogue of the platform; own values are allowed too). */
export const KNOWN_SKILLS: string[] = [
  "Python", "FastAPI", "Django", "Flask", "SQL", "PostgreSQL", "MySQL", "Redis", "Docker", "Kubernetes", "Git", "Linux", "Bash", "REST APIs",
  "GraphQL", "Celery", "RabbitMQ", "Pandas", "NumPy", "Scikit-learn", "Jupyter", "Data analysis", "Statistics", "Machine learning",
  "Unit testing", "pytest", "CI/CD", "GitHub Actions", "Agile", "Scrum", "JavaScript", "TypeScript", "React", "Node.js", "Java", "Spring",
  "Kotlin", "Swift", "C++", "Go", "Figma", "UX research", "Excel", "Power BI", "Public speaking", "Technical writing",
];

export const ANALYSIS_READY: SkillsAnalysis = { available: true, running: null, last: null, remaining: 5, resetsAt: null };
export const ANALYSIS_LIMIT: SkillsAnalysis = {
  available: true, running: null, last: { outcome: "found", finishedAt: "2026-11-25T14:02:00+05:00" }, remaining: 0, resetsAt: "2026-11-26T09:40:00+05:00",
};

/** Marks the finish of the prototype's "server" in the owner's time. */
export const NOW_ISO = "2026-11-25T14:20:00+05:00";
