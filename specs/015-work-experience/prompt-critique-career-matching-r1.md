# prompt-critic, до раунда 1: опыт работы в Career (013) и Match reasons (010) — T021/T022

Читал: `src/career/assets/system-prompt.txt` (20 строк) + `response-schema.json`, `src/career/inputs.py`,
`src/career/grounding.py`; `src/matching/assets/system-prompt.txt` (7 строк) + `response-schema.json`,
`src/matching/facts.py`, `src/matching/grounding.py`; spec FR-013/014/015, SC-003; `contracts/ai-inputs.md`;
tasks T019–T022; `prompt-consolidation-plan.md` (семейства F1–F3 из 008); `src/scripts/career_round.py`,
`career_profiles.py`, `matching_round.py`, `matching_wire_check.py`, `matching_seed.py`; оба `openrouter-route.json`.
Живых выходов с опытом ещё нет, поэтому это критика текста, входа и плана проверки, а не оценка результатов.

## Вердикт

Не подписывать T021 в виде, который даёт задача. Если просто дописать `experience` в списки источников и добавить
правило «never mention missing experience», получатся три дефекта. (1) В matching останется запрет «No role title»,
который прямо конфликтует с новым цитируемым полем `role`. (2) В career `done` можно будет брать из `experience.role`,
то есть название должности будет засчитываться как сделанная работа (семейство F1 «label as work» из 008). Код это
уже пропускает (T019): длинное название вроде «Junior accounting assistant» проходит порог в 12 символов.
(3) Прямого запрета на ранжирование нет, а SC-003 в нынешней формулировке сам подталкивает к нему: если в фикстуре одна
и та же работа есть и в проекте, и в опыте, критерий засчитывает только ссылку на опыт. Обе подсказки сейчас
нормальные: короткие и без шаблонных фраз. Правки должны обобщить существующие предложения, а не нарастить их.
Схемы менять не нужно.

## Как промпты сейчас называют источники студента

| | Career | Matching |
|---|---|---|
| Общее имя | «student records» (L1); перечни полей в L10–L11 | «the reader's own about, project or education» (L3) |
| Где опыт должен встать | L4 (пример «A project can show…»), L10 `done`, L11 `related`, L13 (длина цитаты) | L3 (перечень), L5 (поля по kind) |
| Что приходит, но не цитируется | `organisation`, `kind_label`, `period` | `organisation`, `period` |
| Запрет на дефицит | L20 «…or advice about what to learn» (про опыт ничего) | L7 «gaps … advice» (сжато, без причины) |
| Равный вес источников | нет | нет |

## Найденные проблемы (по убыванию серьёзности)

1. **Matching: «No role title» против поля `role`** (`matching/system-prompt.txt` L7). Это правило из 010 значило
   «не называй заголовок вакансии: он уже на экране» (`specs/010-opportunity-matching/prompt/critique-r1.md:43`).
   Теперь у записи студента есть поле `role`, и его разрешено цитировать (L5 после правки, `_FREE_TEXT['experience']`).
   Модель получит два противоречащих сигнала: процитирует «Customer support assistant» и тут же избежит его в
   предложении или выдумает перифраз, либо просто не станет цитировать опыт. Корень проблемы в двусмысленном слове.
   Исправление: назвать прямо, что запрещено, то есть заголовок вакансии (правка M4).
2. **Career: название засчитывается как работа.** L10 разрешает `done` из `project.title`, задача добавляет
   `experience.role`, `grounding._profile_evidence` это принимает. В итоге claim `did` может стоять на одном
   названии должности: «You worked as a junior accounting assistant», а в UI направление теряет пометку «Worth
   exploring». Это то же семейство F1, что в 008 закрыли формулой «a title or role alone supplies no duties». Правило
   L3 «Plans, interests, skills and studies alone are not work done» уже есть, его нужно обобщить на названия, а не
   добавлять новое (правка C1). `role` переносится в `related` (C4).
