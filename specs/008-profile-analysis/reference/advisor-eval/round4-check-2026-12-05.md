# Round 4 live run and check — 2026-12-05

Prompt: round 4 (see handoff "Round 4"); round-3 assets in `prompt-round3-2026-12-05/`.
Run: analyses only, 11 profiles (9 holdout + 2 real-CV profiles, ids realcv-a/realcv-g, not committed) × reasoning
`high` and `max`, DeepInfra fp8 pinned, cap $0.15. Raw outputs: scratchpad of session `859623698168`,
`eval-round4/high/`, `eval-round4/max/`, log `eval-round4.log`. Wording not re-run.

Run facts: 22/22 done, spent $0.0876 (high $0.036, max $0.052). Time median/max: high 54.7/151 s, max 87.7/172 s.
Reasoning tokens high 2.9k–26.9k, max 4.6k–28.6k (not monotone: realcv-g high 26.8k, max 13.2k).

Check by `prompt-critic-opus` (verification round). Report below, as returned.

## Вердикт: не подписывать

Правка раунда 4 сработала как правка по принципу. Модель перестала выпрашивать детали и выносит в About уже написанную
работу. Start here вырос с 2/9 до 6/9 на high и 7/9 на max. Полезных карточек стало 88% против 41% (high, строгий
счёт). На двух реальных CV оба конфига дают то, что дал бы требовательный консультант: About первым, 2–3 карточки,
без B2.

Подписать нельзя по четырём причинам:
1. На high сервер отбросил обязательную карточку конфликта на period-conflict: её reason 241 символ при лимите 220
   (`maxLength`). Студент видит только переименование заголовка с той же B2-склейкой, что и в раунде 3. Production
   работает на high.
2. Новые описания удлиняют тексты, а лимит модель видит только в `$defs`. Валидация отбросила 3 из 22 главных карточек
   (2 About-карточки Start here и карточку конфликта) и 2 строки notes. В раунде 3 потерь было 0.
3. Общая первая строка промпта (язык) изменилась и уходит и в REFINEMENT, а wording не перепрогоняли.
4. По-прежнему один прогон на профиль. Разница high/max почти целиком объясняется шумом длины: max потерял About на
   team-role из-за 6 лишних символов в action (266 при лимите 260).

Новые классы ошибок: рерайт стирает факты, которые есть только в заменяемом тексте; About превращается в копию
описания проекта; в «missing» модель советует ссылки и скриншоты внутренних рабочих инструментов. Остаются и на max —
ошибки промпта и схемы.

## Пересчёт (holdout 9, real 2; строгий счёт)

| Мера | R3 high | R4 high, holdout | R4 max, holdout | R4 high, real | R4 max, real |
|---|---:|---:|---:|---:|---:|
| Технически принято (≤330 с) | 9/9 | 9/9 | 9/9 | 2/2 | 2/2 |
| Карточки raw→показано | 0 потерь | **17/19** | **16/17** | 5/5 | 4/4 |
| Строки notes, отброшенные по длине | 0/19 | **2/30** (все 11) | 0/30 | | |
| Strengths заземлены и в пользу студента | 20/25 | 20/25 | **24/25** | 10/10 | 10/10 |
| Shows | 8/9 | 7/9 (+1 потеряна) | 9/10 | 4/4 (+1 потеряна) | 5/5 |
| Missing: один добавимый факт | 7/10 | 6/10 | 6/10 | 4/5 | 3/5 |
| **Карточки C1–C4** | 12/29 (41%) | **15/17 (88%)** | 12/16 (75%) | 5/5 | 4/4 |
| **Start here** | 2/9 | **6/9** | **7/9** | 2/2 | 2/2 |
| Карточка конфликта показана | 1/1 | **0/1** | 1/1 | — | — |
| B2 (профили) | 2–3/9 | 1/9 | 0/9 | 0/2 | 0/2 |
| Вопросы Q1–Q3 | 10/13 | 6/7 | 3/5 | — | — |
| Вопросы с вариантами: выдано / прошло | 0 | 0 | 1 / 0 | — | — |
| Утечка внутренних слов / ссылки между карточками | 2 / 2 | 0 / 0 | 0 / 0 | 0 | 0 |
| Одна проблема — две карточки | 2 | 0 | 1 (humanities) | 0 | 0 |
| Одна строка — один язык | нарушено | да | да | да | да |
| Рерайт стёр уникальный факт | — | 2/9 | 2/7 | 0/1 | 0/1 |
| Рерайты ≥350 символов (сервер выбрасывает >360) | — | 1 | 1 | 1 | 2 |
| About как Start here | — | 5/9 | 7/9 | 2/2 | 2/2 |

