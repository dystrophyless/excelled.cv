from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        hide_input_in_errors=True,
    )
    secret_key: SecretStr

    database_url: str

    scaledown_api_key: SecretStr | None = None
    openrouter_api_key: SecretStr | None = None
    profile_analysis_compare: bool = False
    neuraldeep_api_key: SecretStr | None = None
    neuraldeep_model: str = "qwen3.6-fp8-noreason"
    neuraldeep_base_url: str = "https://api.neuraldeep.tech/v1"
    gemini_api_key: SecretStr | None = None
    github_models_token: SecretStr | None = None

    @field_validator(
        "scaledown_api_key", "openrouter_api_key", "neuraldeep_api_key", "gemini_api_key", "github_models_token",
        mode="before",
    )
    @classmethod
    def empty_provider_secret_is_none(cls, value):
        return None if value == "" else value

    resend_api_key: SecretStr
    resend_from_email: str = "onboarding@resend.dev"

    access_token_expire_minutes: int = 30

    # Origin the SPA is served from; state-changing requests must come from it.
    frontend_origin: str = "http://localhost:5173"
    # "development" relaxes the Secure cookie flag (plain-HTTP localhost).
    environment: Literal["development", "production"] = "production"
    session_days: int = 30


settings = Settings()