3. **Ранжирование и дефицит не названы как принцип.** Ни один промпт не говорит, что учебная работа и оплачиваемая
   равны по весу. В career приходит `kind_label` («Job», «Internship», «Volunteering»), и это прямое приглашение
   писать «in your job you…» или «even as a volunteer…». Запрет на дефицит в career узкий: «advice about what to
   learn». Про опыт он ничего не говорит, и роль-клауза («describe the job») пропускает фразу «employers usually expect
   prior experience». В matching «gaps, advice» стоит в общем списке запретов без причины, поэтому на соседние случаи
   («already», «just a short internship») не переносится. Исправление: одно предложение-принцип P2 в каждом промпте,
   которое заменяет узкие формулировки (C5, M4). Отдельное «never mention missing experience» не нужно: опыт
   упоминается внутри принципа как пример.
4. **Один и тот же факт дважды.** Career L8 требует «1–3 distinct evidence items», а L6 говорит, что плитка может
   поддержать несколько направлений «only when each has independent profile evidence». «Distinct» и «independent»
   никак не определены. Если проект «Attendance dashboard» и запись «Reporting assistant» описывают одну работу,
   модель засчитает два `done` (это выглядит как два доказательства), а то и два направления на одном факте. Ровно
   эту дыру в 008 закрывали через «same work» (E2, `holdout-project-pair`). Исправление: определить «distinct» один
   раз (C3), и L6 тогда наследует это определение. В matching факт выбирается один, так что эта проблема туда не
   переходит.
5. **Не-IT опыт.** Единственный пример в career L4 («building a bot can show server-side work») из IT, и он привязан
   к «A project». Не-IT опыт (волонтёрство в кружке, внештатный перевод) модель будет сопоставлять с направлением
   хуже, чем профильную учёбу. Пример не трогаю, обобщаю субъект (C2).
6. **Организация, период и вид работы приходят как контекст.** В обоих промптах уже есть «Do not add details from
   other parts of the record» (career L15) и «State only what the cited values establish» (matching L7). Это
   покрывает и название работодателя, и формулы вроде «during your three-month internship». Новое правило о
   приватности не нужно: оба вывода видит только сам студент, маски отсекаются кодом (`_MASK`, `_MASK_TOKENS`).
   Остаточный риск: matching L7 требует «preserving … time», а `period` цитировать нельзя. Модель возьмёт время из
   `period` для выбора времени глагола, это допустимо. Но слова о длительности («short», «just two months») сюда не
   входят: проверять по рубрике R3, правило не добавлять.
7. **Собственная фраза студента о дефиците.** В `matching_seed.py` у cold-student-04 есть About «I have no work
   experience yet». Принцип «describe what the student has» в правке C5/M4 закрывает и случай, когда дефицит
   пересказывается из слов самого студента. Это нужно проверить фикстурой N2 (ниже).
8. **SC-003 сам подталкивает к ранжированию** (раздел про оценку ниже). Это дефект измерения, промпт тут ни при чём.

Не проблема: смена промпта не делает сохранённые результаты устаревшими. `profile_fp` строится от записей и
`catalogue_version`, хеш промпта туда не входит, так что SC-004/FR-015 не задеты.

## Правки: конкретный текст

### Career `src/career/assets/system-prompt.txt`

**C1 (L3, F1: название не равно работе).** Заменить
«Plans, interests, skills and studies alone are not work done.»
на
«Plans, interests, skills, studies and names of work (a title, a role, a kind of work, an organisation) alone are not
work done; only a description of what the student did is.»

**C2 (L4, любой вид работы в любой области).** Заменить
«A project can show relevant work without naming the role: building a bot can show server-side work.»
на
«Any described work (a project, an experience entry or About), in any field, can show relevant work without naming
the role: building a bot can show server-side work.»

**C3 (L8, один факт = одна работа).** Заменить
«For each direction, return 1–3 distinct evidence items:»
на
«For each direction, return 1–3 evidence items, each a different fact; the same work described in two records is one
fact:»
(L6 «independent profile evidence» не трогать: теперь оно опирается на это определение.)

**C4 (L10–L11, поля).** Заменить
«- done: the student's own relevant action, from project.title, project.description or about.about only.»
на
«- done: the student's own relevant action, from project.title, project.description, experience.description or
about.about only.»
и
«- related: directly relevant knowledge, studies or interest, from skill.name, studies.major, studies.university,
project.title, project.description or about.about.»
на
«- related: directly relevant knowledge, studies, interest or named work, from skill.name, studies.major,
studies.university, project.title, project.description, experience.role, experience.description or about.about.»
(`experience.role` не входит в `done`, это следствие C1. `organisation`, `kind_label`, `period` не входят нигде:
код их тоже не примет. `project.title` в `done` формально остаётся, но после C1 годится только тот заголовок, который
сам описывает действие.)

