import pytest
from pydantic import SecretStr

from src.config import Settings, settings
from src.database import async_engine


def test_provider_keys_are_disabled_in_tests():
    assert settings.scaledown_api_key is None
    assert settings.openrouter_api_key is None


@pytest.mark.parametrize("field", ["scaledown_api_key", "openrouter_api_key", "gemini_api_key", "github_models_token"])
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


def test_retired_analysis_settings_are_absent():
    assert not ({'profile_analysis_' + 'compare', *('neural' + 'deep_' + suffix for suffix in ('api_key', 'model', 'base_url'))}
                & Settings.model_fields.keys())


def test_openrouter_key_is_optional(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    assert Settings(_env_file=None).openrouter_api_key is None
    monkeypatch.setenv("OPENROUTER_API_KEY", "invented-test-key")
    assert Settings(_env_file=None).openrouter_api_key.get_secret_value() == "invented-test-key"


def test_database_parameters_are_hidden():
    assert async_engine.sync_engine.hide_parameters is True



def test_analysis_deadline_default_and_override(monkeypatch, tmp_path):
    monkeypatch.delenv('PROFILE_ANALYSIS_DEADLINE_S', raising=False)
    assert Settings(_env_file=None).profile_analysis_deadline_s == 330
    env_file = tmp_path / 'settings.env'
    env_file.write_text('PROFILE_ANALYSIS_DEADLINE_S=90\n', encoding='utf-8')
    assert Settings(_env_file=env_file).profile_analysis_deadline_s == 90
