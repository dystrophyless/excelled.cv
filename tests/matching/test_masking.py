"""The matching payload is masked exactly like the profile analysis input (research R3); no database needed."""

import json
from types import SimpleNamespace

import pytest

from src.catalog.enums import Degree
from src.matching.facts import AiOpportunity, build_ai_payload
from src.profile_analysis.inputs import private_literals

NAME = "John A. Smith"
PRIVATE = {
    "redacted": ["Almaty", "john-cv-final.pdf"],
    **private_literals(
        email="account-only@fictional.example", phone="+7 999 123 45 67", whatsapp="87771112233",
        telegram="sk8er_zoe", links=("https://linkedin.com/in/zoe-lin", "https://github.com/zoe-gh", "https://zoe-site.example"),
    ),
}


def payload(about=None, project="", description="", *, name=NAME, private=PRIVATE):
    profile = SimpleNamespace(
        full_name=name, degree=Degree.bachelor, university="Orbit University", major="Informatics",
        study_year=3, graduated=False, about=about,
    )
    body = build_ai_payload(profile, [("Plain title", project)], [AiOpportunity(1, description)], private=private)
    records = body["student"]["records"]
    return (records[0]["about"] if about is not None else None), records[-2]["description"], \
        body["opportunities"][0]["records"][0]["description"]


@pytest.mark.parametrize("text,leaked", [
    ("Reach me as sk8er_zoe on Telegram", "sk8er_zoe"),
    ("My GitHub zoe-gh has the code", "zoe-gh"),
    ("I live in Almaty and study", "almaty"),
    ("See john-cv-final.pdf for details", "john-cv-final"),
    ("call+7 999 123 45 67ext 12", "999"),
    ("tel202-555-0104x12 after noon", "555"),
    ("phone: 87771112233.", "87771112233"),
    ("write to account-only@fictional.example", "fictional.example"),
    ("see http://[2001:db8::1]/x and user@[10.0.0.1]", "2001"),
])
def test_stored_and_shaped_private_values_never_survive(text, leaked):
    for out in payload(about=text, project=text, description=text):
        assert leaked not in out.casefold()


def test_a_domain_equal_to_a_skill_name_is_still_masked():
    assert payload(about="Site: ivanpetrov.dev and nodejs.org")[0] == "Site: [link] and [link]"


def test_dates_years_large_numbers_and_technologies_survive():
    text = "In 2019-2023 and since 01.09.2020 we served 3 000 000 users with Chart.js, Node.js and Vue.js"
    assert payload(about=text, project=text, description=text) == (text, text, text)


def test_one_letter_name_token_does_not_corrupt_quotes():
    text = "I wrote a parser, and a report. I think A is fine"
    assert payload(about=text)[0] == text
    assert payload(about="John A. Smith led it")[0] == "[redacted] led it"


def test_description_is_masked_with_the_students_name_and_contacts():
    out = payload(description="Ask John Smith, sk8er_zoe or +7 999 123 45 67 about Chart.js")[2]
    assert out == "Ask [redacted] [redacted], [link] or [phone] about Chart.js"


def test_payload_is_masked_deterministically_with_analysis_tokens():
    text = "Mail a@b.example or @zoe_handle or https://x.example/p"
    assert payload(about=text)[0] == "Mail [email] or [link] or [link]"
    assert json.dumps(payload(about=text)) == json.dumps(payload(about=text))
