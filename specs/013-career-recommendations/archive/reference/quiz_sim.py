"""Quiz v2 simulator: item bank, scoring, answer-set tests. Prints the markdown item table with --md."""
import sys

# (id, text, {unit: weight})  primary = 2, secondary = 1
ITEMS = [
    ("code-store", "Write code that saves and finds information for an app", {"group:backend": 2}),
    ("code-connect", "Connect two programs so they can send each other data", {"group:backend": 2, "data-engineer": 1}),
    ("page-from-picture", "Turn a drawing of a web page into a working page", {"group:frontend": 2, "ui-ux-designer": 1}),
    ("page-clicks", "Make the buttons and menus of a website respond to clicks", {"group:frontend": 2}),
    ("phone-app", "Make a small app for your own phone", {"group:mobile": 2}),
    ("phone-differences", "Find out why an app looks fine on one phone and broken on another", {"group:mobile": 2, "qa-manual": 1}),
    ("chart-month", "Build a chart that shows what changed this month", {"data-analyst": 2}),
    ("filter-table", "Answer a question by filtering a big table", {"data-analyst": 2}),
    ("guess-from-examples", "Teach a program to guess something from past examples", {"data-scientist": 2}),
    ("pattern-real", "Check whether a pattern in numbers is real or just chance", {"data-scientist": 2, "economist": 1}),
    ("clean-sheet", "Clean up a messy spreadsheet so others can use it", {"data-engineer": 2, "data-analyst": 1}),
    ("nightly-job", "Set up a program that collects new data every night by itself", {"data-engineer": 2, "devops": 1}),
    ("break-app", "Try to break an app on purpose and write down how you did it", {"qa-manual": 2, "qa-automation": 1, "security-analyst": 1}),
    ("spot-mistakes", "Go through a long form and catch every small mistake", {"qa-manual": 2, "accountant-auditor": 1}),
    ("check-script", "Write a script that checks a website still works after every change", {"qa-automation": 2}),
    ("automate-boring", "Turn a boring task you repeat on the computer into a script", {"qa-automation": 2, "devops": 1}),
    ("site-online", "Keep a website running on a server", {"devops": 2, "group:backend": 1}),
    ("site-down", "Find out why a website stopped working in the middle of the night", {"devops": 2, "it-support": 1}),
    ("weak-spot", "Find a weak password or a hole in a system before someone else does", {"security-analyst": 2}),
    ("scam", "Work out how a scam message tricks people", {"security-analyst": 2}),
    ("watch-user", "Watch someone use an app and notice where they get stuck", {"ui-ux-designer": 2, "product-manager": 1}),
    ("sketch-screens", "Sketch the screens of an app before anyone builds it", {"ui-ux-designer": 2}),
    ("pick-feature", "Decide which feature to build first and explain why", {"product-manager": 2, "business-analyst": 1}),
    ("ask-users", "Ask users what annoys them about a product", {"product-manager": 2, "ui-ux-designer": 1}),
    ("draw-process", "Draw how a process works, step by step, as a diagram", {"business-analyst": 2, "logistics": 1}),
    ("write-reqs", "Write down exactly what a new feature must do, so others build the right thing", {"business-analyst": 2, "product-manager": 1}),
    ("fix-relative", "Fix a relative's computer when it stops working", {"it-support": 2}),
    ("office-setup", "Set up the Wi-Fi in a small office", {"it-support": 2, "devops": 1}),
    ("expenses-match", "Record every expense and make sure the totals match", {"accountant-auditor": 2}),
    ("report-rules", "Check that a company's report follows the rules", {"accountant-auditor": 2, "lawyer": 1}),
    ("idea-money", "Work out whether a business idea will make money", {"financial-analyst": 2, "economist": 1}),
    ("compare-invest", "Compare two investments and choose the better one", {"financial-analyst": 2}),
    ("why-prices", "Explain why prices in your city went up", {"economist": 2}),
    ("econ-news", "Follow news about the exchange rate", {"economist": 2, "financial-analyst": 1}),
    ("grow-page", "Run a social media page and grow its followers", {"digital-marketer": 2}),
    ("ad-test", "Test which of two ads gets more clicks", {"digital-marketer": 2, "data-analyst": 1}),
    ("convince", "Convince someone to try a product you believe in", {"sales-bizdev": 2}),
    ("negotiate", "Negotiate a better price", {"sales-bizdev": 2, "logistics": 1}),
    ("interview-hire", "Interview people to choose the right one for a team", {"hr-recruiter": 2}),
    ("newcomer", "Help a newcomer settle into a team", {"hr-recruiter": 2, "teacher": 1}),
    ("route", "Plan a route so a delivery arrives on time", {"logistics": 2}),
    ("stock", "Keep track of stock in a warehouse so nothing runs out", {"logistics": 2, "accountant-auditor": 1}),
    ("plan-deadlines", "Make a plan with deadlines and keep a team on it", {"project-manager": 2}),
    ("event", "Organise an event from start to finish", {"project-manager": 2, "hr-recruiter": 1}),
    ("take-apart", "Take a machine apart to see how it works", {"mechanical-engineer": 2, "electrical-engineer": 1}),
    ("model-part", "Draw a machine part in a 3D program", {"mechanical-engineer": 2, "civil-engineer": 1}),
    ("bridge-weight", "Work out how a bridge holds its weight", {"civil-engineer": 2}),
    ("site-visit", "Watch a building go up on a construction site", {"civil-engineer": 2}),
    ("field-plant", "Work at an oil field outside the city", {"oil-gas-engineer": 2, "mechanical-engineer": 1}),
    ("underground", "Find out where oil lies deep underground", {"oil-gas-engineer": 2}),
    ("wire-circuit", "Wire a circuit that turns on a lamp", {"electrical-engineer": 2}),
    ("city-power", "Find out how a city gets its electricity", {"electrical-engineer": 2, "oil-gas-engineer": 1}),
    ("explain-topic", "Explain a topic to a classmate until they get it", {"teacher": 2}),
    ("prepare-lesson", "Prepare a lesson for a group", {"teacher": 2}),
    ("body", "Work out what is wrong from someone's symptoms", {"physician": 2}),
    ("care-ill", "Look after someone who is ill", {"physician": 2}),
    ("unfair-contract", "Read a contract and find what is unfair in it", {"lawyer": 2}),
    ("debate", "Argue one side in a debate", {"lawyer": 2, "sales-bizdev": 1}),
    ("write-story", "Interview someone and write their story", {"journalist-editor": 2}),
    ("edit-text", "Edit a text so it reads clearly", {"journalist-editor": 2, "translator": 1}),
    ("poster", "Design a logo", {"graphic-designer": 2, "digital-marketer": 1}),
    ("photo-video", "Cut a short video from your clips", {"graphic-designer": 2, "digital-marketer": 1}),
    ("translate", "Translate a text so it sounds natural in another language", {"translator": 2}),
    ("help-visitor", "Help a visitor who doesn't speak your language", {"translator": 2}),
]
SCREENS = 8
UNITS = []
for _, _, w in ITEMS:
    for u in w:
        if u not in UNITS:
            UNITS.append(u)

