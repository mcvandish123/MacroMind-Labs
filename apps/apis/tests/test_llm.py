from types import SimpleNamespace

import httpx
import pytest
from openai import (
    APIConnectionError,
    APITimeoutError,
    AuthenticationError,
    OpenAIError,
    PermissionDeniedError,
    RateLimitError,
)

from api.services import llm

REQUEST = httpx.Request("POST", "https://llm.example/v1/chat/completions")


def _status_error(kind, status):
    return kind(
        "provider details", response=httpx.Response(status, request=REQUEST), body=None
    )


def _patch_openai(monkeypatch, *, content=None, error=None, finish_reason="stop"):
    calls = []

    class FakeCompletions:
        def create(self, **kwargs):
            calls.append(kwargs)
            if error is not None:
                raise error
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content=content),
                        finish_reason=finish_reason,
                    )
                ]
            )

    class FakeOpenAI:
        def __init__(self, **kwargs):
            self.chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setattr(llm.settings, "llm_api_key", "test-api-key")
    monkeypatch.setattr(llm, "OpenAI", FakeOpenAI)
    return calls


def test_chat_raises_when_api_key_is_missing(monkeypatch):
    def fail_if_called(**kwargs):
        raise AssertionError("OpenAI client should not be constructed")

    monkeypatch.setattr(llm.settings, "llm_api_key", None)
    monkeypatch.setattr(llm, "OpenAI", fail_if_called)

    with pytest.raises(llm.LLMKeyError):
        llm.chat([])


def test_chat_raises_when_api_connection_fails(monkeypatch):
    error = APIConnectionError(
        request=httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    )
    _patch_openai(monkeypatch, error=error)

    with pytest.raises(llm.LLMUnavailableError):
        llm.chat([])


@pytest.mark.parametrize("content", ["", None])
def test_chat_raises_a_specific_error_when_response_content_is_empty(
    monkeypatch, content
):
    _patch_openai(monkeypatch, content=content)

    with pytest.raises(llm.LLMEmptyReplyError):
        llm.chat([])


def test_chat_returns_response_content(monkeypatch):
    _patch_openai(monkeypatch, content="hello")

    assert llm.chat([]) == "hello"


def test_chat_low_reasoning_effort_uses_low_token_budget(monkeypatch):
    calls = _patch_openai(monkeypatch, content="hello")

    assert llm.chat([], reasoning_effort="low") == "hello"
    assert calls[0]["max_tokens"] == 1000
    assert calls[0]["reasoning_effort"] == "low"


def test_chat_medium_reasoning_effort_uses_medium_token_budget(monkeypatch):
    calls = _patch_openai(monkeypatch, content="hello")

    assert llm.chat([], reasoning_effort="medium") == "hello"
    assert calls[0]["max_tokens"] == 2000


def test_chat_rejects_high_reasoning_effort_without_creating_client(monkeypatch):
    def fail_if_called(**kwargs):
        raise AssertionError("OpenAI client should not be constructed")

    monkeypatch.setattr(llm.settings, "llm_api_key", "test-api-key")
    monkeypatch.setattr(llm, "OpenAI", fail_if_called)

    with pytest.raises(ValueError):
        llm.chat([], reasoning_effort="high")


def test_chat_raises_when_response_is_cut_off(monkeypatch):
    _patch_openai(monkeypatch, content="hello", finish_reason="length")

    with pytest.raises(llm.LLMTruncatedReplyError):
        llm.chat([])


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (_status_error(AuthenticationError, 401), llm.LLMKeyError),
        (_status_error(PermissionDeniedError, 403), llm.LLMKeyError),
        (_status_error(RateLimitError, 429), llm.LLMRateLimitError),
        (APITimeoutError(request=REQUEST), llm.LLMTimeoutError),
        (APIConnectionError(request=REQUEST), llm.LLMConnectionError),
        (OpenAIError("provider details"), llm.LLMProviderError),
    ],
    ids=[
        "wrong-key",
        "refused-key",
        "usage-limit",
        "timeout",
        "connection",
        "provider-error",
    ],
)
def test_chat_raises_a_separate_error_for_each_failure(monkeypatch, error, expected):
    calls = _patch_openai(monkeypatch, error=error)

    with pytest.raises(llm.LLMUnavailableError) as raised:
        llm.chat([])

    assert type(raised.value) is expected
    assert "provider details" not in str(raised.value)
    assert len(calls) == 1


def test_real_client_sends_one_request_when_the_usage_limit_is_reached(monkeypatch):
    """The OpenAI client retries by itself unless told not to, so use the real one."""
    requests = []

    def answer(request):
        requests.append(request)
        return httpx.Response(429, json={"error": {"message": "slow down"}})

    real_client = llm.OpenAI
    monkeypatch.setattr(llm.settings, "llm_api_key", "test-api-key")
    monkeypatch.setattr(
        llm,
        "OpenAI",
        lambda **kwargs: real_client(
            **kwargs, http_client=httpx.Client(transport=httpx.MockTransport(answer))
        ),
    )

    with pytest.raises(llm.LLMRateLimitError):
        llm.chat([])

    assert len(requests) == 1
    assert requests[0].extensions["timeout"]["read"] == 30
