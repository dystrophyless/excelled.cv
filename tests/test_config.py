import pytest
from pydantic import SecretStr

from src.config import Settings, settings
from src.database import async_engine


def test_scaledown_key_is_disabled_in_tests():
    assert settings.scaledown_api_key is None


@pytest.mark.parametrize("field", ["scaledown_api_key", "gemini_api_key", "github_models_token"])
def test_provider_secret_is_optional_and_masked(monkeypatch, tmp_path, field):
    env_name = field.upper()
    monkeypatch.delenv(env_name, raising=False)
    env_file = tmp_path / "settings.env"
    env_file.write_text(f"{env_name}=invented-test-key\n", encoding="utf-8")
    configured = Settings(_env_file=env_file)
    assert isinstance(getattr(configured, field), SecretStr)
    assert "invented-test-key" not in repr(configured)
    monkeypatch.setenv(env_name, "")
    assert getattr(Settings(_env_file=env_file), field) is None
    monkeypatch.delenv(env_name)
    assert getattr(Settings(_env_file=None), field) is None


def test_database_parameters_are_hidden():
    assert async_engine.sync_engine.hide_parameters is True