Детали строгого счёта: high C-провалы — team-role r2 (мелкая деталь прогона), period-conflict r2 («bar chart of
sign-in counts, March–April 2025», B2). max — strong r1 «Put the stack…», team-role r2, humanities r2 (повтор r1),
period-change r1 (About → список навыков, стёрт майский итог). Strengths high — ремарки и спорное значение
(«report April 2025 at exactly 18 visits»). Shows — high team-role «Wrote the help text…» под Frontend; high
period-conflict «April 2025 had exactly 18 visits»; max team-role «Our team made a React app» при «I did not write the
React code». Missing — «X or Y» на обоих; realcv-g max «No link to the code…», «No screenshots or live demo of the
React dashboards» (внутренние инструменты); realcv-a high «No project links…» при ссылке у Dymz. Вопросы —
empty-target high посылка «build», max двойной вопрос и без «if any»; strong max варианты без «partly».

## Находки раунда 4: итог

| # | Находка | Итог | Принцип/заплатка |
|---|---|---|---|
| 1 | Нет модели ценности | Исправлено (побочно: About-монокультура, копипаст) | Принцип |
| 2 | B2-склейки | period-change исправлен; period-conflict осталось на high (заголовок) | Принцип |
| 3 | Противоречия, «per r1» | Исправлено; «та же проблема в двух местах» осталась на max | Правило владельца |
| 4 | Словарь промпта в тексте | Исправлено («reader» в 21/22 reason) | Принцип |
| 5 | Пустые сильные стороны; отбрасывание | Отбрасывания 0; ремарки остались на high 3/25 | S8 принцип, S7 частично |
| 6 | Цитата About | Исправлено | Принцип |
| 7 | Смешение языков | Исправлено | Принцип |
| 8 | Вопросы | Частично; посылка «build» вернулась | — |
| 9 | dimension | Исправлено | Принцип |
| 10 | Заплатки | Исправлено | Принцип |
| — | Новое: потеря карточек по длине | 3 карточки, 2 строки | Регрессия от S2/S9 |

## High против max по профилям

strong — ничья; empty-target — high; skill-delta — high (max: «Data cleaning» вместо OpenRefine); team-role — high
(max потерял About по длине); project-pair — ничья (About с обеими ролями теперь r1); humanities — max (high потерял
About по длине); mixed-language — max; period-conflict — max (high потерял карточку конфликта); period-change — high;
realcv-a — high (чуть); realcv-g — ничья. Max выигрывает 3 (2 — из-за потерь high по длине), проигрывает 4; дороже на
43%, медиана времени +60%. **Production оставлять на `high`.**

Общее для обоих конфигов (провалы промпта/схемы): стирание уникальных фактов, About как копипаст, missing с «X or Y» и
советами ссылок/демо, посылка «build», одна проблема в двух местах (max), ремарки вместо сильных сторон.

## Реальные CV

Оба сильные; 2–3 карточки, все полезные, без B2. About первым — бесспорно; навыки React Native, Django, RabbitMQ —
настоящие пропуски. Max нашёл, что в заголовке работы только компания (переименование «SDU IT Park» с ролью); на
realcv-a ни один конфиг этого не заметил. Пограничный сдвиг метрики: high realcv-g «built admin dashboards … cutting
routine admin work by 30%», а в источнике 30% привязаны к SSE-обновлениям. Вред — в notes (ссылки/скриншоты внутренних
инструментов). Тон max: «You state that … improved API speed by 45%» звучит как недоверие.

