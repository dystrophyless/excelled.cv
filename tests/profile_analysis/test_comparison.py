import json
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr, ValidationError

from src.config import settings
from src.profile_analysis import comparison


@pytest.fixture(autouse=True)
def _clean_tables():
    # These tests use mocked profile inputs and a temporary SQLite history.
    pass


@pytest.fixture(autouse=True)
def _database():
    pass


_TEMPLATE_PARTS = [
    {"text": "Built tools for "},
    {"hint": "intended users", "example": "library volunteers", "from_profile": True},
    {"text": " to "},
    {"hint": "purpose", "example": "track loans", "from_profile": False},
    {"text": "."},
]


@pytest.mark.parametrize("parts", [
    [{"text": "No blanks."}],
    [],
    [{"hint": "purpose", "example": "track loans"}],
    [{"hint": "purpose", "example": "track loans", "from_profile": "false"}],
    [{"text": "Extra key", **_TEMPLATE_PARTS[1]}],
    [_TEMPLATE_PARTS[1], {"text": 42}],
    [_TEMPLATE_PARTS[1] | {"example": "x" * 121}],
])
def test_invalid_template_structure_drops_only_the_template(parts):
    template = {"parts": parts}
    with pytest.raises(ValidationError):
        comparison.Template.model_validate(template)
    item = comparison.Recommendation.model_validate({
        "id": "r1", "title": "Describe the tools", "observation": "The audience is unclear.",
        "rationale": "The reader needs context.", "actionable_recommendation": "Name the audience.",
        "suggested_rewrite": None, "suggested_template": template, "evidence": [],
    })
    assert item.suggested_template is None
    assert item.title == "Describe the tools"


def test_comparison_is_explicitly_local(monkeypatch):
    monkeypatch.setattr(settings, "profile_analysis_compare", True)
    monkeypatch.setattr(settings, "environment", "production")
    assert not comparison.enabled()
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "frontend_origin", "https://example.org")
    assert not comparison.enabled()
    monkeypatch.setattr(settings, "frontend_origin", "http://localhost:5173")
    assert comparison.enabled()


def test_comparison_reads_the_active_prompt_for_each_request(monkeypatch, tmp_path):
    routes_dir = tmp_path / "novio-profile-benchmark-review"
    routes_dir.mkdir()
    (routes_dir / "routes.json").write_text("[]", encoding="utf-8")
    monkeypatch.setattr(comparison, "EXPERIMENTS", tmp_path)
    monkeypatch.setattr(comparison, "ADVISOR", tmp_path)
    (tmp_path / "response-schema.json").write_text("{}", encoding="utf-8")
    path = tmp_path / "system-prompt.txt"
    path.write_text("First version", encoding="utf-8")
    assert comparison.assets()[0] == "First version\n\n{}"
    path.write_text("Second version", encoding="utf-8")
    assert comparison.assets()[0] == "Second version\n\n{}"


@pytest.mark.asyncio
async def test_openrouter_repeat_sends_one_unchanged_profile_per_selection():
    calls = []

    def provider(request):
        calls.append(json.loads(request.content))
        assert request.headers["Authorization"] == "Bearer test-key"
        return httpx.Response(200, json={
            "model": calls[-1]["model"],
            "choices": [{"message": {"content": json.dumps({
                "profile_summary": "The profile describes an inventory tool.",
                "overall_gap": None,
                "field_notes": [],
                "professional_orientation": None,
                "strengths": [],
                "recommendations": [],
                "missing_information": [],
                "inconsistencies": [],
            })}, "finish_reason": "stop"}],
        })

    payload = {
        "university": "Test University", "degree": "Bachelor's", "major": "Information Systems",
        "study_year": 3, "graduated": False, "gpa": None, "about": "I build tools for libraries.",
        "projects": [{"title": "Inventory", "description": "Tracked books."}], "skills": ["Python"],
        "languages": [], "fields": ["Backend"], "position_types": ["Full-time"], "demand": {},
    }
    transport = httpx.MockTransport(provider)
    for model in ("deepseek", "qwen", "oss", "glm", "deepseek"):
        result = await comparison.analyze(payload, model, SecretStr("test-key"), transport=transport)
        assert result.analysis is not None
        assert result.analysis.recommendations == []

    assert len(calls) == 5
    assert calls[0] == calls[-1]
    assert all(call["messages"] == calls[0]["messages"] for call in calls)
    assert calls[1]["provider"]["only"] == ["alibaba"]
    assert not calls[1]["provider"]["allow_fallbacks"]
    assert "max_tokens" not in calls[1]
    assert "tools" not in calls[1]
    user = json.loads(calls[1]["messages"][1]["content"])
    assert user["operation"] == "analysis"
    assert user["student_data"]["profile"]["projects"] == payload["projects"]
    assert set(user["student_data"]["profile"]).isdisjoint({"fields", "position_types", "demand"})
    assert user["target_fields"] == ["Backend"]