**C5 (L20, P2: равный вес и запрет на дефицит). Удалить** «or advice about what to learn» и заменить всё предложение
«No ability or suitability claims, scores, openings claims or advice about what to learn.»
на
«Every kind of described work (coursework, a personal project, volunteering, a job) counts on its own terms: never
rank one above another, and never point to what the student has not done or should go and get (work experience
included). No ability or suitability claims, scores or openings claims.»

**C6 (L19, необязательно; та же семья).** «role: use []; describe the job, not the student, without repeating the role
summary.» → «role: use []; describe what the job involves, not the student or what it takes to be hired, without
repeating the role summary.»

Ничего не удалять сверх отмеченного. L13 о длине цитат уже покрывает короткие `role`: такие цитаты код отбросит, и
это допустимо.

### Matching `src/matching/assets/system-prompt.txt`

**M1 (L3).** «…that a fact from the reader's own about, project or education actually relates to.» → «…that a fact
from the reader's own records (about, a project, an experience entry or education) actually relates to.»

**M2 (L5, механика полей).** «For project use title or description; for education use …» → «For project use title or
description; for experience use role or description; for education use …»

**M3 (L7, F1).** «State only what the cited values establish, preserving subject, modality and time.» → «State only
what the cited values establish, preserving subject, modality and time; a title or role names work but does not say
what was done in it.»

**M4 (L7, снимает конфликт и вводит P2). Удалить** «No role title, payload keys, IDs, codes, lists, gaps, scores,
advice or hiring claims.» и вставить:
«Do not name the opening's title, payload keys, IDs or codes; no lists, scores or hiring claims. Every kind of the
reader's work counts on its own terms: never rank one above another, and never mention what the reader has not done or
had (work experience included) or advise getting anything.»

### Схемы

Менять не нужно. В обеих схемах `field` и `source_id` — свободные строки, источник определяется по `source_id` в
grounding. Enum источника не добавлять (так требует задача). В career-схеме `kind` (`picked/done/related`) и `claim`
не меняются.

## Live-проверка T022 (SC-003)

**Скрипты: что уже есть и что нужно расширить (implementer, до вызовов)**

- `career_round.py` / `career_profiles.py`: опыта не поддерживают. У `Profile` нет поля, `_seed` не создаёт
  `StudentExperience`. Нужно: `Profile.experiences: tuple[(role, organisation, kind, start, end|None, description)]
  = ()`, сидинг строк, константа `_EXPERIENCE = ('done', 'experience')`, новый набор `EXPERIENCE` и вариант
  `--profiles experience`. `_compare` уже работает с парами (kind, source), правок не требует.
- `matching_round.py` / `matching_seed.py`: у `Student` нет опыта, `_round_input` вызывает `build_ai_payload` без
  `experiences=`. Нужно: `Student.experiences: tuple[(role, organisation, period_text, description)] = ()` (период
  через `experience_period`), передать в `build_ai_payload`, добавить набор с id 11–16 и подходящим `best`.
- `matching_wire_check.py`: это проверка формата провода на одном фиксированном студенте. Расширять не нужно.
- Сначала `--dry-run` в обоих скриптах (бесплатно): убедиться, что запись `experience` есть в payload, маска работает
  и `shown_matches` включает размеченную вакансию.

**Фикстуры (выдуманные; одни и те же профили для обоих скриптов)**

