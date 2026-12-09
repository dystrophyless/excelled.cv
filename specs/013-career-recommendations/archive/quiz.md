# Direction quiz — v2 (rewritten after design critique round 3, scoring revised after round 4)

Purpose: help a student who has filled nothing, or is unsure, find directions they might enjoy
(research: [research-products.md](./research-products.md)). No AI and no profile data; the server scores the answers.
Answers are not stored. Only the directions the student marks as interests are saved.

## What changed from v1, and why

v1 asked for identity labels ("Logical"), school subjects and double-barrelled choices. It forced one pick per
question, and it guessed stacks (React from "a website"). Sparse answers produced confident, specific results, and 9 of
40 directions could not be reached. v2 follows the O*NET Interest Profiler idea instead:

- **Small concrete activities.** Each item is one thing a person could try this week, in plain words, with no
  jargon and no job titles.
- **Pick any.** Each screen asks "Which of these would you enjoy?" and the student may pick any number, including
  none. "None of these" is simply Continue with nothing picked, so there is never a forced or "Not sure" choice.
- **No stack is guessed.** Backend, frontend and mobile are each a **group** result ("Backend development"). The card
  opens the group in Explore, where the student chooses Python / Java / … themselves. Stack-level directions come only
  from the profile or from the student's own pick.
- **Honest strength.** A direction needs two matching picks to be called a match. One pick is shown as a first idea.
  A flat or empty pattern sends the student to Explore and never invents a result.
- **Every result is reachable and tested.** See the answer sets below and
  [reference/quiz_sim.py](./reference/quiz_sim.py).

## Shape

- 8 screens × 8 activities = 64 items, about 2–3 minutes. Screen title: "Which of these would you enjoy?"; hint:
  "Pick any — or none".
- The screens mix fields on purpose. Each screen has items from IT, business, engineering, people and creative work,
  so no student meets a screen that is "not for me".
- The two main items of one result sit on screens four apart (1↔5, 2↔6, 3↔7, 4↔8).
- Controls: Back / Continue on every screen and a progress line ("Screen 3 of 8"). "Exit quiz" keeps the answers in
  the browser session, and coming back resumes on the same screen. The result screen has "Change answers", which
  returns to screen 1 with the picks kept.

## Result units (32)

The 22 IT and 18 non-IT catalogue directions, with the 11 backend/frontend/mobile stack directions folded into 3
groups: `group:backend`, `group:frontend`, `group:mobile`. Every other unit is a catalogue slug.

## Scoring (revised after design critique round 4)

Each item gives **2 points** to its main unit and **1 point** to 0–2 related units. For each unit the scorer counts
**points** and **support**, the number of picked items that give it points. Duplicate picks count once. A unit takes
part only if at least one of its supporting picks is one of its main items, so related points alone never make a
result.

1. **Strong**: support ≥ 2, meaning one main item plus at least one more matching pick. Rank by points and take
   whole tiers from the top while the total stays ≤ 3.
2. **Flat pattern**: more than 8 strong units means the answers do not separate. Result kind **broad**: "You enjoy
   many kinds of work". Explore opens with nothing ranked. A strong result is never thrown away because of the
   number of picks; separation decides.
3. **Weak** (no strong unit): units with support 1. Take whole tiers while the total stays ≤ 2. The result is
   labelled "A first idea — one of your picks fits each".
4. A top tier that is larger than the cap is **broad**, with that tier shown first in Explore as "From your quiz".
5. **None** (no unit with a main pick): "None of these activities stood out", with a link to Explore.

Ties are never broken by catalogue order or by the major.

Each result row shows "Because you picked: …" with **every** pick that gave the direction points, main items
first. The display shows up to 3 and "+N more". So the explanation always matches what was scored.

Each concrete direction has "Add to my interests", which is reversible and opens the Replace dialog at 3 interests,
and "Open" for the role preview. A group result (Backend / Frontend / Mobile development) cannot be saved. Its button is
"Compare backend roles" (etc.), which opens the group in Explore with a plain-language line per stack, so the student
chooses.

