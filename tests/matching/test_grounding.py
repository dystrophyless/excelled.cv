import pytest

from src.matching.grounding import judge_reasons

STUDENT = {"records": [
    {"source_id": "s1", "kind": "skill", "name": "Python"},
    {"source_id": "s2", "kind": "project", "title": "Garden Tool", "description": "Garden Tool React prototype"},
    {"source_id": "s3", "kind": "field_preference", "label": "Backend"},
    {"source_id": "s4", "kind": "type_preference", "label": "Internship"},
    {"source_id": "s6", "kind": "about", "about": "I grow vegetables."},
    {"source_id": "s5", "kind": "education", "degree": "Bachelor's", "graduated": False, "study_year": None},
]}
OPPORTUNITIES = [
    {"id": 1, "records": [
        {"source_id": "o1.d", "kind": "description", "description": "Build\n garden tools"},
        {"source_id": "o1.r1", "kind": "required_skill", "name": "Python"},
        {"source_id": "o1.n1", "kind": "nice_skill", "name": "Python"},
        {"source_id": "o1.r2", "kind": "required_skill", "name": "Docker"},
        {"source_id": "o1.f", "kind": "field", "label": "Backend"},
        {"source_id": "o1.t", "kind": "type", "label": "Full-time"},
    ]},
    {"id": 2, "records": [
        {"source_id": "o2.d", "kind": "description", "description": "Build garden tools with Docker"},
    ]},
]
EVIDENCE = {
    "student": {"source_id": "s2", "field": "description", "quote": "Garden Tool React prototype"},
    "opportunity": {"source_id": "o1.d", "field": "description", "quote": "build garden tools"},
}
BRIDGE = {"evidence": EVIDENCE, "reason": "Your Garden Tool React prototype relates to building garden tools."}
ITEM = {"id": 1, "bridge": BRIDGE}


def judge(**changes):
    return judge_reasons(STUDENT, OPPORTUNITIES, {"reasons": [ITEM | {"bridge": BRIDGE | changes}]})[1]


@pytest.mark.parametrize("reason", ["Python fits. Another sentence.", "a" * 201, "", ".", "Python fits.\n"])
def test_invalid_sentence(reason):
    assert judge(reason=reason).status == "unavailable"


@pytest.mark.parametrize("side,support", [
    ("student", {"source_id": "o1.d", "field": "description", "quote": "Build garden tools"}),
    ("opportunity", {"source_id": "o2.d", "field": "description", "quote": "Build garden tools"}),
    ("opportunity", {"source_id": "o1.d", "field": "description", "quote": "Build garden tools with Docker"}),
    ("student", {"source_id": "s2", "quote": "Garden Tool"}),
    ("student", {"source_id": "s2", "field": "kind", "quote": "project"}),
    ("student", {"source_id": "s2", "field": "source_id", "quote": "s2"}),
    ("student", {"source_id": "s2", "field": "title", "quote": "Garden Tool React"}),
    ("student", {"source_id": "s2", "field": "title", "quote": "  "}),
    ("student", {"source_id": "s2", "field": "title"}),
    ("student", {"source_id": "s5", "field": "study_year"}),
    ("student", {"source_id": "s5", "field": "graduated", "quote": "false"}),
])
def test_support_must_address_a_fact_on_the_right_side_and_quote_only_free_text(side, support):
    assert judge(evidence=EVIDENCE | {side: support}).status == "unavailable"


@pytest.mark.parametrize("reason", [BRIDGE["reason"], "Your Node.js work, e.g. a garden app, relates to building tools",
                                   "Your two internships used Python."])
def test_task_bridge_has_no_sentence_content_filters(reason):
    outcome = judge(reason=reason)
    assert outcome.status == "ready"
    assert outcome.evidence == EVIDENCE


def test_education_structured_field_needs_no_quote():
    evidence = EVIDENCE | {"student": {"source_id": "s5", "field": "degree"}}
    assert judge(evidence=evidence, reason="Your Bachelor's studies relate to building garden tools.").status == "ready"


@pytest.mark.parametrize("side,support", [
    ("student", {"source_id": "s1", "field": "name"}),
    ("student", {"source_id": "s3", "field": "label"}),
    ("student", {"source_id": "s4", "field": "label"}),
    ("opportunity", {"source_id": "o1.r1", "field": "name"}),
    ("opportunity", {"source_id": "o1.n1", "field": "name"}),
    ("opportunity", {"source_id": "o1.f", "field": "label"}),
    ("opportunity", {"source_id": "o1.t", "field": "label"}),
])
def test_only_bridge_record_kinds_are_allowed(side, support):
    assert judge(evidence=EVIDENCE | {side: support}).status == "unavailable"


def test_about_and_description_are_addressable_by_their_own_names():
    evidence = EVIDENCE | {"student": {"source_id": "s6", "field": "about", "quote": "I grow vegetables."}}
    assert judge(evidence=evidence, reason="You grow vegetables, which relates to building garden tools.").status == "ready"


def test_missing_duplicates_and_unknown():
    outcomes = judge_reasons(STUDENT, OPPORTUNITIES, {"reasons": [ITEM | {"id": 99}, ITEM | {"bridge": BRIDGE | {"reason": ""}}, ITEM]})
    assert set(outcomes) == {1, 2}
    assert outcomes[1].status == "unavailable"
    assert outcomes[2].status == "failed"


def test_explicit_null_is_terminal_but_missing_item_is_not():
    outcomes = judge_reasons(STUDENT, OPPORTUNITIES, {"reasons": [{"id": 1, "bridge": None}]})
    assert outcomes[1].status == "none"
    assert outcomes[1].reason is None and outcomes[1].evidence is None
    assert outcomes[2].status == "failed"


@pytest.mark.parametrize("reason", [
    "Your work at [link] relates to building garden tools.", "Call [PHONE] about garden tools.",
    "Mail [email] about garden tools.", "[redacted] built garden tools.",
])
def test_reason_cannot_contain_a_mask_token(reason):
    assert judge(reason=reason).status == "unavailable"


@pytest.mark.parametrize("quote", ["Garden", "Garden Tool", "a b", "React"])
def test_quote_must_be_meaningful(quote):
    evidence = EVIDENCE | {"student": {"source_id": "s2", "field": "description", "quote": quote}}
    assert judge(evidence=evidence).status == "unavailable"


@pytest.mark.parametrize("quote", ["Garden Tool React", "tool react prototype", "Garden Tool React prototype"])
def test_quote_of_three_words_or_twelve_characters_is_enough(quote):
    evidence = EVIDENCE | {"student": {"source_id": "s2", "field": "description", "quote": quote}}
    assert judge(evidence=evidence).status == "ready"
