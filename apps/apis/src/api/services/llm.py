from openai import OpenAI, OpenAIError

from api.core.config import settings


class LLMUnavailableError(Exception):
    """Raised when the LLM is not configured or the request fails."""


def chat(
    messages: list[dict[str, str]],
    *,
    max_tokens: int = 800,
    temperature: float = 0.3,
) -> str:
    """Send chat messages to the configured LLM and return the reply text."""
    if not settings.llm_api_key:
        raise LLMUnavailableError("LLM_API_KEY is not set in apps/apis/.env")

    client = OpenAI(api_key=settings.llm_api_key, base_url=settings.llm_base_url)

    try:
        response = client.chat.completions.create(
            model=settings.llm_model,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )
    except OpenAIError as err:
        raise LLMUnavailableError(f"LLM request failed: {err}") from err

    content = response.choices[0].message.content
    if not content:
        raise LLMUnavailableError("LLM returned an empty reply")
    return content
