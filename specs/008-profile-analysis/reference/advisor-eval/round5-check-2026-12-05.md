# Round 5 live run and check — 2026-12-05

Prompt: round 5 (round-4 check P1–P10 applied; round-4 assets in `prompt-round4-2026-12-05/`).
Run: reasoning high only, DeepInfra fp8, 11 analyses (9 holdout + realcv-a/realcv-g, not committed) + holdout wording
matrix (9 requests, 2 local), cap $0.08, spent $0.0504. Raw outputs: scratchpad of session `859623698168`,
`eval-round5/high/`, `eval-round5/wording/`, log `eval-round5.log`.

Mechanical (main session, confirmed by the critic): cards raw→shown 22→22 (round 4 high 24→22); no card over a limit;
field notes 29, none over 120 (realcv-a shown 117/115/112); suggested_rewrite 112–277. Time median 79.7 s, max 153.7 s.

Check by `prompt-critic-opus`. Summary of the report as returned.

## Вердикт: не подписывать в этом виде; лучший раунд из всех

Ядро анализа на уровне подписи: потерь карточек 0, карточка конфликта показана, B2 0, уникальные факты при замене не
стираются, Start here строго 7/9 (мягко 9/9), реальные CV годные. Не подписывать по трём причинам: (1) P4 сломал строки
«missing» — все 14 стали обрывками без подлежащего («How many components the internal UI kit … contains.»), ui-spec
требует предложение или «No …» (R4 15/15 → R5 0/14), половина — мелочь, замеры или новая работа; (2) фраза о лимитах в
общей первой строке ложна для REFINEMENT (в его схеме лимитов нет); (3) n=1, у notes/вопросов/шаблонов нет мягкого
лимита. Нужна одна правка описаний и прогон high k=3.

## Пересчёт (строгий; в скобках мягкий)

| Мера | R4 high holdout | R5 high holdout | R4 high real | R5 high real |
|---|---:|---:|---:|---:|
| Принято ≤330 с | 9/9 | 9/9 | 2/2 | 2/2 |
| Карточки raw→показано | 17/19 | **18/18** | 5/5 | 4/4 |
| Notes, отброшенные по длине | 2/30 | **0/19** | — | 0/10 |
| Strengths заземлены, в пользу, без ремарок | 20/25 | 25/28 | 10/10 | 8/8 |
| — «You list …» при описанной работе | — | 9/28 | — | 0/8 |
| Shows | 7/9 (+1 потеряна) | 8/9 | 4/4 (+1) | 5/5 |
| Missing: один ценный добавимый факт | 6/10 | **5/9** | 4/5 | **2/5** |
| Missing: форма по ui-spec | 10/10 | **0/9** | 5/5 | **0/5** |
| Карточки C1–C4 | 15/17 (88%) | 15/18 (83%) (18/18) | 5/5 | 4/4 |
| Start here | 6/9 | **7/9** (9/9) | 2/2 | 2/2 |
| About как Start here | 5/9 | 6/9 | 2/2 | 2/2 |
| Карточка конфликта показана | 0/1 | **1/1** | — | — |
| Значения конфликта как факт в другом месте | — | 0 | — | — |
| B2 | 1/9 | **0/9** | 0/2 | 0/2 |
| Вопросы Q1–Q3 | 6/7 | 7/9 | — | — |
| Одна проблема в двух карточках | 0 | 0 | 0 | 0 |
| Missing дублирует карточку | — | 7/9 | — | 0/5 |
| Рерайт стёр уникальный факт | 2/9 | **0/7** | 0/1 | 0/1 |
| Рерайт потерял квалификатор / намерение → результат | — | 2/7 | — | 0/1 |

Строгие провалы карточек: skill-delta r1 (выпало «practice»), strong r1 («focused on … giving clear error messages» →
«gives clear error messages»), project-pair r2 (action предполагает, что проблемы были). Missing-провалы: два факта в
строке (project-pair, period-conflict, period-change), новая работа (team-role Frontend), мелочи и замеры (realcv-a
Frontend/Mobile, realcv-g Frontend «How much … reduced interface load time»). Ремарки в strengths: 3/28, комментарий
ушёл в заголовки. Shows: team-role Frontend «help text … on a team React app» (второй раунд). Вопросы: empty-target
«What did you personally build or change…» (посылка), project-pair двойной с посылкой.

## Находки R4: итог