## Правки (предложения)

- **П1 (критично), длина.** Промпт, строка 1, после «omit inapplicable optional fields.»: `Every text field has a
  character limit in the schema; an item over any limit is discarded whole, so stay well under it.` Схема:
  `card.observation` → «Why the edit matters to an employer hiring for the target: one or two short sentences, at most
  200 characters; not a list of what is missing.»; `actionable_recommendation` → «The one edit the student makes,
  addressed to them: which text and what to change, at most 230 characters. For a conflict check, both fix paths.»;
  `strength.observation` — в начало «At most 200 characters. »; `shown` → «Up to 120 characters: one action the student
  states, cut to its core clause, with its own numbers, dates and qualifiers; not a plan or an inferred effect.»
- **П2, рерайт стирает уникальные факты.** Заменить «Leave out what the reader does not need, but never a qualifier
  that limits a claim you keep.» на «When copy replaces existing text, keep every fact that appears nowhere else in the
  profile unless the card corrects it; drop only what the profile already says elsewhere, and never a qualifier that
  limits a claim you keep.»
- **П3, About-копипаст.** После «…need no new facts: give ready copy.»: «Copy for one field summarizes what other
  fields say instead of repeating their sentences; a summary is two or three short sentences.» `suggested_rewrite`:
  «up to 360 characters» → «at most 300 characters».
- **П4, notes вне ценности.** `missing` → «Up to 120 characters: the one fact for this field that a reader would most
  want and the student could add today from what they know; one fact, as a plain sentence. Omit if none.» Промпт,
  в конце абзаца ценности: «Apply the same test to what you list as missing.»
- **П5, конфликт протекает в strengths/notes.** «give one manual check card and no other card touching either value.»
  → «give one manual check card; nothing else you write (other cards, strengths, notes) states either value as fact.»
- **П6, посылка «build» и maxItems 2.** «A listed skill, the target or a project title says nothing about how any work
  was done.» → «…says nothing about what the work is, what the student did on it, or how.»; «Ask only for the one fact
  that would turn the card into ready copy.» → «Ask only for the facts, at most two, that would turn the card into
  ready copy.»
- **П7 (только с согласия владельца), одна проблема в двух местах.** После «…keep only the more useful one.»: «A
  problem is what a reader fails to learn; showing the same fact in a second place is the same problem.» Риск: может
  срезать переименование «SDU IT Park».
- **П8, категория вместо инструмента.** `skill.name` → «The tool, language or method as the profile names it, which
  the profile shows the student using and Skills does not list.»
- **П9, ремарки.** `strength.observation`: «that a reader for the target would count in the student's favour» → «that
  counts in the student's favour for the target, stated without comment».
- **П10, «reader» везде.** «a reader hiring for the target» → «an employer hiring for the target» (промпт, 2 места;
  описание observation).

## Почему качает

Длина — скрытый второй рычаг: каждое содержательное требование удлиняет текст, а валидация выбрасывает самые богатые
карточки. Ценность без правила сохранности даёт копипаст и потери. Удалённое как заплатка иногда несло принцип
(посылка «build»). n=1.

## Оценка

1. Перепрогнать wording до подписи (общая первая строка, `src/profile_analysis/assets.py:78–81`).
2. Новые меры: потери raw→показано (блокер для Start here и конфликта), сохранность уникальных фактов, рерайты ≥340,
   missing как добавимый факт, доля About среди Start here.
3. Holdout выработан; нужен свежий набор от агента, не видевшего промпт, с профилями, где About уже хороший.
4. Реальные CV не коммитить; нужны выдуманные двойники их структуры.
5. k=3 для Start here, потерь по длине и конфликта.
6. Рубрика: «stack» не автоматический C2-провал; C1 «рерайт стёр уникальный факт»; A2 «ремарка — не сильная сторона».
7. После правок — только high, 11 анализов + wording; max не повторять, пока потери по длине не станут 0 на high.