## Items (id · text · points)

**Screen 1**

- `code-store` Write code that saves and finds information for an app — group:backend 2
- `pattern-real` Check whether a pattern in numbers is real or just chance — data-scientist 2, economist 1
- `site-online` Keep a website running on a server — devops 2, group:backend 1
- `write-reqs` Write down exactly what a new feature must do, so others build the right thing — business-analyst 2, product-manager 1
- `why-prices` Explain why prices in your city went up — economist 2
- `stock` Keep track of stock in a warehouse so nothing runs out — logistics 2, accountant-auditor 1
- `field-plant` Work at an oil field outside the city — oil-gas-engineer 2, mechanical-engineer 1
- `debate` Argue one side in a debate — lawyer 2, sales-bizdev 1

**Screen 2**

- `page-from-picture` Turn a drawing of a web page into a working page — group:frontend 2, ui-ux-designer 1
- `nightly-job` Set up a program that collects new data every night by itself — data-engineer 2, devops 1
- `weak-spot` Find a weak password or a hole in a system before someone else does — security-analyst 2
- `office-setup` Set up the Wi-Fi in a small office — it-support 2, devops 1
- `grow-page` Run a social media page and grow its followers — digital-marketer 2
- `event` Organise an event from start to finish — project-manager 2, hr-recruiter 1
- `wire-circuit` Wire a circuit that turns on a lamp — electrical-engineer 2
- `edit-text` Edit a text so it reads clearly — journalist-editor 2, translator 1

**Screen 3**

- `phone-app` Make a small app for your own phone — group:mobile 2
- `spot-mistakes` Go through a long form and catch every small mistake — qa-manual 2, accountant-auditor 1
- `watch-user` Watch someone use an app and notice where they get stuck — ui-ux-designer 2, product-manager 1
- `report-rules` Check that a company's report follows the rules — accountant-auditor 2, lawyer 1
- `convince` Convince someone to try a product you believe in — sales-bizdev 2
- `model-part` Draw a machine part in a 3D program — mechanical-engineer 2, civil-engineer 1
- `explain-topic` Explain a topic to a classmate until they get it — teacher 2
- `photo-video` Cut a short video from your clips — graphic-designer 2, digital-marketer 1

**Screen 4**

- `chart-month` Build a chart that shows what changed this month — data-analyst 2
- `automate-boring` Turn a boring task you repeat on the computer into a script — qa-automation 2, devops 1
- `pick-feature` Decide which feature to build first and explain why — product-manager 2, business-analyst 1
- `compare-invest` Compare two investments and choose the better one — financial-analyst 2
- `interview-hire` Interview people to choose the right one for a team — hr-recruiter 2
- `site-visit` Watch a building go up on a construction site — civil-engineer 2
- `body` Work out what is wrong from someone's symptoms — physician 2
- `help-visitor` Help a visitor who doesn't speak your language — translator 2

**Screen 5**

- `code-connect` Connect two programs so they can send each other data — group:backend 2, data-engineer 1
- `guess-from-examples` Teach a program to guess something from past examples — data-scientist 2
- `site-down` Find out why a website stopped working in the middle of the night — devops 2, it-support 1
- `draw-process` Draw how a process works, step by step, as a diagram — business-analyst 2, logistics 1
- `econ-news` Follow news about the exchange rate — economist 2, financial-analyst 1
- `route` Plan a route so a delivery arrives on time — logistics 2
- `underground` Find out where oil lies deep underground — oil-gas-engineer 2
- `unfair-contract` Read a contract and find what is unfair in it — lawyer 2

**Screen 6**

