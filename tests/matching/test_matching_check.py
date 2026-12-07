import json

import httpx
import pytest

from src.scripts import matching_check as check
from src.scripts.matching_seed import LIVE_STUDENTS


def _row(position, key, source="skills", sentence=None, evidence=None):
    return check.Row(position, 100 + position, key, 60, source, sentence, evidence)


def _result(student, best, keys, ai=(), calls=1, cost=0.001):
    result = check.StudentResult(student, f"s{student}@x", best)
    result.rows = [_row(i, key, "ai" if i in ai else "skills", f"Sentence {student}-{i}" if i in ai else None,
                        {"student": {"quote": "q1"}, "opportunity": {"quote": "q2"}} if i in ai else None)
                   for i, key in enumerate(keys, start=1)]
    result.calls = [check.CallRecord(200, 1000, 100, 20, cost) for _ in range(calls)]
    return result


def test_report_math_and_markdown():
    results = [
        _result("01", "a", ["a", "b", "c", "d"], ai={1, 2}),            # best first
        _result("02", "c", ["a", "b", "c", "d"], ai={3}),               # best third: still counts
        _result("03", "d", ["a", "b", "c", "d"], ai=set(), calls=0),    # best fourth: miss, no call
        _result("04", "z", ["a", "b"], ai={1}),                         # best absent: miss
    ]
    summary = check.summarize(results, max_calls=12, expected_calls=4)
    assert summary["sc001"] == {"hits": 2, "students": 4, "min_share": 0.8, "passed": False}
    assert summary["sc007"]["ai_shown"] == 4 and summary["sc007"]["matches"] == 14
    assert summary["sc007"]["share"] == pytest.approx(4 / 14) and not summary["sc007"]["passed"]
    assert summary["calls"] == 3
    assert summary["totals"] == {"prompt_tokens": 3000, "completion_tokens": 300, "reasoning_tokens": 60, "cost": pytest.approx(0.003)}
    assert [item["opportunity_id"] for item in summary["sentences"]] == [101, 102, 103, 101]
    text = check.render_markdown(summary)
    assert "SC-001: best fit in the first three rows for 2/4" in text and "FAIL" in text
    assert "student 01, opportunity id 101" in text and "student: 'q1'; opportunity: 'q2'" in text


def test_pass_thresholds():
    ten = [_result(f"{i:02d}", "a", ["a", "b"], ai={1, 2}) for i in range(10)]
    summary = check.summarize(ten, max_calls=12, expected_calls=10)
    assert summary["sc001"]["passed"] and summary["sc007"]["passed"] and summary["sc007"]["share"] == 1.0
    ten[0] = _result("00", "b", ["x", "y", "z", "a", "b"])
    ten[1] = _result("01", "b", ["x", "y", "z", "a", "b"])
    assert check.summarize(ten, max_calls=12, expected_calls=10)["sc001"]["passed"]  # exactly 8/10
    ten[2] = _result("02", "b", ["x", "y", "z", "a", "b"])
    assert not check.summarize(ten, max_calls=12, expected_calls=10)["sc001"]["passed"]


async def test_transport_records_usage_and_enforces_cap():
    sent = []

    def handler(request):
        sent.append(request)
        return httpx.Response(200, json={"usage": {"prompt_tokens": 700, "completion_tokens": 90, "cost": 0.0004,
                                                   "completion_tokens_details": {"reasoning_tokens": 30}}})

    transport = check.RecordingTransport(httpx.MockTransport(handler), max_calls=2)
    async with httpx.AsyncClient(transport=transport) as client:
        for _ in range(2):
            assert (await client.post("https://example.test/", json={})).status_code == 200
        with pytest.raises(check.CapReached):
            await client.post("https://example.test/", json={})
    assert len(sent) == 2 and transport.sent == 2
    assert transport.records[0].prompt_tokens == 700 and transport.records[0].reasoning_tokens == 30
    assert transport.records[1].cost == pytest.approx(0.0004)


async def test_check_students_attributes_calls_and_stops_at_cap():
    def handler(request):
        return httpx.Response(200, json={"usage": {"prompt_tokens": 10, "completion_tokens": 1, "cost": 0.1}})

    transport = check.RecordingTransport(httpx.MockTransport(handler), max_calls=2)
    client = httpx.AsyncClient(transport=transport)

    async def run_one(student):
        await client.post("https://example.test/", json={})
        return check.StudentResult(student, "e", "a")

    results = await check.check_students(["01", "02", "03", "04"], run_one, transport)
    await client.aclose()
    assert [r.student for r in results] == ["01", "02"] and transport.sent == 2
    assert all(len(r.calls) == 1 and r.calls[0].cost == 0.1 for r in results)


def test_refusal():
    assert check.refusal("development", "postgresql+psycopg://u:p@localhost/novio") is None
    assert check.refusal("development", "postgresql+psycopg://u:p@127.0.0.1:5432/novio") is None
    assert "ENVIRONMENT" in check.refusal("production", "postgresql+psycopg://u:p@localhost/novio")
    refused = check.refusal("development", "postgresql+psycopg://u:secretpw@db.example.com/novio")
    assert "production" in refused and "secretpw" not in refused


def test_dry_run_estimates_without_network(monkeypatch, capsys):
    info = check.estimate()
    assert info["calls"] == len(LIVE_STUDENTS) == 10 and info["cost_ceiling_usd"] > 0 and info["prompt_tokens"] > 1000
    assert check.estimate(max_calls=4)["calls"] == 4
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.setattr(httpx.AsyncClient, "send", lambda *a, **k: pytest.fail("network used"))
    assert check.main(["--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "Would make 10 OpenRouter calls" in out and "DRY RUN" in out


def test_dry_run_refuses_in_production(monkeypatch, capsys):
    monkeypatch.setenv("ENVIRONMENT", "production")
    assert check.main(["--dry-run"]) == 2
    assert "ENVIRONMENT" in capsys.readouterr().err


def test_write_report(tmp_path):
    summary = check.summarize([_result("01", "a", ["a"], ai={1})], max_calls=12, expected_calls=1)
    check.write_report(tmp_path, summary)
    assert json.loads((tmp_path / "check.json").read_text(encoding="utf-8"))["sc001"]["hits"] == 1
    assert "Shown AI sentences" in (tmp_path / "check.md").read_text(encoding="utf-8")
