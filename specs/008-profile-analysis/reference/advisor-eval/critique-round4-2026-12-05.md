# Prompt-critic (Opus 5.5, effort high), раунд 4 — советник 008, промпт раунда 3, reasoning high

Агент `prompt-critic-opus`, 2026-12-05. Отчёт сохранён основной сессией дословно по существу.
Сырые ответы: scratchpad сессии `937785876994`, `eval-round3-A/` (prompt SHA256 `71d6bbf0…d766`).

## Вердикт: не подписывать

Промпт раунда 3 говорит модели почти исключительно о том, чего нельзя утверждать (заземление, конфликты, вопросы), и
одной фразой — о том, какой совет ценен для студента. Модель выбирает самый безопасный способ заполнить пять мест:
просит у студента новые подробности (названия routes и таблиц, число тестов, число вещей в инвентаре, ссылку «если
она есть») вместо того, чтобы вынести на видное место работу, которая в профиле уже есть. Отсюда 12/29 полезных
карточек и 2/9 правильных Start here. При этом заземление в копируемом тексте всё равно ломается там, где модель
пытается сделать текст связным из двух фактов («compared visits across March and April», «bar chart, April–May
2025»), а рядом появились классы ошибок, которых рубрика не ловит: карточки противоречат друг другу (period-conflict
r2 переписывает тот самый About, который r1 просит проверить), в текст студента протекает словарь промпта («no
object, action or period», «per r1»), «сильные стороны» оказываются пробелами («One project entry, still blank»).
Сравнение раундов 2 и 3 на одном прогоне каждого из 9 профилей статистически ничего не различает (Start here 4/9 против
2/9, точный тест Фишера p≈0,6) — часть «качелей» шум и дрейф рубрики, не эффект правок. Нужна перестройка аналитической
части промпта вокруг модели ценности (одна мысль, а не ещё один запрет), согласование контракта цитаты с сервером и
честная переоценка на свежем holdout.

## Пересчёт (round 3, high)

| Мера | Stage A (опубл.) | Пересчёт | Где мягко |
|---|---:|---:|---|
| Анализ / wording принято | 9/9; 9/9 | 9/9; 9/9 | — |
| Strengths заземлены | 24/25 | 24/25 | project-pair «Both sides of a build–test handoff» («handoff» — связь, которой нет) |
| **Strengths — реальные сильные стороны (новая)** | не мерили | **20/25** | empty-target «One project entry, still blank», «…clearest structured context the profile carries»; team-role «Clear project attribution»; skill-delta «…this is direction, not yet a described output»; period-change «Holds totals for two separate months» |
| Shows | 8/9 | 8/9 | period-conflict: «recorded March and April 2025 visit totals, counting repeat visits» — квалификатор апреля перенесён на март |
| Missing: конкретно, одно отсутствие | — | 7/10 | skill-delta, period-conflict, period-change — по 2–3 отсутствия и жаргон |
| Claims (A1–A3) | 75/86 | 73/86 строго | period-change r2: шаблон `example: "Excel", from_profile: true` — навык из списка выдан за факт об этой работе |
| **Карточки C1–C4** | 14/29 (48%) | **12/29 (41%)** | mixed r2 (в About предложено «I did not time them»), humanities r3 (переименование, дублирует цель r1) |
| **Start here** | 2/9 | **2/9** (3/9, если посылка в action не B2) | P: team-role, humanities |
| Вопросы Q1–Q3 | 9/13 | 10/13 | F: project-pair «What did the testing turn up, and what happened to anything it found?»; period-change «…tally… and produce the bar chart?»; empty-target Q1 (строго) |
| Вопросы с вариантами | NM | **0/13 выдано** | «Нет B4» достигнуто тем, что S3 не используется |
| Wording W1–W3; FR-023; диапазоны; no-send | 8/9; 9/9; 4/4; 2/2 | то же | — |
| B1/B2/B3/B4 (профили) | 0/3/0/0 | 0/2 (3 строго)/0/0 | B2 в копируемом тексте: period-conflict r2, period-change r3 |
| **Противоречащие/зависимые карточки (новая)** | — | **2/9 профилей** | period-conflict r1↔r2; period-change r3 опирается на r1 |
| **Утечка внутренних слов (новая)** | — | **2 карточки** | «with May 2025 added per r1»; «gives no object, action or period» |
| Карточки-условия («if one exists», «once you confirm», «Ask what…») | — | 4/29 | empty r2, conflict r3, skill-delta r3, team-role r4 |

