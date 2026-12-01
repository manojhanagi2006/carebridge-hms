from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CareBridge HMS Prototype"
    app_env: str = "development"
    secret_key: str = "carebridge-academic-prototype-dev-key"
    access_token_expire_minutes: int = 480
    database_url: str = f"sqlite:///{(BASE_DIR / 'carebridge.db').as_posix()}"
    upload_dir: str = str(BASE_DIR / "storage" / "uploads")
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    ai_provider: str = "auto"  # auto | demo | openai | gemini
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_fallback_model: str = "gemini-flash-lite-latest"

    tesseract_cmd: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        path = Path(self.upload_dir)
        path.mkdir(parents=True, exist_ok=True)
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
