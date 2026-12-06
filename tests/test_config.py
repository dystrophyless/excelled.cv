from pydantic import SecretStr

from src.config import Settings, settings
from src.database import async_engine


def test_scaledown_key_is_disabled_in_tests():
    assert settings.scaledown_api_key is None


def test_scaledown_key_is_optional_and_secret(monkeypatch, tmp_path):
    monkeypatch.delenv("SCALEDOWN_API_KEY", raising=False)
    env_file = tmp_path / "settings.env"
    env_file.write_text("SCALEDOWN_API_KEY=invented-test-key\n", encoding="utf-8")
    configured = Settings(_env_file=env_file)
    assert isinstance(configured.scaledown_api_key, SecretStr)
    assert "invented-test-key" not in repr(configured)
    monkeypatch.setenv("SCALEDOWN_API_KEY", "")
    assert Settings(_env_file=env_file).scaledown_api_key is None
    monkeypatch.delenv("SCALEDOWN_API_KEY")
    assert Settings(_env_file=None).scaledown_api_key is None


def test_openrouter_key_is_optional(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    assert Settings(_env_file=None).openrouter_api_key == ""
    monkeypatch.setenv("OPENROUTER_API_KEY", "invented-test-key")
    assert Settings(_env_file=None).openrouter_api_key == "invented-test-key"


def test_database_parameters_are_hidden():
    assert async_engine.sync_engine.hide_parameters is True