@pytest.mark.asyncio
async def test_analysis_returns_profile_gap_chosen_directions_and_full_verified_bullets():
    bullet = ("Engineered an asynchronous PDF-analysis pipeline with Celery/RabbitMQ and Redis-backed SSE, "
              "offloading LLMWhisperer extraction from FastAPI requests while streaming progress and requeuing "
              "worker-lost tasks.")
    project = "/student_data/profile/projects/0"
    description = project + "/description"
    recommendation = {
        "id": "r1", "title": "Explain the retry behavior", "observation": "The retry condition is unclear.",
        "rationale": "It helps show how queues are handled.", "actionable_recommendation": "Name the retry condition.",
        "suggested_rewrite": None, "suggested_template": None, "source_field": project,
        "evidence": [{"source_field": description, "excerpt": bullet.split(" SSE")[0]},
                     {"source_field": description, "excerpt": "Invented string."}],
    }
    link_recommendation = recommendation | {
        "id": "r2", "title": "Add a repository link", "requested_detail": "project_link",
    }
    directions = [
        {"field": "DevOps", "shown": None, "missing": "How you deployed it."},
        {"field": "backend", "shown": "You built background PDF processing.", "missing": None},
        {"field": "Data Science", "shown": "Unselected.", "missing": None},
        {"field": "Backend", "shown": "Duplicate.", "missing": None},
    ]

    def provider(request):
        wire = json.loads(request.content)
        user = json.loads(wire["messages"][1]["content"])
        assert user["student_data"]["profile"]["projects"][0]["has_link"] is True
        output = {
            "profile_summary": "You built background PDF processing.",
            "overall_gap": "The testing approach is unclear.",
            "professional_orientation": None,
            "field_notes": directions,
            "strengths": [],
            "recommendations": [recommendation, link_recommendation,
                                link_recommendation | {"id": "r3", "source_field": project[:-1] + "1", "evidence": []}],
            "missing_information": [{"recommendation_id": "r2", "information_needed": "A repository link."}],
            "inconsistencies": [],
        }
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(output)}, "finish_reason": "stop"}]})

    payload = {
        "university": "Test University", "degree": "Bachelor's", "major": "Information Systems",
        "study_year": 3, "graduated": False, "gpa": None, "about": None, "skills": [], "languages": [],
        "projects": [{"title": "PDF tools", "description": f"- An unrelated bullet.\n- {bullet}\n- Another action.",
                      "has_link": True},
                     {"title": "Inventory", "description": "Tracked books.", "has_link": False}],
        "fields": ["Backend", "Frontend", "DevOps"], "position_types": [], "demand": {},
    }
    result = await comparison.analyze(payload, "qwen", SecretStr("test-key"), transport=httpx.MockTransport(provider))
    assert result.analysis is not None
    assert result.analysis.overall_gap == "The testing approach is unclear."
    assert [note.field for note in result.analysis.field_notes] == payload["fields"]
    assert result.analysis.field_notes[0].shown == "You built background PDF processing."
    assert result.analysis.field_notes[1].shown is result.analysis.field_notes[1].missing is None
    assert result.analysis.field_notes[2].missing == "How you deployed it."
    assert [item.id for item in result.analysis.recommendations] == ["r1", "r3"]
    assert result.analysis.missing_information == []
    assert result.analysis.recommendations[0].evidence == [comparison.Evidence(source_field=description, excerpt=bullet)]


