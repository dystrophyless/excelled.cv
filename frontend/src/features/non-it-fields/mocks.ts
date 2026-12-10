import type { FieldGroup } from "@/lib/field-groups";

/*
 * 014: the catalog's field list as GET /api/catalog returns it after this feature: 11 IT, 13 non-IT, Other last.
 * Labels and the IT descriptions are the real ones; the non-IT descriptions are the ui-spec proposals (shorter than
 * the data-model drafts, plain words for a first-year student). Invented data only.
 */
export type MockField = { value: string; label: string; description: string; group: FieldGroup };

export const FIELDS_25: MockField[] = [
  { value: "backend", label: "Backend", description: "Builds the server side: APIs, databases, business logic", group: "it" },
  { value: "frontend", label: "Frontend", description: "Builds the web pages and apps people see and click", group: "it" },
  { value: "mobile", label: "Mobile", description: "Builds apps for iPhone and Android", group: "it" },
  { value: "data_analytics", label: "Data Analytics", description: "Turns data into reports and dashboards that answer business questions", group: "it" },
  { value: "data_science", label: "Data Science (incl. ML)", description: "Builds models that predict and recommend, including machine learning", group: "it" },
  { value: "data_engineering", label: "Data Engineering", description: "Builds the pipelines and storage that collect and clean data", group: "it" },
  { value: "qa", label: "QA", description: "Tests software and finds bugs before users do", group: "it" },
  { value: "design", label: "UI/UX Design", description: "Designs screens and flows that are clear and easy to use", group: "it" },
  { value: "devops", label: "DevOps", description: "Keeps apps running: servers, cloud, releases, monitoring", group: "it" },
  { value: "security", label: "Cybersecurity", description: "Protects systems and data from attacks and leaks", group: "it" },
  { value: "product", label: "Product", description: "Decides what to build and why, with users and the team", group: "it" },
  { value: "finance", label: "Finance and Accounting", description: "Keeps a company's money in order: accounts, audit, budgets", group: "non_it" },
  { value: "marketing", label: "Marketing", description: "Helps people find and choose a product: research, campaigns, content", group: "non_it" },
  { value: "sales", label: "Sales and Business Development", description: "Finds clients and partners and closes deals", group: "non_it" },
  { value: "hr", label: "HR and Recruiting", description: "Finds, hires and supports a company's people", group: "non_it" },
  { value: "logistics", label: "Logistics and Supply Chain", description: "Moves goods on time: purchasing, warehouses, transport", group: "non_it" },
  { value: "project_management", label: "Project Management", description: "Plans projects and keeps the team on time and on budget", group: "non_it" },
  { value: "engineering", label: "Engineering", description: "Designs and builds real things: machines, buildings, power, oil and gas", group: "non_it" },
  { value: "education", label: "Education and Teaching", description: "Teaches and trains children, students or adults", group: "non_it" },
  { value: "healthcare", label: "Medicine and Healthcare", description: "Treats patients in clinics, hospitals and labs", group: "non_it" },
  { value: "law", label: "Law", description: "Advises on the law, drafts contracts, represents clients", group: "non_it" },
  { value: "media", label: "Media and Journalism", description: "Writes, edits and produces news, articles and video", group: "non_it" },
  { value: "graphic_design", label: "Graphic Design", description: "Creates visuals: branding, illustrations, print, social media", group: "non_it" },
  { value: "translation", label: "Translation and Languages", description: "Translates texts and interprets speech between languages", group: "non_it" },
  { value: "other", label: "Other", description: "Any role not listed above", group: "other" },
];
