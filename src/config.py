from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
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
    # Endpoint order, caps and optional reasoning are bundled in the advisor route asset.
    openrouter_api_key: SecretStr | None = None
    profile_analysis_prompt_override: Path | None = None
    profile_analysis_deadline_s: int = Field(default=330, gt=0)
    refinement_deadline_s: int = Field(default=120, gt=0)
    gemini_api_key: SecretStr | None = None
    github_models_token: SecretStr | None = None

    @field_validator(
        "scaledown_api_key", "openrouter_api_key", "gemini_api_key", "github_models_token",
        mode="before",
    )
    @classmethod
    def empty_provider_secret_is_none(cls, value):
        return None if value == "" else value

    resend_api_key: SecretStr
    resend_from_email: str = "onboarding@resend.dev"
    email_capture_dir: Path | None = None

    access_token_expire_minutes: int = 30

    # Origin the SPA is served from; state-changing requests must come from it.
    frontend_origin: str = "http://localhost:5173"
    # "development" relaxes the Secure cookie flag (plain-HTTP localhost).
    environment: Literal["development", "production"] = "production"
    session_days: int = 30


settings = Settings()
