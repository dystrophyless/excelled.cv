import pytest

from src.matching.scrub import scrub


@pytest.mark.parametrize(
    "text",
    [
        "student+portfolio@fictional.example",
        "+7 (700) 123-45-67",
        "(800) 123 4567",
        "123 456 7890",
        "https://github.com/orbit-example?tab=projects",
        "portfolio.fictional.example/projects",
        "例え.テスト/path",
        "@orbit_example",
        "@orbit.demo",
        "www.orbit@fictional.example",
        '"invented student"@fictional.example',
        "123/456/7890",
        "https://fictional.example/Project_(Example)/private",
    ],
)
def test_contact_details_are_removed(text):
    assert scrub(f"Demo: {text}!") == "Demo: [removed]!"


def test_name_tokens_match_case_diacritics_and_hyphenated_parts():
    assert scrub("ANNA, José and DU PRÉ", "Ánna José Du-Pré") == (
        "[removed], [removed] and [removed] [removed]"
    )
    assert scrub("Groß, GROSS, Grossman, Joann and naïve", "Groß Joann") == (
        "[removed], [removed], Grossman, [removed] and naïve"
    )


def test_non_contact_text_and_original_spelling_survive():
    text = "Café project uses Python 3.13 and C++. Studied in 2025."
    assert scrub(text, "Ánna Du-Pré") == text


@pytest.mark.parametrize("name", ["Node.js", "Vue.js", "Next.js", "ASP.NET", "Socket.IO", "D3.js"])
def test_only_bare_catalogue_spelling_is_preserved(name):
    text = f"I use {name.swapcase()}."
    assert scrub(text, skill_names={name.casefold()}) == text
    assert scrub(text) == "I use [removed]."


@pytest.mark.parametrize("contact", [
    "nodejs.org", "my-portfolio.dev", "https://node.js/x", "www.example.kz",
    "node.js/x", "node.js:9000", "node.js?x", "node.js#x", "www.node.js", "me@node.js", "@node.js",
    "NODE.JS.invalid", "not-node.js", "node.js./x", "node.js.:9000",
])
def test_contacts_stay_masked_with_a_catalogue_allowlist(contact):
    assert scrub(f"See ({contact}).", skill_names={"node.js", "asp.net", "www.example.kz"}) == "See ([removed])."


def test_allowed_name_cannot_override_full_name_masking():
    assert scrub("Node.js by NODE Sample", "Node Sample", skill_names={"node.js"}) == "[removed].js by [removed] [removed]"


def test_protocol_relative_url_does_not_unmask_known_host():
    assert scrub("See //node.js.", skill_names={"node.js"}) == "See [removed]."