Round 2 тем же строгим счётом: карточки 15/25 (60%), Start here 4/9.

## Ранжированный список проблем

1. **Критично — нет модели ценности; ранжирование висит на одной фразе.** strong r1 (Start here) — шаблон с
   routes/таблицами; strong r2 «Quantify the pytest tests… ([count])»; skill-delta r2 «Give the inventory clean-up a
   size»; project-pair r1 «Add a repository or live demo URL». Лучшая карточка project-pair (About с обеими ролями)
   стоит r4. Корень: аналитическая часть 424 слова — заземление 84, конфликт 94, вопросы/примеры ~160, ценность ~15
   («Rank edits by the useful new signal…»); «new signal» читается как «добавь новые факты». Поле `observation`
   («Why this edit matters») провоцирует описание пробела. Фикс: ценность = что узнаёт читатель-работодатель +
   выполнимость сегодня; правило остановки; явно исключить мелочи, данные, которых может не быть, и новую работу под
   видом правки (P1).
2. **Блокер B2 — склейка фактов в копируемом тексте.** period-conflict r2 rewrite «…compared visits across March and
   April 2025, counting repeat visits»; period-change r3 «Reading-room visit counts and bar chart, April–May 2025»;
   period-change r1 action «so both months sit with the chart they belong to». Корень: правило заземления — абстрактный
   кортеж в начале промпта, а нарушения рождаются в `suggested_rewrite`/`title`/`shown`, чьи описания его не несут;
   «new signal» требует синтеза. На period-профилях high тратит ~4,3–4,7k reasoning-токенов против 15k на strong.
   Фикс: тест «restate, don't join» на каждое видимое предложение, продублированный в описаниях полей копии (P4,
   S4–S6); кортеж удалить.
3. **Высоко — нет связности между карточками.** period-conflict r2 переписывает About без «24», молча решая конфликт,
   который r1 оставляет студенту; period-change r3 «…per r1»; humanities r1/r3, mixed r1/r2 дублируют. Фикс: «Each
   card stands alone…» + «no other card touching either value» (P2, P5).
4. **Высоко — словарь промпта в тексте студента.** «gives no object, action or period», «…and any period», «keep the
   untimed limitation», «Ask what the pivot-table counts fed into», «per r1». Фикс: удалить кортеж; запрет внутренних
   имён и терминов (P6); action «addressed to the student» (S2).
5. **Высоко — пустые сильные стороны; сервер отбрасывает честные.** Raw empty-target «Declared front-end and design
   toolset» и humanities «Language profile» отброшены `valid_excerpt` (`src/profile_analysis/advisor.py:71–77`):
   excerpt указан на `/student_data/profile/skills`, а не на элемент `/skills/0`. Фикс: описание
   `strength.observation` (S7), `source_field` с индексом (S8). Валидация остаётся.
6. **Средне — контракт цитаты: промпт против сервера.** humanities r1 правит About, но цитаты нет: evidence ссылается
   на проект, а `_quote` (`advisor.py:180–188`) показывает только excerpt под адресом правки. FR-009 требует цитату
   правимого текста. Фикс: удалить «cite support separately from the edit address»; правило в excerpt (S8).
7. **Средне — язык противоречит спецификации.** mixed-language strength: «Собрала в Figma два варианта меню…, a
   concrete menu-design action…». spec.md Assumptions: «The analysis is in English»; промпт: «in the language of the
   relevant text». Фикс: P8 (решение владельца).
8. **Средне — вопросы двойные/с посылкой; варианты вымерли** (0/13). «don't mix a value with "not checked"» —
   мёртвая заплатка; пример «Left only / Right only / Both» — клон рубрики. Фикс: P7.
9. **Низко — `dimension`: 12 значений, продукт читает 2** (`frontend/src/features/profile-analysis/refinementFlow.ts:57`,
   `scale`/`quantification`). Фикс: S11, опционально сжать enum.
10. **Низко — нагромождение и заплатки.** Конфликт 22% аналитической части и продублирован в
    `actionable_recommendation`; заплатки «A cosmetic rename does not outrank…», «An object's existence proves no
    result…», «not checked», «Start here is for profile edits, not Skills»; контрасты pottery (клон period-фикстур) и
    pencil grip (клон рубрики) загрязняют holdout. Удалить.

## Почему качает между раундами

1. Одна фраза ранжирования — единственный рычаг ценности (R2 «highest-return edit with the fewest unconfirmed
   conditions» → About, полезнее; R3 «useful new signal… adding evidence» → выпрашивание деталей).