- `page-clicks` Make the buttons and menus of a website respond to clicks — group:frontend 2
- `clean-sheet` Clean up a messy spreadsheet so others can use it — data-engineer 2, data-analyst 1
- `scam` Work out how a scam message tricks people — security-analyst 2
- `fix-relative` Fix a relative's computer when it stops working — it-support 2
- `ad-test` Test which of two ads gets more clicks — digital-marketer 2, data-analyst 1
- `plan-deadlines` Make a plan with deadlines and keep a team on it — project-manager 2
- `city-power` Find out how a city gets its electricity — electrical-engineer 2, oil-gas-engineer 1
- `write-story` Interview someone and write their story — journalist-editor 2

**Screen 7**

- `phone-differences` Find out why an app looks fine on one phone and broken on another — group:mobile 2, qa-manual 1
- `break-app` Try to break an app on purpose and write down how you did it — qa-manual 2, qa-automation 1, security-analyst 1
- `sketch-screens` Sketch the screens of an app before anyone builds it — ui-ux-designer 2
- `expenses-match` Record every expense and make sure the totals match — accountant-auditor 2
- `negotiate` Negotiate a better price — sales-bizdev 2, logistics 1
- `take-apart` Take a machine apart to see how it works — mechanical-engineer 2, electrical-engineer 1
- `prepare-lesson` Prepare a lesson for a group — teacher 2
- `poster` Design a logo — graphic-designer 2, digital-marketer 1

**Screen 8**

- `filter-table` Answer a question by filtering a big table — data-analyst 2
- `check-script` Write a script that checks a website still works after every change — qa-automation 2
- `ask-users` Ask users what annoys them about a product — product-manager 2, ui-ux-designer 1
- `idea-money` Work out whether a business idea will make money — financial-analyst 2, economist 1
- `newcomer` Help a newcomer settle into a team — hr-recruiter 2, teacher 1
- `bridge-weight` Work out how a bridge holds its weight — civil-engineer 2
- `care-ill` Look after someone who is ill — physician 2
- `translate` Translate a text so it sounds natural in another language — translator 2

## Answer-set tests (output of `reference/quiz_sim.py`)

Reachability: for every one of the 32 units, picking its two main items gives a **strong** result that contains the
unit — OK.