@pytest.mark.parametrize(
    "status, available, requested_detail, copy, keep_rewrite, keep_template, refinable",
    [
        ("partial", True, None, "both", False, True, True),
        ("insufficient", False, None, "both", False, True, False),
        ("sufficient", False, None, "both", True, False, False),
        ("sufficient", True, None, "both", False, True, False),
        ("partial", True, "project_link", "both", False, True, False),
        (None, True, None, "both", False, True, False),
        ("sufficient", False, None, "omitted", False, False, False),
        ("sufficient", False, None, "blank", False, True, False),
        ("sufficient", False, None, "legacy", False, False, False),
    ],
)
@pytest.mark.asyncio
async def test_analysis_normalizes_recommendation_copy_and_refinement(
    status, available, requested_detail, copy, keep_rewrite, keep_template, refinable,
):
    original = "Tracked books."
    pointer = "/student_data/profile/projects/0/description"
    rewrite = "Cut processing time by 25%."
    template = {"parts": [{"text": "Cut processing time by "},
                          {"hint": "measured reduction", "example": "25%", "from_profile": False},
                          {"text": "."}]}
    question = {"question": "What reduction did you measure?", "dimension": "quantification"}
    target = {"kind": "replace_field", "path": pointer, "original_text": original}
    recommendation = {
        "id": "r1", "title": "Describe the impact", "observation": "No outcome is stated.",
        "rationale": "Helps explain the contribution.", "actionable_recommendation": "Add a measured result.",
        "evidence": [{"source_field": pointer, "excerpt": original}], "source_field": pointer,
        "evidence_status": status, "edit_target": target, "requested_detail": requested_detail,
        "refinement_available": available, "refinement_questions": [question, question],
    }
    if copy != "omitted":
        recommendation["suggested_rewrite"] = {"both": rewrite, "blank": " \n "}.get(copy)
        recommendation["suggested_template"] = "Cut time by [reduction]." if copy == "legacy" else template
    output = {"profile_summary": "Built an inventory tool.", "overall_gap": None, "field_notes": [],
              "professional_orientation": None, "strengths": [], "recommendations": [recommendation],
              "missing_information": [], "inconsistencies": []}

    def provider(_):
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(output)}, "finish_reason": "stop"}]})

    payload = dict.fromkeys(comparison.PROFILE_KEYS) | {
        "fields": [], "projects": [{"description": original, "has_link": False}],
    }
    result = await comparison.analyze(payload, "qwen", SecretStr("test-key"), transport=httpx.MockTransport(provider))
    assert result.analysis is not None
    item, = result.analysis.recommendations
    assert item.id == "r1"
    assert item.suggested_rewrite == (rewrite if keep_rewrite else None)
    if keep_template:
        assert isinstance(item.suggested_template, comparison.Template)
        assert item.suggested_template.model_dump() == template
    else:
        assert item.suggested_template is None
    assert item.edit_target.model_dump(exclude_none=True) == (target if keep_rewrite else {"kind": "no_edit"})
    assert item.refinement_available is refinable
    assert [item.model_dump() for item in item.refinement_questions] == ([question] if refinable else [])


@pytest.mark.parametrize("overview", [{}, {"field_notes": [], "overall_gap": None, "profile_summary": "Word " * 50}])
@pytest.mark.asyncio
async def test_new_attempt_does_not_accept_legacy_or_overlong_overviews(overview):
    output = {
        "profile_summary": "Built a tool.", "professional_orientation": None, "strengths": [],
        "recommendations": [], "missing_information": [], "inconsistencies": [],
    } | overview

    def provider(_):
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(output)}, "finish_reason": "stop"}]})

    payload = dict.fromkeys(comparison.PROFILE_KEYS) | {"fields": []}
    result = await comparison.analyze(payload, "deepseek", SecretStr("test-key"), transport=httpx.MockTransport(provider))
    assert result.analysis is None