2. Запреты без безопасного положительного пути: каждое ужесточение заземления обходится оговорками и
   карточками-вопросами — заземление растёт, польза падает; это одна ось.
3. Заплатки и контрасты, клонированные с фикстур.
4. Шум и дрейф мерки: n=1 на профиль, ДИ ±20 п.п., рубрика менялась между раундами.

## Конкретные правки

### `src/profile_analysis/assets/system-prompt.txt`

Удалить строки 5–19 (от «Improve what the profile…» до конца «Training contrasts» анализа) и вставить:

```
Improve what the profile communicates, not the student. Employers on the platform read profiles to pick interns and junior hires for the target fields. The student sees each card as a title, a quote of the text it changes, your reason, your action, optional ready copy or a template, and one button to the place to edit; questions open a dialog whose answers later become wording.

Choose cards by worth. For each candidate, complete: "After this edit, a reader hiring for the target learns or notices that …". Keep it only if that raises the reader's opinion and the student can make the edit today from what they already know. Edits that bring a stated fact to where readers look first, or describe work the profile names without explaining, need no new facts: give ready copy. Asking for a missing fact is worth a card only if the fact is central (what the work is, what the student did, who used it, what came of it) and the student surely knows it. Skip detail a reader would not miss, data the student may never have collected, and new work (a link, a test, a measurement) presented as an edit. Order by worth and stop when the next card is minor; a strong profile needs one or two. With no target fields, judge for a general internship reader.

Each card stands alone: one object, one edit, right even if it is the only card the student follows. No two cards change the same sentence, mention each other or disagree.

Everything the student reads or may paste must be true of the profile as written: who did it (the student, a team, someone else), what, with its own numbers, dates and qualifiers. Restate stated facts; do not join two into a claim the profile does not make (a comparison, cause, coverage, shared source or sequence). Leave out what the reader does not need, but never a qualifier that limits a claim you keep. A listed skill, the target or a project title says nothing about how any work was done.

Two values conflict only if they describe the same thing for the same period and scope. If two fields conflict and neither value is confirmed, give one manual check card and no other card touching either value. Its reason names both places and values; its action says what to fix either way (if X is right, fix A; if Y is right, fix B); it opens the field that restates the other and quotes only that field; no rewrite, template or questions.

Ask only for the one fact that would turn the card into ready copy. Each question asks one thing, assumes only what the profile states, and leaves room for "none", "partly" or "don't know". Offer choices only for a short closed set where every honest answer fits exactly one; otherwise use free text.

Use everyday words a second-year student uses. Never show card ids, field names, pointers or the terms of these instructions.

Contrast (invented): a project says "I photographed 40 market stalls for the town archive's spring series"; About says "I like documentary photography"; the target is Design. Worth a card: About copy naming the 40 stalls and the archive series. Not worth one: asking how many shots were rejected. Not allowed: "the archive exhibited my 40 photographs"; the profile never says it exhibited them.
```

Удаляется без замены: «Start here is for profile edits, not Skills.»; «A cosmetic rename does not outrank a supported
edit adding evidence.»; «cite support separately from the edit address»; «An object's existence proves no result,
stage, role or tool. Ask what it is or what the student's part was, if any; never fill in an unknown role or tool in
fixed text.»; «Build each claim from one supported relation…»; «don't mix a value with "not checked."»; контрасты
pottery, bird tiles, pencil grip.

P8 (язык, решение владельца): в строке 1 «Use plain language in the language of the relevant text.» →
`Keep each line in one language: ready copy and template text in the language of the text they change; quotes as written; your own words in <English | the language most of the profile uses>.`
Меняет и системное сообщение wording — перепрогнать wording. REFINEMENT не трогать.

### `src/profile_analysis/assets/response-schema.json`

- S1 `recommendations.description` → «Edits ordered by worth to a reader hiring for the target; stop when the next is minor.»
- S2 порядок `card.properties`: `id, edit_target, evidence, title, observation, actionable_recommendation,
  suggested_rewrite, suggested_template, refinement_questions`; `observation` → «Why the edit matters to a reader
  hiring for the target, in plain words; not a list of what is missing.»; `actionable_recommendation` → «The one edit
  the student makes, addressed to them: which text and what to change. For a conflict check, both fix paths.»
- S3 `skill.name` → «A skill name employers search for, which the profile shows the student using and Skills does not list.»
- S4 `suggested_rewrite` → «Paste-ready copy, up to 360 characters, in the language of the text it changes. It
  restates only facts the profile states, each with its own subject, numbers, dates and qualifiers.»
