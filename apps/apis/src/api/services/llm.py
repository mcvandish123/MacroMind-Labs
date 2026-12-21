from typing import Literal

from openai import OpenAI, OpenAIError

from api.core.config import settings

ReasoningEffort = Literal["low", "medium"]

# Token budget for each reasoning effort. Medium is the highest effort allowed.
# Values come from scripts/llm_budget_check.py: the longest answers measured were
# 250 tokens (chat) and 676 tokens (critique). See doc-junie/ai-coach.md.
MAX_TOKENS_BY_EFFORT: dict[str, int] = {"low": 1000, "medium": 2000}


class LLMUnavailableError(Exception):
    """Raised when the LLM is not configured, the request fails, or the reply is unusable."""


def chat(
    messages: list[dict[str, str]],
    *,
    reasoning_effort: ReasoningEffort = "low",
    temperature: float = 0.3,
) -> str:
    """Send chat messages to the configured LLM and return the reply text.

    The token budget follows from reasoning_effort: low allows 1000 tokens, medium 2000.
    """
    if reasoning_effort not in MAX_TOKENS_BY_EFFORT:
        raise ValueError(
            f"reasoning_effort must be one of {sorted(MAX_TOKENS_BY_EFFORT)}, got {reasoning_effort!r}"
        )
    if not settings.llm_api_key:
        raise LLMUnavailableError("LLM_API_KEY is not set in apps/apis/.env")

    client = OpenAI(api_key=settings.llm_api_key, base_url=settings.llm_base_url)

    try:
        response = client.chat.completions.create(
            model=settings.llm_model,
            messages=messages,
            max_tokens=MAX_TOKENS_BY_EFFORT[reasoning_effort],
            reasoning_effort=reasoning_effort,
            temperature=temperature,
        )
    except OpenAIError as err:
        raise LLMUnavailableError(f"LLM request failed: {err}") from err

    choice = response.choices[0]
    if choice.finish_reason == "length":
        raise LLMUnavailableError("LLM reply was cut off at the token limit")

    content = choice.message.content
    if not content:
        raise LLMUnavailableError("LLM returned an empty reply")
    return content