@pytest.mark.parametrize("legacy_template", ["Built [worker type].", None])
def test_history_loads_legacy_and_omitted_copy(tmp_path, legacy_template):
    from src.profile_analysis import comparison_history

    pointer = "/student_data/profile/projects/0/description"
    bullet = "Built extraction workers in Celery.\r\n  Added progress events and retry on worker loss."
    snapshot = {"student_data": {"profile": {"projects": [
        {"description": f"- Earlier work.\r\n- {bullet}\r\n- A different feature."},
    ]}}}
    owner = (17, 42, "2026-01-01T00:00:00+00:00")
    history = comparison_history.History(tmp_path / "legacy.sqlite3")
    run_id = history.start(owner, "qwen")
    result = comparison.Result.model_validate({
        "run_id": run_id, "model": "qwen", "actual_model": None, "provider": None, "finish_reason": "stop",
        "elapsed_seconds": 0, "profile_fingerprint": "synthetic", "content": None, "usage": {},
        "analysis": {
            "profile_summary": "Built a PDF pipeline.", "professional_orientation": None, "strengths": [],
            "recommendations": [{
                "id": "r1", "title": "Describe the tests", "observation": "No tests are described.",
                "rationale": "Shows how it was checked.", "actionable_recommendation": "Name a test case.",
                **({"suggested_template": legacy_template} if legacy_template is not None else {}),
                "evidence": [{"source_field": pointer, "excerpt": "progress events and retry"}],
            }],
            "missing_information": [], "inconsistencies": [],
        },
    })
    history.complete(owner, run_id, status="done", result=result, snapshot=snapshot)
    # Store the original shape, without Pydantic's serialization of default values.
    with history._connection() as db:
        db.execute("UPDATE comparison_attempt SET result = ? WHERE id = ?",
                   (result.model_dump_json(exclude_unset=True), run_id))
    saved = history.list(owner)[0].result.analysis
    assert saved.field_notes is None
    assert saved.recommendations[0].evidence[0].excerpt == bullet
    assert saved.recommendations[0].suggested_template == legacy_template
    loaded = history.load_run(owner, run_id).result.analysis.recommendations[0]
    assert loaded.suggested_template == legacy_template
    assert loaded.suggested_rewrite is None


@pytest.mark.asyncio
async def test_refinement_omits_copy_even_from_legacy_runs(monkeypatch):
    from src.profile_analysis import comparison_history, refinement

    pointer = "/student_data/profile/about"
    original = "I build inventory tools."
    result = comparison.Result.model_validate({
        "run_id": "legacy", "model": "qwen", "actual_model": None, "provider": None, "finish_reason": "stop",
        "elapsed_seconds": 0, "profile_fingerprint": "synthetic", "content": None, "usage": {},
        "analysis": {
            "profile_summary": "Built an inventory tool.", "professional_orientation": None, "strengths": [],
            "recommendations": [{
                "id": "r1", "title": "Describe the impact", "observation": "No outcome is stated.",
                "rationale": "Shows what changed.", "actionable_recommendation": "Describe the result.",
                "source_field": pointer, "evidence": [], "evidence_status": "partial",
                "refinement_available": True,
                "refinement_questions": [{"question": "What changed?", "dimension": "impact"}],
                "suggested_rewrite": "Cut processing time by 25%.", "suggested_template": "Cut time by [reduction].",
            }],
            "missing_information": [], "inconsistencies": [],
        },
    })
    run = comparison_history.SavedRun(result, {"student_data": {"profile": {"about": original}}})
    complete = AsyncMock(return_value=json.dumps({
        "action": "preserve_original", "original_text": original, "guidance": "Check your project notes.",
    }))
    monkeypatch.setattr(comparison, "refinement_completion", complete)

    await refinement.generate(run, "r1", [], SecretStr("test-key"))

    inputs = json.loads(complete.call_args.args[2])
    assert {"suggested_rewrite", "suggested_template"}.isdisjoint(inputs["recommendation"])