P1 длина — исправлено для карточек, не покрыто для notes/вопросов/шаблонов, фраза в общей строке ложна для REFINEMENT.
P2 уникальные факты — исправлено. P3 About-копипаст — частично (на реальных CV настоящая сводка). **P4 missing —
регрессия** (форма 15/15 → 0/14). P5 конфликт — исправлено. P6 вопросы — частично. P7 — выполнено, урона не видно.
P8 имя навыка — исправлено. P9 ремарки — не исправлено. P10 — сделано, вреда нет.

## Предложенные правки

1. **Missing (высокая).** Схема `field_note.missing` → «At most 100 characters. One plain sentence saying what the
   profile does not yet tell an employer about this field ("No project says …"). Hold it to the same test as a card:
   central, surely known to the student, addable today; one gap only. Omit if nothing passes.» Промпт: удалить «Apply
   the same test to what you list as missing.»
2. **Shown (средняя).** `field_note.shown` → «At most 100 characters. One action the student states that is work in
   this field, cut to its core clause, with its own numbers, dates and qualifiers; not a plan or an inferred effect.
   Omit if no stated work belongs to this field.»
3. **Лимиты (средняя).** Удалить фразу о лимитах из строки 1; в конец первого абзаца ANALYSIS: «Each text field states
   its limit in the schema; an item over a limit is discarded whole, so stay well under it.» Мягкие пределы ≈85%:
   question 300→200, options 48→40, template_text 360→300, hint 48→40, example 120→100.
4. **Вопросы (средняя).** «Ask only for the facts, at most two, … "don't know".» → «Ask only for the facts, at most
   two, that would turn the card into ready copy, one fact per question. A question assumes only what the profile
   states: if the profile does not say something happened (the student's part, a result, a problem found), ask whether
   it did or add "if any", so "none", "partly" and "don't know" are natural answers.»
5. **Strengths (низкая).** «With no described work, a listed fact ("You list HTML and CSS") is fine. Never a gap, a
   remark about the profile or praise for wording.» → «A listed fact ("You list HTML and CSS") only when the profile
   describes no work for the target. The title names the work or fact too. Never a gap, a remark about the profile
   (what it gives, reports or states) or praise for wording.»
6. **Имена разделов (низкая).** «Never show card ids, field names, pointers or the terms of these instructions.» →
   «Call each part of the profile by its name on the page (About, Projects, Skills, Studies, Languages); never show
   card ids, pointers, data keys or the terms of these instructions.»
7. **Намерение → результат (по желанию).** «Restate stated facts; do not join…» → «Restate stated facts at their own
   strength (an aim, focus or attempt stays one); do not join…»

## Реальные CV

realcv-a: About — настоящая сводка, обе награды сохранены; карточка Django из R4 пропала (возможно, бюджет «one or two»
съедает навыки); названия-компании снова не замечены; missing Frontend/Mobile — счётные мелочи с оттенком недоверия.
realcv-g: About 274 символа, RabbitMQ — верно; последнее предложение рерайта «Live SSE updates cut routine admin work
by 30%.» без контекста; Frontend missing просит замер времени загрузки.

## Wording vs R3

R5: W1–W3 8/9, FR-023 9/9, диапазоны 4/4, no-send 2/2, guidance на английском. Провал: not-measured — сужение без
опоры («checked that the … filter left all sample bookings visible when the date was empty»). R3 тоже 8/9 (другой
кейс). Связь с общей строкой при n=1 не доказать; правка 3 убирает фактор.

## Почему качает

Правка описания поля меняет и содержание, и форму, а рубрика проверяет только содержание (copy rule из ui-spec в
рубрике нет). Notes генерируются раньше карточек и задают план карточек. Общая первая строка обслуживает две операции.
n=1 и изношенный holdout.

## Оценка

Рубрика: copy rule для notes, мера «missing ≡ карточка», запас до предела ≥10 символов. Прогон: high k=3, 33 анализа
(~$0.145) + wording 1× (~$0.003), желательно 4–5 свежих профилей от агента без доступа к промпту (~$0.06–0.07).
Пороги подписи (объявить до прогона): потерь по длине 0 во всех повторах; конфликт 3/3; B2 0; карточки ≥90%;
Start here ≥8/9 в каждом повторе; missing форма 100%, ценность ≥80%; вопросы ≥90%; wording FR-023 9/9. Max не
перезапускать.
