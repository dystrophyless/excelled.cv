import logging

import pytest

from src.profile_analysis import assets


_PROMPT = "Shared {version}\nANALYSIS  |  response-schema.json\nAnalysis {version}\nREFINEMENT  |  refinement-response-schema.json\nRefinement {version}\n"


def test_development_override_is_reloaded(tmp_path, monkeypatch):
    path = tmp_path / "prompt.txt"
    monkeypatch.setattr(assets.settings, "environment", "development")
    monkeypatch.setattr(assets.settings, "profile_analysis_prompt_override", path)
    for version in ("first", "second"):
        path.write_text(_PROMPT.format(version=version), encoding="utf-8")
        assert assets.analysis_system() == f"Shared {version}\n\nANALYSIS  |  response-schema.json\nAnalysis {version}\n\n" + assets._analysis_schema_text
        assert assets.refinement_system() == f"Shared {version}\n\nREFINEMENT  |  refinement-response-schema.json\nRefinement {version}\n\n" + assets._refinement_schema_text


def test_production_ignores_override(tmp_path, monkeypatch):
    path = tmp_path / "prompt.txt"
    path.write_text(_PROMPT.format(version="override"), encoding="utf-8")
    monkeypatch.setattr(assets.settings, "environment", "production")
    monkeypatch.setattr(assets.settings, "profile_analysis_prompt_override", path)
    assert assets.analysis_system() == assets.ANALYSIS_SYSTEM
    assert assets.refinement_system() == assets.REFINEMENT_SYSTEM


@pytest.mark.parametrize("content", [None, "Shared\nANALYSIS  |  response-schema.json\nOnly one"])
def test_invalid_override_falls_back(tmp_path, monkeypatch, caplog, content):
    path = tmp_path / "prompt.txt"
    if content is not None:
        path.write_text(content, encoding="utf-8")
    monkeypatch.setattr(assets.settings, "environment", "development")
    monkeypatch.setattr(assets.settings, "profile_analysis_prompt_override", path)
    with caplog.at_level(logging.WARNING):
        assert assets.analysis_system() == assets.ANALYSIS_SYSTEM
        assert assets.refinement_system() == assets.REFINEMENT_SYSTEM
    assert len(caplog.records) == 2
    assert all(record.message for record in caplog.records)
