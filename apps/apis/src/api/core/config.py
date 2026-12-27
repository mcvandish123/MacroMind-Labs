from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    stl_data_dir: str = "../../../stl-hackathon-2026-grid-starter"
    scouting_warmup: bool = True
    frontend_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    llm_api_key: str | None = None
    llm_base_url: str = "https://api.groq.com/openai/v1"
    llm_model: str = "openai/gpt-oss-120b"
    database_url: str | None = None


settings = Settings()