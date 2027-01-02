from typing import Literal

from openai import (
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    OpenAI,
    OpenAIError,
    PermissionDeniedError,
    RateLimitError,
)

from api.core.config import settings

ReasoningEffort = Literal["low", "medium"]

# Token budget for each reasoning effort. Medium is the highest effort allowed.
# Values come from scripts/llm_budget_check.py: the longest answers measured were
# 250 tokens (chat) and 676 tokens (critique). See doc-junie/ai-coach.md.
MAX_TOKENS_BY_EFFORT: dict[str, int] = {"low": 1000, "medium": 2000}

# Seconds to wait for one reply.
REQUEST_TIMEOUT = 30


class LLMUnavailableError(Exception):
    """Raised when the LLM is not configured, the request fails, or the reply is unusable."""


class LLMKeyError(LLMUnavailableError):
    """The API key is missing or was refused."""


class LLMRateLimitError(LLMUnavailableError):
    """The usage limit is reached."""


class LLMTimeoutError(LLMUnavailableError):
    """The LLM did not answer in time."""


class LLMConnectionError(LLMUnavailableError):
    """The LLM provider could not be reached."""


class LLMProviderError(LLMUnavailableError):
    """The LLM provider rejected or failed the request for another reason."""


class LLMEmptyReplyError(LLMUnavailableError):
    """The LLM returned no reply text."""


class LLMTruncatedReplyError(LLMUnavailableError):
    """The LLM reply was cut off at the token limit."""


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
        raise LLMKeyError("LLM_API_KEY is not set in apps/apis/.env")

    # No retries by the client itself: each one would use up another AI request.
    try:
        client = OpenAI(
            api_key=settings.llm_api_key,
            base_url=settings.llm_base_url,
            timeout=REQUEST_TIMEOUT,
            max_retries=0,
        )
        response = client.chat.completions.create(
            model=settings.llm_model,
            messages=messages,
            max_tokens=MAX_TOKENS_BY_EFFORT[reasoning_effort],
            reasoning_effort=reasoning_effort,
            temperature=temperature,
        )
    except (AuthenticationError, PermissionDeniedError) as err:
        raise LLMKeyError("The LLM refused the API key") from err
    except RateLimitError as err:
        raise LLMRateLimitError("The LLM usage limit was reached") from err
    except APITimeoutError as err:
        raise LLMTimeoutError(f"No LLM reply in {REQUEST_TIMEOUT} seconds") from err
    except APIConnectionError as err:
        raise LLMConnectionError("The LLM provider could not be reached") from err
    except OpenAIError as err:
        raise LLMProviderError("The LLM provider request failed") from err

    choice = response.choices[0]
    if choice.finish_reason == "length":
        raise LLMTruncatedReplyError("LLM reply was cut off at the token limit")

    content = choice.message.content
    if not content:
        raise LLMEmptyReplyError("LLM returned an empty reply")
    return content
