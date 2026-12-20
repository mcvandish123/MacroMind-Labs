## Log

### 2026-12-20 · Arielle · AI Rival Coach: LLM service (PR pending)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Write pytest tests for `services/llm.py` without calling the real Groq API or using GRID data: missing key, connection error, empty reply, and a successful reply.
- **Produced:** `apps/apis/tests/test_llm.py` with 5 test cases, using a fake OpenAI client through `monkeypatch`; the missing-key test also checks that no client is created.
- **Changed:** Junie couldn't run the tests because it used the system Python instead of the project's environment; ran them by hand with `uv run pytest`.
- **Result:** 5 passed; full suite passes. 
- **Time saved:** ~
- **PR:** [#16](https://github.com/mcvandish123/MacroMind-Labs/pull/16)