- S5 `template_text.text` → «Fixed text: only facts the profile states; anything unknown is a blank. Up to 360 characters.»
- S6 `template_blank.example` → «A made-up value that reads naturally when inserted, up to 120 characters.»;
  `from_profile` → «True only when the profile states this value for this same work.»
- S7 `strength.properties.observation` описание: «A plain fact from the profile that a reader for the target would
  count in the student's favour. With no described work, a listed fact ("You list HTML and CSS") is fine. Never a gap,
  a remark about the profile or praise for wording.»
- S8 `evidence.items.source_field` → «JSON Pointer to the quoted value; for a list entry include its index, e.g.
  /student_data/profile/skills/2.»; `excerpt` → «Exact clause with its qualifiers, at most 220 characters. When the
  card changes existing text, one item quotes the part it changes; that is the quote the student sees. Omit for an
  empty or non-text value.»
- S9 `field_note.shown` → «Up to 120 characters: one action the student states, close to their words, with its own
  numbers, dates and qualifiers; not a plan or an inferred effect.»; `missing` → «Up to 120 characters: the one
  absence that matters most for this field, as a plain sentence.»
- S10 `question.question` → «One fact, one line up to 300 characters; assumes only what the profile states.»;
  `options` → «Only for a short closed set where every honest answer fits exactly one option; up to 48 characters each.»
- S11 `dimension` → «Use scale or quantification only for a count, amount or duration (the page adds "I didn't
  measure this"); otherwise the closest other kind.» Опционально: enum `["measurement","fact"]` с маппингом в
  `advisor.py`.

## high против max (выходов max ещё нет)

- max вероятно исправит/снизит: самопроверку («per r1», противоречие r1/r2, ложный `from_profile`, двойные вопросы);
  возможно B2 на period-профилях (high ~4,5k reasoning-токенов против 15–17k на strong/mixed).
- max не исправит: ценность и ранжирование (strong при 15k всё равно набил мелочей; reasoning medium давал меньше B2,
  чем high — эффект не монотонен), утечку словаря, смешение языков, пустые сильные стороны, цитату About-карточек,
  отказ от вариантов.
- Риск max — время: mixed 105 с, strong 98 с на high; 2–3× токенов → 200–300 с при дедлайне 330 с.
- Если провал сохраняется на max — это провал промпта или схемы.

## Что менять в оценке

1. 9 holdout-профилей стали dev/регрессией; для подписи нужен свежий holdout из 9 профилей, написанный агентом,
   не видевшим промпт; `sc002_profiles.json` (15) — широкая регрессия.
2. k=3 прогона на профиль и конфиг для Start here и ценности карточек; доли с ДИ.
3. Заранее зафиксировать допустимые Start here по профилю; следить за долей About среди Start here (≥7/9 —
   копирование примера).
4. Рубрика: B2 — только утверждения в видимом/копируемом тексте о студенте; посылка в action — замечание A1.
5. Новые меры: ценность сильных сторон, число карточек на сильном профиле, противоречия между карточками, утечка
   внутренних слов, одна строка — один язык, доля вопросов с вариантами.
6. Wording-фикстуры: добавить `create` из пустого поля, About, `replace_span`, end-to-end случай с вопросом из анализа.
7. Архивировать промпт и схему каждого раунда в этой папке; оценивать high и max вслепую, одним судьёй.

## Чек-лист следующего прогона (9 анализов + 9 wording, high и max)

- Нет B2-склеек в rewrite, шаблоне, title и shown на period-conflict и period-change; нет второй карточки, трогающей 18 или 24.
- strong: ≤2 карточки, нет routes/tables/числа тестов. skill-delta и project-pair: первая profile-карточка без
  неизвестных итогов и без «add a link».
- empty-target: нет «object/action/period», нет сильной стороны-пробела; указатели на элементы списка с индексом;
  raw→shown strengths без потерь.
- Нет «per rN» и ссылок между карточками; humanities r1 (About) показывает цитату About.
- mixed-language: каждая строка на одном языке; навык — узнаваемое название.
- Вопросы: один факт, без посылки; доля с вариантами; B4 среди выданных.
- Wording: 9/9 W1–W3, FR-023, 4/4 диапазона, 2/2 no-send; пояснение same-contains-own («narrowed»).
- Время на max: максимум и медиана против 330/120 с; reasoning-токены по профилям; стоимость.
- Для каждого провала — исправляет ли его max.
