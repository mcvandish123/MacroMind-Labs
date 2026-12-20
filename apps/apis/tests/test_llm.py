from types import SimpleNamespace

import httpx
import pytest
from openai import APIConnectionError

from api.services import llm


def _patch_openai(monkeypatch, *, content=None, error=None):
    class FakeCompletions:
        def create(self, **kwargs):
            if error is not None:
                raise error
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
            )

    class FakeOpenAI:
        def __init__(self, **kwargs):
            self.chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setattr(llm.settings, "llm_api_key", "test-api-key")
    monkeypatch.setattr(llm, "OpenAI", FakeOpenAI)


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