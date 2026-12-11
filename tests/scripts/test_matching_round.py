import asyncio
import json
from statistics import median

import httpx
import pytest

from src.matching.score import MAX_MATCHES
from src.scripts import matching_round as script
from src.scripts import matching_seed as seed


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


async def test_live_round_uses_one_call_per_student_and_reports_grounding(tmp_path):
    requests = []
    active = False

    async def provider(request):
        nonlocal active
        assert not active
        active = True
        await asyncio.sleep(0)
        body = json.loads(request.content)
        requests.append(body)
        active = False
        if len(requests) == 2:
            return httpx.Response(503, text="invented outage")
        payload = json.loads(body["messages"][1]["content"])
        first, second, third, *_ = payload["opportunities"]
        about = payload["student"]["records"][0]
        description = first["records"][0]
        evidence = {"student": {"source_id": about["source_id"], "field": "about", "quote": about["about"]},
                    "opportunity": {"source_id": description["source_id"], "field": "description",
                                    "quote": description["description"]}}
        bridge = {"reason": "You bring relevant experience.", "evidence": evidence}
        return httpx.Response(200, json={
            "provider": "DeepInfra",
            "usage": {"prompt_tokens": 200, "completion_tokens": 50, "cost": 0.001,
                      "completion_tokens_details": {"reasoning_tokens": 20}},
            "choices": [{"message": {"content": json.dumps({"reasons": [
                {"id": first["id"], "bridge": bridge},
                {"id": second["id"], "bridge": bridge},
                {"id": third["id"], "bridge": None},
            ]})}}],
        })

    summary = await script.run_round(
        out=tmp_path, student_ids=("01", "03"), environment="development", api_key="invented",
        transport=httpx.MockTransport(provider),
    )
    assert len(requests) == summary["expected_calls"] == summary["calls"] == 2
    assert summary == read_json(tmp_path / "summary.json")
    assert all(len(summary["hashes"][asset]) == 64 for asset in ("route", "prompt", "schema"))
    assert read_json(tmp_path / "01" / "request.json") == requests[0]
    assert read_json(tmp_path / "03" / "request.json") == requests[1]
    assert (tmp_path / "03" / "response.txt").read_text() == "invented outage"
    assert read_json(tmp_path / "01" / "response.txt")["provider"] == "DeepInfra"
    one, three = summary["students"]
    assert [entry["student"] for entry in (one, three)] == ["01", "03"]
    assert (one["provider"], one["failure_category"]) == ("DeepInfra", None)
    assert [one[key] for key in ("prompt_tokens", "completion_tokens", "reasoning_tokens", "cost")] == [200, 50, 20, 0.001]
    assert three["failure_category"] == "http_503"
    assert len(one["pairs"]) == len(three["pairs"]) == MAX_MATCHES
    for row, student in ((one, seed.LIVE_STUDENTS[0]), (three, seed.LIVE_STUDENTS[2])):
        assert [(pair["percent"], pair["opportunity"]) for pair in row["pairs"]] == [
            (percent, opp.key) for percent, opp in seed.shown_matches(student)[:MAX_MATCHES]
        ]
    assert [pair["grounding"] for pair in one["pairs"][:4]] == ["ready", "unavailable", "none", "failed"]
    assert one["pairs"][1]["reason"] == "You bring relevant experience."
    assert one["stats"] == {"pairs": 10, "bridges": 2, "null": 1, "bridge_share": 0.2, "ready": 1,
                            "unavailable": 1, "failed": 7, "not_run": 0, "shown_share": 0.1}
    assert one["pairs"][1]["evidence"] == one["pairs"][0]["evidence"]
    durations = [entry["duration_s"] for entry in (one, three)]
    assert summary["totals"] == {
        "pairs": 20, "bridges": 2, "null": 1, "bridge_share": 0.1, "ready": 1,
        "unavailable": 1, "failed": 17, "not_run": 0, "shown_share": 0.05,
        "cost": 0.001, "p50_duration_s": median(durations), "max_duration_s": max(durations),
    }
    report = (tmp_path / "summary.md").read_text(encoding="utf-8")
    assert "http_503" in report and "Bridge share" in report and "You bring relevant experience." in report


async def test_dry_run_writes_all_requests_but_never_calls(tmp_path):
    def provider(request):
        pytest.fail("dry run called provider")

    summary = await script.run_round(
        out=tmp_path, environment="development", api_key="invented", dry_run=True,
        transport=httpx.MockTransport(provider),
    )
    assert summary["expected_calls"] == 10 and summary["calls"] == 0
    assert summary["totals"]["pairs"] == 100
    assert summary["totals"]["p50_duration_s"] is None
    assert summary["totals"]["failed"] == 0  # No provider failures in a dry run.
    assert sorted(path.parent.name for path in tmp_path.glob("*/request.json")) == [f"{i:02d}" for i in range(1, 11)]
    assert not list(tmp_path.glob("*/response.txt"))
    assert all(pair["grounding"] == "not_run" and pair["evidence"] is None
               for student in summary["students"] for pair in student["pairs"])
    request = read_json(tmp_path / "01" / "request.json")
    assert all(set(item) == {"id", "records"}
               for item in json.loads(request["messages"][1]["content"])["opportunities"])


async def test_experience_set_passes_entries_to_the_production_payload_and_shows_the_labelled_opening(tmp_path):
    ids = tuple(script._EXPERIENCE)
    assert ids == ("11", "12", "13", "14", "15", "16")
    summary = await script.run_round(
        out=tmp_path, environment="development", api_key="invented", student_ids=ids, dry_run=True,
    )
    assert summary["calls"] == 0 and summary["expected_calls"] == 6
    for student, row in zip(seed.EXPERIENCE_STUDENTS, summary["students"], strict=True):
        assert student.best in [pair["opportunity"] for pair in row["pairs"]]
        payload = json.loads(read_json(tmp_path / row["student"] / "request.json")["messages"][1]["content"])
        records = payload["student"]["records"]
        entries = [record for record in records if record["kind"] == "experience"]
        assert [(e["role"], e["organisation"], e["period"], e["description"]) for e in entries] == list(student.experiences)
        assert [record["kind"] for record in records].count("about") == (1 if student.about else 0)
    assert "Jun 2026 \u2013 Aug 2026" in json.dumps(read_json(tmp_path / "11" / "request.json"), ensure_ascii=False)


async def test_default_round_stays_the_ten_live_students(tmp_path):
    summary = await script.run_round(out=tmp_path, environment="development", api_key="invented", dry_run=True)
    assert [row["student"] for row in summary["students"]] == [f"{i:02d}" for i in range(1, 11)]


@pytest.mark.parametrize(("environment", "key", "error"), [
    ("production", "invented", "ENVIRONMENT=production"),
    ("development", "", "OPENROUTER_API_KEY is empty"),
    ("development", "  ", "OPENROUTER_API_KEY is empty"),
])
@pytest.mark.parametrize("dry", [False, True])
def test_cli_guards_before_writing_or_calling(environment, key, error, dry, monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("ENVIRONMENT", environment)
    monkeypatch.setenv("OPENROUTER_API_KEY", key)
    target = tmp_path / "not-created"
    assert script.main(["--out", str(target), *(["--dry-run"] if dry else [])]) == 2
    captured = capsys.readouterr()
    assert captured.out == "" and error in captured.err
    assert not target.exists()
