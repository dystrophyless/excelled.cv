import json
from io import BytesIO
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile

import pytest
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


_EDITOR = Draft202012Validator({'$ref': '#/$defs/editor', '$defs': ANALYSIS_SCHEMA['$defs']})
_P = '/student_data/profile/'
_TEXT_KINDS = ('replace_field', 'append', 'prepend', 'create', 'replace_span')


def _editor(kind: str, path: str) -> dict:
    return {'kind': kind, 'path': path} | ({'original_text': 'Tested the app.'} if kind == 'replace_span' else {})


# 015 T014: the shared text_path opens only an experience description, for every text edit kind; manual opens the
# section or one existing entry for review. Role, organisation, kind and period are stated facts, never targets.
@pytest.mark.parametrize('editor', [
    *(_editor(kind, _P + f'experience/{i}/description') for kind in _TEXT_KINDS for i in (0, 12)),
    *(_editor(kind, _P + path) for kind in _TEXT_KINDS for path in ('about', 'projects/0/title', 'projects/3/description')),
    {'kind': 'manual', 'path': _P + 'experience'},
    {'kind': 'manual', 'path': _P + 'experience/0'},
    {'kind': 'manual', 'path': _P + 'experience/10'},
], ids=lambda editor: f"{editor['kind']}:{editor['path'].removeprefix(_P)}")
def test_editor_schema_opens_experience_descriptions(editor):
    assert _EDITOR.is_valid(editor)


@pytest.mark.parametrize('editor', [
    *(_editor(kind, _P + f'experience/0/{field}') for kind in _TEXT_KINDS
      for field in ('role', 'organisation', 'kind', 'period')),
    *(_editor(kind, _P + path) for kind in _TEXT_KINDS for path in (
        'experience', 'experience/0', 'experience/01/description', 'experience/-1/description',
        'experience/0/description/0', 'experience/0/descriptions', 'experience/0/description/', 'experiences/0/description',
    )),
    *({'kind': 'manual', 'path': _P + path} for path in (
        'experience/0/role', 'experience/0/organisation', 'experience/0/description', 'experience/01', 'experience/',
        'experience/0/', 'experiences',
    )),
    {'kind': 'project_link', 'path': _P + 'experience/0'},
], ids=lambda editor: f"{editor['kind']}:{editor['path'].removeprefix(_P)}")
def test_editor_schema_refuses_experience_facts_and_malformed_paths(editor):
    assert not _EDITOR.is_valid(editor)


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