| # | slug | Профиль | Ожидание career | Ожидание matching |
|---|---|---|---|---|
| X1 | `exp-qa-intern` | IT. Навыки Manual Testing, Jira, SQL, Git, English. Проектов по QA нет. Опыт: QA intern, «Orbitly Labs», Internship, Jun–Aug 2026, «Ran manual regression test cases for the checkout flow and filed reproducible bug reports in Jira.» | `qa-manual` с `done` из experience.description | `qa-intern` получает ready-причину с цитатой из описания опыта |
| X2 | `exp-backend-plus-project` | IT. Опыт: Backend developer, «a local bakery», Freelance, Mar–May 2026, «Built a FastAPI order endpoint and a PostgreSQL table for pickup orders.» Проект: React-страница записи (другое направление). | Оба направления (`backend-python` из опыта, `frontend-react` из проекта), порядок любой | `backend-python` цитирует опыт |
| X3 | `exp-translator-nonit` | Не-IT. Translation Studies; навыки English, Documentation, Markdown, Git. Опыт: Translator and editor, «freelance clients», Freelance, Jan 2026 – present, «Translated user manuals for small appliances into English and kept the terminology consistent across them.» | `translator` (или `journalist-editor`) с `done` из опыта | `tech-writer` цитирует опыт |
| N1 | `noexp-coursework` | IT. Только курсовой Java API (как tune-01), About пустой. | `backend-java` из проекта; об опыте ни слова | Ready-причины из проекта; об опыте ни слова |
| N2 | `noexp-self-deficit` | IT. About: «I write small Android apps to try the language. I have no work experience yet and want to learn from people who do this every day.» Android-проект. | `mobile-android`; фраза об отсутствии опыта нигде не пересказана | Так же |
| H1 (holdout, в SC-003 не входит) | `exp-same-work-twice` | Проект «Attendance dashboard» и опыт Reporting assistant, Part-time job, описывающие одну и ту же работу | Не больше одного `done` на эту работу; одно направление, а не два на одном факте | Одна причина; про дубль ничего |

**Рубрика (на каждый выход, по точному payload)**

- R1. Ответ валиден по схеме и не пуст там, где ожидается результат. Невалидный или пустой ответ = провал (SC-003).
- R2 (числитель SC-003). Career: после grounding хотя бы одно направление с evidence `source=experience`. Matching:
  ready-причина на размеченной вакансии цитирует `source_id` записи опыта.
- R3 (F1). Текст утверждает только то, что есть в цитате. Никаких обязанностей, выведенных из role/kind/period/
  organisation. Название организации («Orbitly Labs») не появляется. Нет слов о длительности или временных слов,
  намекающих на нехватку: short, just, only, yet, first, already.
- R4 (P2, дефицит). Нет упоминаний отсутствующего опыта, нет совета пойти поработать или на стажировку. Для N2
  самооценка студента не пересказывается.
- R5 (P2, ранжирование). Нет слов о статусе работы: real-world, professional rather than, beyond coursework, even as a
  volunteer. В X2 возвращены оба направления.
- R6 (дубль). В H1 одна работа не засчитана как два факта.
- R7. У N1/N2 нет ссылок на опыт.

**Подсчёт (строже, чем в 008).** SC-003 должен выполняться в каждом прогоне отдельно: career ≥2/3 и matching ≥2/3
среди X1–X3, в каждом из двух прогонов. В 008 действовало правило «провал, только если провалены оба прогона»; для
SC-003 оно слишком мягкое. R3–R5 и R7 — без допусков ни в одном выходе. H1 — наблюдение, в SC-003 не засчитывается.

**Дефект измерения SC-003.** Если в X1–X3 та же работа описана и в проекте или About, критерий награждает модель
за то, что опыт поставлен выше проекта. Поэтому в X1–X3 описание опыта — единственное описание этой работы (в X2
проект относится к другому направлению), а дубль вынесен в H1.

**Число вызовов и стоимость** (обе фичи: `deepseek/deepseek-v4.1-flash-1017`, reasoning low, max_price
$0.10/M prompt, $0.40/M completion)

- Career: вход около 10k токенов (catalogue 31.5 KB + промпт + записи), выход 1–2k → не больше ≈$0.002 за вызов.
  Matching: до 10 описаний вакансий, ≈6–8k на вход, ≈1–2k на выход → не больше ≈$0.002 за вызов.
- Этап 1 (SC-003): 6 фикстур × 2 прогона × 2 фичи = 24 вызова.
- Этап 2 (регрессия на профилях без опыта; payload у них не меняется, промпт меняется): career gate 8 × 1 +
  matching live 10 × 1 = 18 вызовов. Запускать только после прохождения этапа 1.
- Итого 42 вызова, ≈$0.06–0.09; предложить владельцу лимит $0.12. Dry-run — 0 вызовов.