FLAT_STRONG = 8  # more strong units than this = no separation: "broad"


def screen_of(i):
    # items come in pairs (two primaries of one unit); the pair's items go to screens four apart
    pair, second = divmod(i, 2)
    return (pair % SCREENS + 4 * second) % SCREENS


def screens():
    return [[it for i, it in enumerate(ITEMS) if screen_of(i) == k] for k in range(SCREENS)]


def tiers(units, scores):
    vals = sorted({scores[u] for u in units}, reverse=True)
    return [[u for u in units if scores[u] == v] for v in vals]


def take(tier_list, cap):
    out = []
    for t in tier_list:
        if len(out) + len(t) > cap:
            break
        out += t
    return out


def score(picks):
    """Returns (kind, units, scores). kind: strong | weak | broad | none.
    support(u) = picked items that give u points; a unit counts only if one of them is a main item (2 points).
    strong: support >= 2; weak: support == 1. Ranked by points, whole tiers only, never an arbitrary cut."""
    picks = set(picks)
    ids = {i for i, _, _ in ITEMS}
    assert picks <= ids, picks - ids
    s = {u: 0 for u in UNITS}
    support = {u: 0 for u in UNITS}
    main = {u: False for u in UNITS}
    for i, _, w in ITEMS:
        if i in picks:
            for u, x in w.items():
                s[u] += x
                support[u] += 1
                main[u] = main[u] or x == 2
    strong = [u for u in UNITS if main[u] and support[u] >= 2]
    weak = [u for u in UNITS if main[u] and support[u] == 1]
    if len(strong) > FLAT_STRONG:
        return "broad", [], s
    if strong:
        ts = tiers(strong, s)
        got = take(ts, 3)
        return ("strong", got, s) if got else ("broad", ts[0], s)
    if weak:
        ts = tiers(weak, s)
        got = take(ts, 2)
        return ("weak", got, s) if got else ("broad", ts[0], s)
    return "none", [], s


