import json
from io import BytesIO
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile

from jsonschema import Draft202012Validator

from src.profile_analysis.assets import (
    ANALYSIS_SCHEMA,
    ANALYSIS_SYSTEM,
    OPENROUTER_ROUTE,
    REFINEMENT_SCHEMA,
    REFINEMENT_SYSTEM,
)

_ROOT = Path(__file__).resolve().parents[2]
_ASSETS = {
    f"src/profile_analysis/assets/{name}"
    for name in (
        "system-prompt.txt",
        "response-schema.json",
        "refinement-response-schema.json",
        "openrouter-route.json",
    )
}


def _git(*args: str) -> bytes:
    return check_output(["git", *args], cwd=_ROOT)


def test_loads_analysis_and_refinement_assets():
    analysis_heading = "ANALYSIS  |  response-schema.json"
    refinement_heading = "REFINEMENT  |  refinement-response-schema.json"
    for name, system, schema, heading, other in (
        ("response-schema.json", ANALYSIS_SYSTEM, ANALYSIS_SCHEMA, analysis_heading, refinement_heading),
        ("refinement-response-schema.json", REFINEMENT_SYSTEM, REFINEMENT_SCHEMA, refinement_heading, analysis_heading),
    ):
        raw_schema = (_ROOT / "src/profile_analysis/assets" / name).read_text(encoding="utf-8").strip()
        suffix = "\n\n" + raw_schema
        assert system.endswith(suffix)
        prompt = system.removesuffix(suffix)
        assert heading in prompt and other not in prompt
        assert "training contrasts" in prompt.lower()
        assert system.count(raw_schema) == 1
        assert json.loads(raw_schema) == schema
        Draft202012Validator.check_schema(schema)


def test_openrouter_route_is_ordered():
    assert OPENROUTER_ROUTE == {
        "model": "deepseek/deepseek-v4.1-flash-1017",
        "order": ["deepinfra/fp8", "pareto-inference/fp8", "tenstorrent/fp8"],
        "zdr": True,
        "reasoning": {"effort": "high"},
        "max_price": {"prompt": 0.10, "completion": 0.40, "request": 0},
    }
    assert OPENROUTER_ROUTE["zdr"] is True


def test_assets_ship_in_git_archive():
    tracked = _git("ls-files", "-z", "--", "src/profile_analysis/assets/")
    assert set(tracked.decode().split("\0")) - {""} == _ASSETS
    # Use the index tree so the check also works before a commit, without
    # including any untracked files from the working tree.
    tree = _git("write-tree").decode().strip()
    with ZipFile(BytesIO(_git("archive", "--format=zip", tree, "src/"))) as archive:
        assert _ASSETS <= set(archive.namelist())
        assert all(archive.read(path) for path in _ASSETS)
