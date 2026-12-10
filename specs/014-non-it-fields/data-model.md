# Data model: Non-IT fields

## 1. Field list (`src/catalog/enums.py`)

The existing 11 IT fields and their labels and descriptions do not change; their group is `it`. The retired `data`
value stays a Postgres label, not offered or accepted, as today.

New values (group `non_it`), in display order after the IT fields:

| value | label | description (final, approved in ui-spec §4) |
|---|---|---|
| `finance` | Finance and Accounting | Keeps a company's money in order: accounts, audit, budgets |
| `marketing` | Marketing | Helps people find and choose a product: research, campaigns, content |
| `sales` | Sales and Business Development | Finds clients and partners and closes deals |
| `hr` | HR and Recruiting | Finds, hires and supports a company's people |
| `logistics` | Logistics and Supply Chain | Moves goods on time: purchasing, warehouses, transport |
| `project_management` | Project Management | Plans projects and keeps the team on time and on budget |
| `engineering` | Engineering | Designs and builds real things: machines, buildings, power, oil and gas |
| `education` | Education and Teaching | Teaches and trains children, students or adults |
| `healthcare` | Medicine and Healthcare | Treats patients in clinics, hospitals and labs |
| `law` | Law | Advises on the law, drafts contracts, represents clients |
| `media` | Media and Journalism | Writes, edits and produces news, articles and video |
| `graphic_design` | Graphic Design | Creates visuals: branding, illustrations, print, social media |
| `translation` | Translation and Languages | Translates texts and interprets speech between languages |

`other` (group `other`) stays last; its description becomes "Any role not listed above".

**Validation**:
- Vacancy `field`: one accepted value (unchanged rule).
- Profile `looking_for_fields`: up to 3 accepted values, no duplicates, across all groups (unchanged rule).
- Catalogue filter `field`: values outside the accepted list are ignored (unchanged).

## 2. Database

| Object | Change |
|---|---|
| enum type `vacancy_field` | `ADD VALUE IF NOT EXISTS` × 13 (AUTOCOMMIT, idempotent) in `create_tables.add_non_it_fields()` |
| `vacancies.field`, `student_profiles.looking_for_fields` | none; they use the enum type |
| rows | none changed |

## 3. Career catalogue (`src/career/assets/catalogue.json`, version stays 2)

`Direction.field` becomes required. Non-IT directions:

| direction | field | markers (name; aliases) |
|---|---|---|
| accountant-auditor | finance | Accounting (Bookkeeping); IFRS; 1C (1С, 1C:Enterprise); Tax Accounting; Financial Reporting; Audit |
| financial-analyst | finance | Financial Modeling; Financial Analysis; Corporate Finance; Valuation; Budgeting |
| economist | finance | Econometrics; Macroeconomics; Microeconomics; Stata; EViews |
| digital-marketer | marketing | — (only direction in the field) |
| sales-bizdev | sales | — |
| hr-recruiter | hr | — |
| logistics | logistics | — |
| project-manager | project_management | — |
| mechanical | engineering | SolidWorks; Autodesk Inventor; CATIA; Technical Drawing; Manufacturing Processes; AutoCAD |
| civil | engineering | Revit; ArchiCAD; Civil 3D; Structural Analysis; Construction Estimating; AutoCAD |
| oil-gas | engineering | Petroleum Engineering; Reservoir Engineering; Drilling; Petrel |
| electrical | engineering | Electrical Engineering; AutoCAD Electrical; Power Systems; PLC |
| teacher | education | — |
| physician | healthcare | — |
| lawyer | law | — |
| journalist-editor | media | — |
| graphic-designer | graphic_design | — |
| translator | translation | — |

- AutoCAD is a marker of both mechanical and civil, so an opening that requires it fits both. Markers may repeat
  across directions; none may be a generic skill (Excel stays generic). The second "1С" alias uses a Cyrillic "С".
- IT directions are unchanged. `business-analyst` and `it-support` stay in Other.

`looking_for_map` additions (field → kind):

| field | kind |
|---|---|
| finance | money |
| marketing, sales | customers |
| hr, education | people |
| logistics, engineering | engineering |
| project_management | product |
| healthcare | health |
| law, media, translation | words |
| graphic_design | design |

Import validation gains:
- every direction has a field;
- every accepted field except Other appears in `looking_for_map`.

## 4. API shape changes

- `GET /api/catalog` → `fields[]` gains `group` ([contracts/catalog-api.md](./contracts/catalog-api.md)).
- `GET /api/student/career` → `openings.state` loses `no_field`; `openings.field` is never null and gains `group`; `openings.shared` (direction has markers) is added ([contracts/career-api.md](./contracts/career-api.md)).