```
[nothing] picks=0 -> none: []

[sparse: phone app + fix relative] picks=2 -> weak: ['group:mobile', 'it-support']
    group:mobile (2): because ['Make a small app for your own phone']
    it-support (2): because ["Fix a relative's computer when it stops working"]

[sparse: one pick] picks=1 -> weak: ['graphic-designer']
    graphic-designer (2): because ['Design a logo']

[sparse: three scattered] picks=3 -> broad: ['group:mobile', 'logistics', 'physician']
    group:mobile (2): because ['Make a small app for your own phone']
    logistics (2): because ['Plan a route so a delivery arrives on time']
    physician (2): because ["Work out what is wrong from someone's symptoms"]

[engineering student] picks=6 -> strong: ['mechanical-engineer', 'electrical-engineer']
    mechanical-engineer (5): because ['Take a machine apart to see how it works', 'Draw a machine part in a 3D program', 'Work at an oil field outside the city']
    electrical-engineer (5): because ['Wire a circuit that turns on a lamp', 'Find out how a city gets its electricity', 'Take a machine apart to see how it works']

[languages student] picks=5 -> strong: ['translator', 'journalist-editor']
    translator (5): because ['Translate a text so it sounds natural in another language', "Help a visitor who doesn't speak your language", 'Edit a text so it reads clearly']
    journalist-editor (4): because ['Interview someone and write their story', 'Edit a text so it reads clearly']

[logistics] picks=5 -> strong: ['logistics']
    logistics (6): because ['Plan a route so a delivery arrives on time', 'Keep track of stock in a warehouse so nothing runs out', 'Draw how a process works, step by step, as a diagram', 'Negotiate a better price']

[career change dev -> product design] picks=5 -> strong: ['ui-ux-designer', 'product-manager']
    ui-ux-designer (6): because ['Watch someone use an app and notice where they get stuck', 'Sketch the screens of an app before anyone builds it', 'Turn a drawing of a web page into a working page', 'Ask users what annoys them about a product']
    product-manager (3): because ['Ask users what annoys them about a product', 'Watch someone use an app and notice where they get stuck']

[generic coder] picks=4 -> broad: ['group:backend', 'group:frontend', 'group:mobile', 'qa-automation']
    group:backend (2): because ['Write code that saves and finds information for an app']
    group:frontend (2): because ['Make the buttons and menus of a website respond to clicks']
    group:mobile (2): because ['Make a small app for your own phone']
    qa-automation (2): because ['Turn a boring task you repeat on the computer into a script']

[web front] picks=3 -> strong: ['group:frontend', 'ui-ux-designer']
    group:frontend (4): because ['Turn a drawing of a web page into a working page', 'Make the buttons and menus of a website respond to clicks']
    ui-ux-designer (3): because ['Sketch the screens of an app before anyone builds it', 'Turn a drawing of a web page into a working page']

[finance] picks=5 -> strong: ['financial-analyst', 'accountant-auditor', 'economist']
    financial-analyst (5): because ['Work out whether a business idea will make money', 'Compare two investments and choose the better one', 'Follow news about the exchange rate']
    accountant-auditor (4): because ['Record every expense and make sure the totals match', "Check that a company's report follows the rules"]
    economist (3): because ['Follow news about the exchange rate', 'Work out whether a business idea will make money']

[people person] picks=5 -> strong: ['hr-recruiter', 'teacher']
    hr-recruiter (5): because ['Interview people to choose the right one for a team', 'Help a newcomer settle into a team', 'Organise an event from start to finish']
    teacher (3): because ['Explain a topic to a classmate until they get it', 'Help a newcomer settle into a team']

[medicine] picks=3 -> strong: ['physician']
    physician (4): because ["Work out what is wrong from someone's symptoms", 'Look after someone who is ill']

[spam all] picks=64 -> broad: []

[devops via related picks] picks=3 -> strong: ['devops']
    devops (4): because ['Keep a website running on a server', 'Set up a program that collects new data every night by itself', 'Set up the Wi-Fi in a small office']

[logistics main + related] picks=2 -> strong: ['logistics']
    logistics (3): because ['Plan a route so a delivery arrives on time', 'Negotiate a better price']

[duplicates of one pick] picks=25 -> weak: ['graphic-designer']
    graphic-designer (2): because ['Design a logo']

[strong + 22 unrelated singles] picks=25 -> strong: ['ui-ux-designer', 'product-manager']
    ui-ux-designer (5): because ['Watch someone use an app and notice where they get stuck', 'Sketch the screens of an app before anyone builds it', 'Ask users what annoys them about a product']
    product-manager (5): because ['Decide which feature to build first and explain why', 'Ask users what annoys them about a product', 'Watch someone use an app and notice where they get stuck']

[half of every screen] picks=24 -> broad: []
```

What the sets show:

- "phone app + fix relative" gives a weak result: `group:mobile` and it-support, each labelled as a first idea. No
  stack is guessed.
- "devops via related picks" (one main item plus two related ones) is strong, and the explanation lists all three.
- "logistics main + related" is strong with both picks named.
- Duplicate picks count once.
- A strong pattern plus 22 unrelated single picks keeps its strong result.
- Three scattered single picks make a three-way tie at the weak cap of 2, so the result is broad and goes to Explore.
- "generic coder" (one pick each for backend, frontend, mobile and automation) is broad. The student chooses in
  Explore, and the quiz does not pick React or Python for them.
- Engineering, languages, logistics, finance, medicine and the career change to product design all land on their
  directions.

These sets become the server's unit tests for the scorer.

## Copy rules

- Plain English, second person, no jargon or job titles in items.
- The result title is "Directions you might enjoy", never "Your career".
- The weak and broad results say plainly how much the answers tell: "A first idea" or "You enjoy many kinds of
  work".
