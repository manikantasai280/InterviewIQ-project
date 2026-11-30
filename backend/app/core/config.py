from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Application
    app_name: str = "InterviewIQ API"
    app_version: str = "1.0.0"
    environment: str = "development"
    # Database (no default on purpose: the app must get this from .env)
    database_url: str
    # Authentication
    secret_key: str
    access_token_expire_minutes: int = 60
        # Gemini AI
    gemini_api_key: str
    gemini_model: str = "gemini-3.5-flash-lite"
        # Email (dry_run prints emails to the terminal instead of sending)
    email_dry_run: bool = True
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    frontend_url: str = "http://localhost:8000"

    # Proctoring: how many integrity strikes before the session is ended.
    # Set to 0 to only log violations and never terminate.
    max_violations: int = 3

    # Coding round
    coding_time_limit_minutes: int = 45
    code_run_time_limit_seconds: float = 3.0   # per test case
    code_max_parallel_runs: int = 4            # how many code runs at once

    # Browsers allowed to call the API directly (the built site is same-origin)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @field_validator("database_url")
    @classmethod
    def use_psycopg3_driver(cls, value: str) -> str:
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

    # Tells pydantic-settings to read values from a file called .env
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
    )


# One shared instance that the rest of the app imports
settings = Settings()