## Log

### 2026-12-20 · Arielle · AI Rival Coach: Groq setup and LLM service (#16)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Compare LLM providers against the GRID data license, then guide the Groq setup and `services/llm.py` step by step.
- **Produced:** Groq chosen (free tier, no training on inputs); Zero Data Retention turned on, as the GRID license (Section 4(c)) requires; the Groq project limited to `openai/gpt-oss-120b` and `openai/gpt-oss-20b`; `LLM_BASE_URL` and `LLM_MODEL` settings; `services/llm.py` written by hand from a skeleton.
- **Changed:** Fixed a model-name typo in `config.py` and a missing key in `.env`; Claude converted `llm.py` to LF line endings and fixed spacing to pass `ruff format`.
- **Result:** A manual check with a made-up prompt got a reply from Groq; `ruff check` passes.
- **Time saved:** ~
- **PR:** [#16](https://github.com/mcvandish123/MacroMind-Labs/pull/16)

### 2026-12-20 · Arielle · AI Rival Coach: LLM service (#16)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Write pytest tests for `services/llm.py` without calling the real Groq API or using GRID data: missing key, connection error, empty reply, and a successful reply.
- **Produced:** `apps/apis/tests/test_llm.py` with 5 test cases, using a fake OpenAI client through `monkeypatch`; the missing-key test also checks that no client is created.
- **Changed:** Junie couldn't run the tests because it used the system Python instead of the project's environment; ran them by hand with `uv run pytest`.
- **Result:** 5 passed; full suite passes. 
- **Time saved:** ~
- **PR:** [#16](https://github.com/mcvandish123/MacroMind-Labs/pull/16)

### 2026-12-22 · Arielle · AI Rival Coach: LLM token budget (#21)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Help settle the `max_tokens` value for `services/llm.py` with evidence instead of a guess.
- **Produced:** `scripts/llm_budget_check.py`, which sends made-up chat and critique prompts at `low` and `medium` reasoning effort and records token use. Across two runs the longest answers were 250 tokens (chat) and 676 (critique), every answer finished on its own, and Groq's rate-limit headers dropped by the tokens actually used, not by `max_tokens`. Then the `llm.py` changes.
- **Changed:** Following the team leader's guidance, only `low` and `medium` effort are allowed, with 1,000 and 2,000 tokens. `high` raises `ValueError`, and replies cut off at the limit raise `LLMUnavailableError`.
- **Result:** Token values backed by measurements; the chat default stays cheap and the critique gets room.
- **Time saved:** ~
- **PR:** #21

### 2026-12-22 · Arielle · AI Rival Coach: LLM tuning (#21)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Update `tests/test_llm.py` for the effort and token rules, without calling Groq, and run the tests with `uv run pytest`.
- **Produced:** A fake client that records what it was sent, plus tests that `low` sends 1,000 tokens, `medium` sends 2,000, `high` raises `ValueError` before a client is created, and a cut-off reply raises `LLMUnavailableError`.
- **Changed:** Nothing; this time Junie ran the tests through `uv` itself. Added a final newline with `ruff format`.
- **Result:** 9 tests pass.
- **Time saved:** ~
- **PR:** #21

### 2026-12-22 · Arielle · AI Rival Coach: Grounded critique service (#21)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Build the post-draft critique service so every point is backed by real data. In an earlier test the LLM invented champion traits that weren't in the prompt.
- **Produced:** The critique schemas, `services/ai_coach_critique.py` and 17 tests. Code turns the draft, player pools and opponent scouting into numbered facts; the LLM may only cite fact IDs; code fills in the evidence and drops points that cite unknown facts. Thin data skips the LLM, and invalid JSON is retried once.
- **Changed:** Checked with made-up data and a fake LLM before committing.
- **Result:** All tests pass; `critique_draft()` is ready for the endpoint in PR 1.3.
- **Time saved:** ~
- **PR:** #21

### 2026-12-22 · Arielle · AI Rival Coach: Critique test review (#21)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Review `tests/test_ai_coach_critique.py` against `services/ai_coach_critique.py`, add tests for missing cases, and check whether `CritiqueRequest.fearless_locked` is used. Synthetic data only; no Groq calls.
- **Produced:** 4 new tests (role with no player, champion-ID fallback, repeated fact IDs, Fearless locks) and a list of remaining gaps.
- **Changed:** Junie's tests recorded two gaps as expected behavior: a repeated fact ID gave duplicate evidence, and `fearless_locked` was never used. Both were fixed (evidence is deduplicated; the opponent's usual picks locked by Fearless became facts) and the two tests were rewritten to expect the fixed behavior.
- **Result:** Two real gaps found before review; 24 critique tests pass.
- **Time saved:** ~
- **PR:** #21

### 2026-12-22 · Arielle · AI Rival Coach: Critique fixes and before/after check (#21)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Fix the two gaps Junie's review found, and check the critique against the real model.
- **Produced:** Deduplicated evidence; Fearless-locked usual picks of the opponent as a new kind of fact; Junie's two tests rewritten to expect the fixed behavior, plus a test for a point citing one valid and one unknown fact. `scripts/critique_before_after.py` runs the same made-up draft through a free-form prompt and through the service.
- **Changed:** Nothing after the check.
- **Result:** 24 critique tests pass (128 in the full suite). With the real model, the free-form prompt invented traits such as "D and E have strong lane dominance" and "A can also be played in the mid lane"; the grounded service's points all cited real facts, with no invented traits.
- **Time saved:** ~
- **PR:** #21

### 2026-12-23 · Arielle · AI Rival Coach: Opponent tendencies service (#25)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Design the backend for the Opponent Tendencies chart (comfort-pick usage by game number), and check how `ScoutingStatsService.get_report` filters by game number.
- **Produced:** The tendencies schemas and `services/ai_coach_tendencies.py`. Comfort picks are the team's 5 most-picked champions; for each game number 1 to 5, usage is the share of that game's picks that were comfort picks, with its own sample size and confidence. The insight line under the chart is written by code from bars with enough data, so it needs no LLM.
- **Changed:** The service file was first saved as `ai_coaches_tendencies.py`; renamed with `git mv` to match the import and the other AI Coach files.
- **Result:** Import check, `ruff` and the full test suite pass.
- **Time saved:** ~
- **PR:** #25

### 2026-12-23 · Arielle · AI Rival Coach: Opponent tendencies tests (#25)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Write tests for the tendencies service with synthetic data only: status handling, comfort-pick ranking, the usage math, empty and missing games, the insight rules, and the six `get_report` calls the wrapper makes.
- **Produced:** `tests/test_ai_coach_tendencies.py` with 9 tests, a helper that builds valid `ScoutingReport` objects, and a stub that records its calls. One test gives Game 3 the highest usage but too little data, and checks that the insight ignores it.
- **Changed:** Nothing; Junie ran `uv run pytest` and `ruff` itself.
- **Result:** 9 passed; 153 in the full suite.
- **Time saved:** ~
- **PR:** #25

### 2026-12-24 · Mark · AI Rival Coach: Page shell

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Build the page layout from the Figma frame, reusing the app's existing assets instead of adding new ones. Layout only, no working controls.
- **Produced:** The `/practice` page (`page.tsx`, `PracticeBoard.tsx`, `Panel.tsx`) with the draft, strategy board, laning map, tendencies, critique and chat sections, plus an "AI Rival Coach" menu link.
- **Changed:** Left out the Figma's icons, Lato font and textured minimap to stay with assets already in the app.
- **Result:** Lint and the 10 frontend tests pass; checked at desktop and phone width. The production build still fails because of three empty pages outside this change.
- **Time saved:** ~
- **PR:** ~

### 2026-12-24 · Junie · AI Rival Coach: Documentation update

- **Tool:** Junie CLI
- **Asked:** Check the approved page-shell entry against its listed files and add it to the AI Rival Coach documentation.
- **Produced:** Added the approved page-shell entry and reviewed `page.tsx`, `PracticeBoard.tsx`, `Panel.tsx` and `NavBar.tsx` against its description.
- **Changed:** Documentation only; no code changed. The listed files match the logged work.
- **Result:** The three unrelated pages named in the entry (`planner/page.tsx`, `series/new/page.tsx` and `stage/page.tsx`) are empty. I did not rerun lint, frontend tests or the production build.
- **Time saved:** ~
- **PR:** ~

### 2026-12-24 · Arielle · AI Rival Coach: Tendencies endpoint (#29)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Add the `/ai-coach` router with `GET /ai-coach/tendencies`, write the endpoint tests, and check the endpoint against real GRID data.
- **Produced:** `routers/ai_coach.py` (reuses the scouting router's shared `ScoutingStatsService`), registered in `main.py`; `tests/test_ai_coach_api.py` with 8 tests (result pass-through, the shared service, non-ok statuses as 200, invalid `team_id` as 422).
- **Changed:** The first real-data call returned no teams because `STL_DATA_DIR` in `.env` pointed to the wrong folder; fixed by setting the full path to the GRID data.
- **Result:** 174 tests pass. On real data for Cloud9 Kia (137 games), comfort-pick usage fell from 18% in Game 1 to 10% in Games 4–5, with confidence from High (Game 1) to Low (Games 4–5). The first request loads all series files and is slow; after that the endpoint answers immediately.
- **Time saved:** ~
- **PR:** #29

### 2026-12-24 · Arielle · AI Rival Coach: Tendencies endpoint test review (#29)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Review the endpoint tests, add tests for the OpenAPI entry, a `team_id` with surrounding spaces and a response with `null` usage bars, and check that every test removes its dependency overrides.
- **Produced:** 3 new tests (11 in the file) and a fixture that clears overrides before and after each test, even when one fails.
- **Changed:** Nothing to fix. Junie found that the router passes `" 47351 "` through untrimmed; `get_report` trims it, so the response is correct, and the test now documents where the trimming happens.
- **Result:** 11 passed; 177 in the full suite.
- **Time saved:** ~
- **PR:** #29

### 2026-12-25 · Arielle · AI Rival Coach: Critique endpoint (#32)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Add `POST /ai-coach/critique` on top of the critique service, then check it on real data.
- **Produced:** The endpoint reuses the scouting service and Roj's player pools provider and calls `critique_draft()`; invalid drafts get 422 from the schema.
- **Changed:** Nothing after the check.
- **Result:** A real draft (Cloud9 Kia vs. 100 Thieves, Game 3) returned a grounded critique: every evidence line matched a computed fact, champion IDs matched between Supabase and the GRID files, and nothing was invented. The advice was shallow (it mostly restated facts); follow-up planned.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Critique endpoint tests (#32)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Test `POST /ai-coach/critique` with both dependencies overridden: result pass-through and argument order, statuses, real wiring without calling the LLM, invalid drafts, OpenAPI.
- **Produced:** 9 tests.
- **Changed:** Junie also patched `critique_draft`'s default `llm` argument, which still held the original `chat`; patching the module alone could have let the test call Groq.
- **Result:** 20 endpoint tests; 217 in the full suite.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Match picker endpoints (#32)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Endpoints for the "Match to practice" and "Game" dropdowns.
- **Produced:** Schemas, `services/ai_coach_matches.py` (SQL over `grid.series`, `grid.games`, `grid.teams`; series grouped into two teams regardless of side, optional team filter, newest first) and `GET /ai-coach/series` and `GET /ai-coach/series/{series_id}/games` (503 if the database fails, 404 for a series with no games).
- **Changed:** Fixed import order and a leftover comment flagged by `ruff`.
- **Result:** On real data, Cloud9 Kia's 53 series all included Cloud9 Kia, newest first; one Bo5 vs. LYON listed games 1–4 with sides and winners (LYON won 3–1).
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Match picker tests (#32)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Test the row conversion, the SQL parameters, and both routes (lists, team filter, 404, 503, 422, OpenAPI).
- **Produced:** `tests/test_ai_coach_matches.py` and new endpoint tests.
- **Changed:** Nothing needed.
- **Result:** 233 tests in the full suite.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Comfort picks per player (#32)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Make the tendencies chart readable: the team's top 5 champions clustered in two roles, so usage stayed at 10–18%.
- **Produced:** Comfort picks are now each current player's top 2 champions from the player pools, with role and player name, falling back to the top 5 overall when pools are unavailable; `comfort_source` says which was used. The endpoint passes the pools provider, and one endpoint test was updated for the new argument.
- **Changed:** A schema type had been placed inside a model class; moved to the top level.
- **Result:** On real data, Cloud9 Kia's Game 1 usage rose from 18% to 30%. Players' wide pools cap usage near 30%; Games 4–5 are too small to read.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Comfort pick tests (#32)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Test per-player comfort picks: ranking and ties, shared champions, sparse players, usage, the fallback, the trimmed team ID and database errors.
- **Produced:** `TeamPools` test builders and 11 new tests.
- **Changed:** Nothing needed.
- **Result:** 20 tendencies tests; 244 in the full suite.
- **Time saved:** ~
- **PR:** [#32]