@pytest.mark.asyncio
async def test_refinement_batches_questions_saved_with_the_selected_run(monkeypatch, tmp_path):
    project = "/student_data/profile/projects/1"
    questions = [
        {"question": "What did you build?", "dimension": "ownership"},
        {"question": "What latency did your comparison show?", "dimension": "quantification"},
        {"question": "Which inventory system did the scanner use?", "dimension": "context"},
    ]
    recommendation = {
        "id": "r1", "title": "Describe your own work", "observation": "Individual ownership is unclear.",
        "rationale": "A reader should be able to identify your contribution.",
        "actionable_recommendation": "Add what you built.", "evidence_status": "partial",
        "refinement_available": True, "source_field": project, "edit_target": {"kind": "no_edit"},
        "refinement_questions": questions,
        "suggested_rewrite": None, "suggested_template": {"parts": _TEMPLATE_PARTS},
        "evidence": [{"source_field": project + "/description", "excerpt": "Tracked books."}],
    }
    original = "Tracked books."
    answer = "I implemented barcode scanning."
    calls = []
    fail_analysis = False
    output_action = "generate_rewrite"

    def provider(request):
        body = json.loads(request.content)
        user = json.loads(body["messages"][1]["content"])
        calls.append((body, user))
        if user["operation"] == "analysis":
            if fail_analysis:
                return httpx.Response(429, json={"error": {"message": "private provider metadata"}})
            output = {"profile_summary": "An inventory project.", "professional_orientation": None,
                      "overall_gap": None, "field_notes": [],
                      "strengths": [], "recommendations": [recommendation, {
                          key: value for key, value in (recommendation | {"id": "r2"}).items()
                          if key != "refinement_questions"
                      }], "missing_information": [],
                      "inconsistencies": []}
        elif output_action == "preserve_original":
            output = {"action": output_action, "original_text": original, "guidance": "Check your project notes."}
        elif output_action == "ask_question":
            output = {"action": output_action, "question": "What else did you do?", "dimension": "action"}
        else:
            pointer = "/answers/0/answer" if output_action == "generate_rewrite" else "/answers/1/answer"
            output = {"action": "generate_rewrite", "before": original, "after": answer,
                      "explanation": "Names the contribution you described.",
                      "evidence": [{"source_field": pointer, "excerpt": answer}]}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(output)},
                                                        "finish_reason": "stop"}]})

    payload = {
        "university": "Test University", "degree": "Bachelor's", "major": "Information Systems",
        "study_year": 3, "graduated": False, "gpa": None, "about": "I build library tools.",
        "projects": [{"title": "Other project", "description": "Unrelated."},
                     {"title": "Inventory", "description": original}],
        "skills": ["Python", "SQL", "JavaScript", "React", "CSS"],
        "languages": [], "fields": [], "position_types": [], "demand": {},
    }
    transport = httpx.MockTransport(provider)
    key = SecretStr("test-key")
    from src.profile_analysis import comparison_history, router

    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "profile_analysis_compare", True)
    monkeypatch.setattr(settings, "frontend_origin", "http://localhost:5173")
    monkeypatch.setattr(settings, "openrouter_api_key", key)
    completion = comparison._completion

    async def mock_completion(*args, **kwargs):
        return await completion(*args, **(kwargs | {"transport": transport}))

    monkeypatch.setattr(comparison, "_completion", mock_completion)
    monkeypatch.setattr(router, "read_inputs", AsyncMock(return_value=SimpleNamespace(payload=payload)))
    history_db = tmp_path / "comparison.sqlite3"
    monkeypatch.setattr(router, "_comparison_history", comparison_history.History(history_db))

    app = FastAPI()
    app.include_router(router.router, prefix="/api")
    account = SimpleNamespace(user=SimpleNamespace(id=17, created_at=datetime(2026, 1, 1, tzinfo=UTC)))
    profile_id = 42
    app.dependency_overrides[router.Student.__metadata__[0].dependency] = lambda: account
    app.dependency_overrides[router.ProfileId.__metadata__[0].dependency] = lambda: profile_id
    app.dependency_overrides[router.get_session] = lambda: SimpleNamespace(rollback=AsyncMock())
    endpoint = "/api/student/profile-analysis/comparison"
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        run = (await client.post(endpoint, json={"account_id": 17, "model": "qwen"})).raise_for_status().json()
        assert run["run_id"]
        assert run["analysis"]["recommendations"][0]["source_field"] == project
        assert run["analysis"]["recommendations"][0]["refinement_questions"] == questions
        assert run["analysis"]["recommendations"][0]["suggested_template"] == {"parts": _TEMPLATE_PARTS}
        assert len(calls) == 1
        fail_analysis = True
        failed = await client.post(endpoint, json={"account_id": 17, "model": "glm"})
        assert failed.status_code == 502
        assert "private provider metadata" not in failed.text

        # Refinement can use the persisted questions and original snapshot after reopening history.
        monkeypatch.setattr(router, "_comparison_history", comparison_history.History(history_db))
        saved = (await client.get(f"{endpoint}/history")).raise_for_status().json()
        assert saved["account_id"] == 17
        done, failure = saved["attempts"]
        assert done["id"] == run["run_id"]
        assert done["result"] == run
        assert done["status"] == "done"
        assert datetime.fromisoformat(done["started_at"]) <= datetime.fromisoformat(done["finished_at"])
        assert failure["model"] == "glm"
        assert failure["status"] == "failed"
        assert failure["result"] is None
        assert "private provider metadata" not in failure["error"]
        submit = f"{endpoint}/refinements"
        reply = {"account_id": 17, "run_id": run["run_id"], "recommendation_id": "r1", "answers": [
            {"index": 1, "action": "not_measured"},
            {"index": 0, "action": "answer", "answer": f"{answer} Contact: student@example.com"},
        ]}

        account.user.created_at = datetime(2026, 1, 2, tzinfo=UTC)
        assert (await client.get(f"{endpoint}/history")).raise_for_status().json()["attempts"] == []
        assert (await client.post(submit, json=reply)).status_code == 404
        account.user.created_at = datetime(2026, 1, 1, tzinfo=UTC)
        account.user.id = 18
        assert (await client.post(submit, json=reply)).status_code == 409
        assert (await client.post(submit, json=reply | {"account_id": 18})).status_code == 404
        account.user.id = 17
        profile_id = 43
        assert (await client.post(submit, json=reply)).status_code == 404
        profile_id = 42
        assert (await client.post(submit, json=reply | {"recommendation_id": "r2"})).status_code == 404
        for invalid in [
            [{"index": 0, "action": "not_measured"}],
            [{"index": 3, "action": "answer", "answer": answer}],
            [{"index": -1, "action": "answer", "answer": answer}],
            [reply["answers"][1], reply["answers"][1]],
            [{"index": 0, "action": "answer", "answer": "  "}],
            [{"index": 1, "action": "not_measured", "answer": answer}],
        ]:
            assert (await client.post(submit, json=reply | {"answers": invalid})).status_code == 422
        assert len(calls) == 2

        finished = (await client.post(submit, json=reply)).raise_for_status().json()
        assert finished == {"action": "generate_rewrite", "before": original,
                            "after": answer, "explanation": "Names the contribution you described."}
        assert len(calls) == 3
        output_action = "preserve_original"
        preserved = (await client.post(submit, json=reply | {"answers": []})).raise_for_status().json()
        assert preserved == {"action": "preserve_original", "original_text": original,
                             "guidance": "Check your project notes."}
        assert calls[-1][1]["answers"] == []
        output_action = "ask_question"
        assert (await client.post(submit, json=reply)).status_code == 502
        output_action = "bad_evidence"
        assert (await client.post(submit, json=reply)).status_code == 502

    assert len(calls) == 6
    for body, user in calls[2:]:
        assert body["model"] == calls[0][0]["model"]
        assert body["provider"] == calls[0][0]["provider"]
        assert "max_tokens" not in body
        assert "Novio Student Profile Advisor Refinement" in body["messages"][0]["content"]
        assert "suggested_template" not in user["recommendation"]
        assert user["selection"]["original_text"] == original
        assert user["selection"]["source_field"] == project
        assert user["student_data"]["profile"]["projects"][0] is None
    assert calls[2][1]["answers"] == [
        questions[0] | {"index": 0, "action": "answer", "answer": f"{answer} Contact: [email]"},
        questions[1] | {"index": 1, "action": "not_measured"},
    ]


def test_history_marks_a_running_attempt_interrupted_after_reopen(tmp_path):
    from src.profile_analysis import comparison_history

    path = tmp_path / "comparison.sqlite3"
    owner = (17, 42, "2026-01-01T00:00:00+00:00")
    history = comparison_history.History(path)
    run_id = history.start(owner, "qwen")
    assert history.list(owner)[0].status == "running"

    reopened = comparison_history.History(path)
    saved = reopened.list(owner)[0]
    assert saved.id == run_id
    assert saved.status == "interrupted"
    assert saved.finished_at is None
    assert saved.result is None
    assert reopened.list((17, 43, owner[2])) == []