def because(picks, unit):
    """Every picked item that gave the unit points, main items first."""
    got = [(w[unit], t) for i, t, w in ITEMS if i in set(picks) and unit in w]
    return [t for _, t in sorted(got, key=lambda x: -x[0])]


SETS = {
    "nothing": [],
    "sparse: phone app + fix relative": ["phone-app", "fix-relative"],
    "sparse: one pick": ["poster"],
    "sparse: three scattered": ["phone-app", "body", "route"],
    "engineering student": ["take-apart", "model-part", "wire-circuit", "city-power", "field-plant", "bridge-weight"],
    "languages student": ["translate", "help-visitor", "edit-text", "write-story", "explain-topic"],
    "logistics": ["route", "stock", "draw-process", "negotiate", "plan-deadlines"],
    "career change dev -> product design": ["sketch-screens", "watch-user", "ask-users", "poster", "page-from-picture"],
    "generic coder": ["code-store", "page-clicks", "phone-app", "automate-boring"],
    "web front": ["page-from-picture", "page-clicks", "sketch-screens"],
    "finance": ["expenses-match", "report-rules", "idea-money", "compare-invest", "econ-news"],
    "people person": ["interview-hire", "newcomer", "event", "explain-topic", "convince"],
    "medicine": ["body", "care-ill", "explain-topic"],
    "spam all": [i for i, _, _ in ITEMS],
    "devops via related picks": ["site-online", "nightly-job", "office-setup"],
    "logistics main + related": ["route", "negotiate"],
    "duplicates of one pick": ["poster"] * 25,
    "strong + 22 unrelated singles": ["sketch-screens", "watch-user", "ask-users"]
        + ["code-store", "page-clicks", "phone-app", "chart-month", "guess-from-examples", "clean-sheet", "break-app",
           "check-script", "weak-spot", "pick-feature", "draw-process", "fix-relative", "expenses-match",
           "idea-money", "why-prices", "grow-page", "convince", "interview-hire", "route", "plan-deadlines",
           "take-apart", "bridge-weight"],
    "half of every screen": [it[0] for sc in screens() for it in sc[:3]],
}

if __name__ == "__main__":
    if "--md" in sys.argv:
        for k, sc in enumerate(screens(), 1):
            print(f"\n**Screen {k}**\n")
            for i, t, w in sc:
                ws = ", ".join(f"{u} {x}" for u, x in w.items())
                print(f"- `{i}` {t} — {ws}")
        sys.exit()
    print(f"{len(ITEMS)} items, {len(UNITS)} result units, {SCREENS} screens of {len(ITEMS)//SCREENS}")
    for k, sc in enumerate(screens(), 1):
        print(f"  screen {k}: {[u for _, _, w in sc for u in w if w[u] == 2]}")
    bad = []
    for u in UNITS:
        prim = [i for i, _, w in ITEMS if w.get(u) == 2]
        kind, got, _ = score(prim)
        if u not in got or kind != "strong":
            bad.append((u, kind, got))
        if len(prim) < 2:
            bad.append((u, "fewer than 2 primaries", prim))
    print("reachability (both primaries -> strong result incl. unit):", "OK" if not bad else bad)
    for name, p in SETS.items():
        kind, got, s = score(p)
        print(f"\n[{name}] picks={len(p)} -> {kind}: {got}")
        for u in got:
            print(f"    {u} ({s[u]}): because {because(p, u)}")
