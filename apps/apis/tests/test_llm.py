from types import SimpleNamespace

import httpx
import pytest
from openai import APIConnectionError

from api.services import llm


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

    with pytest.raises(llm.LLMUnavailableError):
        llm.chat([])


def test_chat_raises_when_api_connection_fails(monkeypatch):
    error = APIConnectionError(
        request=httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    )
    _patch_openai(monkeypatch, error=error)

    with pytest.raises(llm.LLMUnavailableError):
        llm.chat([])


@pytest.mark.parametrize("content", ["", None])
def test_chat_raises_when_response_content_is_empty(monkeypatch, content):
    _patch_openai(monkeypatch, content=content)

    with pytest.raises(llm.LLMUnavailableError):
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

    with pytest.raises(llm.LLMUnavailableError):
        llm.chat([])
