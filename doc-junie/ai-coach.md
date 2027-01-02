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

### 2026-12-29 · Mark · AI Rival Coach: Critique claim checks

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Make the critique say only what its evidence supports, give more useful advice, and make its errors clear.
- **Produced:** Code checks for every AI sentence and the takeaway; two new kinds of facts (usual rival picks that were left open, and champions a player has more games on); use of all games when a game number has too few; separate error messages with the facts still shown; at most 2 AI requests per critique.
- **Changed:** After the first version, extra test sentences showed three invented claims getting through, so the word lists were tightened. A trial with real data and the real AI, before the last fix, dropped 31 of 54 problems and 0 of 28 strengths, and kept 1 of 7 takeaways. A sentence whose wording fails now becomes the plain fact, bad facts are added when the AI names no problem, a failed or missing takeaway is written by code, and a note says so. A new check also stops a takeaway from praising a bad fact.
- **Result:** 403 backend and 32 web tests pass, and lint is clean. Six AI situations were checked in the browser with made-up data and a fake AI. The checks compare names, numbers and certain words, not full meaning. Not tested: the fixed version with the real AI, GRID data and Supabase, and `ruff`.
- **Time saved:** ~
- **PR:** branch `feature/ai-coach-critique-checks`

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

### 2026-12-29 · Mark · AI Rival Coach: Scouting data from Supabase

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Load the AI Coach's scouting data quickly, show how complete it is, and make loading errors clear.
- **Produced:** `services/scouting_database.py`, which reads past games from Supabase for tendencies and the critique (without a database, the GRID files are still used); a note that says how many games had no full draft; plain error messages and "Try again"; tests that compare the database with the GRID files.
- **Changed:** After the first version, one endpoint test was made stricter. No wrong behaviour was found in the checks.
- **Result:** 356 backend and 41 web tests pass, and lint is clean. On a made-up backend, the coach and the Scout Report gave the same numbers for six teams, and tendencies appeared without the 20-second file wait. On real data, the first load took about 4 seconds, against 95 seconds for the files. 31 of 44 teams get identical tendencies from both; for 8 teams the numbers differ, because Supabase has 17 games whose files the loader rejects as broken. `ruff` was not run.
- **Time saved:** ~
- **PR:** branch `feature/ai-coach-scouting-data`

### 2026-12-25 · Arielle · AI Rival Coach: Endpoints and comfort picks (#32)

- **Tool:** Claude (claude.ai chat, Claude Opus 5.5)
- **Asked:** Add critique and match-picker endpoints, and improve tendencies with per-player comfort picks.
- **Produced:** Critique and match-picker endpoints; top-two comfort picks per player with a team-picks fallback.
- **Changed:** Fixed Ruff issues and moved a schema type to the top level.
- **Result:** Real-data checks passed; the critique was grounded but shallow. Game 1 comfort usage rose from 18% to 30%.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-25 · Arielle · AI Rival Coach: Endpoint and comfort-pick tests (#32)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Test the critique and match-picker endpoints and per-player comfort picks.
- **Produced:** Synthetic tests for endpoint behavior, validation, wiring, ranking and fallbacks; guarded against real LLM calls.
- **Changed:** Patched the critique function’s bound default LLM argument in the test.
- **Result:** 244 tests passed in the full suite after the comfort-pick tests.
- **Time saved:** ~
- **PR:** [#32]

### 2026-12-27 · Mark · AI Rival Coach: Practice page and Draft scenario (#27, #33)

- **Tool:** Claude Code (Claude Opus 5.6) for the code and tests; Junie CLI checked the page-shell log entry against the files.
- **Asked:** Build the `/practice` page from the Figma with the app's existing assets, then connect it to the AI Coach endpoints and the opponent draft engine.
- **Produced:** The page layout and menu link (#27). The match, team and game dropdowns and the tendencies chart load from the AI Coach endpoints, with loading, error and retry states. The Draft scenario plays a full 20-turn draft: `POST /ai-coach/opponent-action` makes each rival pick and ban and gives its reasons. It has suggestions, undo and restart, and a finished draft unlocks the critique.
- **Changed:** Kept the app's minimap, icons and fonts instead of the Figma's. The first draft version used simple rival rules in the browser; Arielle's engine replaced them. The page estimates each rival pick's role because the endpoint does not return one.
- **Result:** Lint and 30 frontend tests pass; no backend changes. Checked in the browser against the real routes and engine with made-up data and a fake critique reply, not yet with Supabase, GRID data or Groq. Only Game 1 can be drafted, because no endpoint returns the drafts of earlier games. The production build still fails on three empty pages outside this work.
- **Time saved:** ~
- **PR:** [#27](https://github.com/mcvandish123/MacroMind-Labs/pull/27), [#33](https://github.com/mcvandish123/MacroMind-Labs/pull/33), [#36](https://github.com/mcvandish123/MacroMind-Labs/pull/36)

### 2026-12-29 · Mark · AI Rival Coach: Games 2 to 5 and rival roles

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Let coaches practise Games 2 to 5 with Fearless locks, use the backend's estimated rival roles, and remove the dead ends in the draft.
- **Produced:** Locks for champions picked in earlier games, for both teams; a check for matches that weren't Fearless; a note for each earlier game that is missing or incomplete; a dropdown for "Role unclear" picks; choosing for a rival that has no move; messages for limited or missing data. The games endpoint now returns each game's picks and bans.
- **Changed:** The backend's `estimated_role` replaced the page's own guess. After trying the page in the browser: better spacing in the role dropdowns, locked champions lined up by game, and clearer button text.
- **Result:** Lint, 52 web tests and 299 backend tests pass. Nine made-up matches were tried in the browser, including a full Game 3 draft up to the critique. On real data, 8 drafts of Games 3 and 4 finished through the backend with no repeated or locked champion; that run also had changes that aren't in this branch. The page was not tried with real data, and `ruff` was not run. The production build still fails on three empty pages outside this work.
- **Time saved:** ~
- **PR:** branch `feature/ai-coach-practice-series`

### 2026-12-27 · Arielle · AI Rival Coach: Opponent draft engine (#34)

- **Tool:** Claude (claude.ai chat, Claude Sonnet 5.6)
- **Asked:** Build an opponent that picks and bans like a real GRID team, with a backtest and an endpoint.
- **Produced:** `services/ai_coach_opponent.py` (code scores champions by team habit, player comfort and overall popularity; no LLM), its schemas, `POST /ai-coach/opponent-action`, `scripts/opponent_backtest.py`, and tests for the service and endpoint.
- **Changed:** Fixed an import-order error that `ruff` found in the backtest script.
- **Result:** On the latest 200 games, the team's actual choice was in the engine's top 3 for 23.8% of picks (popularity baseline 19.4%) and 32.9% of bans (baseline 26.2%), over 2,000 actions each. Swagger checks on real data confirmed that drafted champions are excluded and bans use the user's player pools. Known gap: an unknown `user_grid_id` is not flagged.
- **Time saved:** ~
- **PR:** 34

### 2026-12-29 · Mark · AI Rival Coach: Legal moves for the rival

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Stop the AI rival from leaving out legal champions, getting stuck, or using games played after the one being practised.
- **Produced:** Fixes in `services/ai_coach_opponent.py`: a champion is limited to its recorded roles only after 5 games, the rival makes a labelled guess when no champion has evidence, only games with a recorded draft are counted, and gaps in earlier games no longer block a move. An optional `before_game_id` hides later games. 25 new test functions.
- **Changed:** After the first version, two new tests had wrong made-up data and were corrected, and the illegal-draft tests now also check the message.
- **Result:** 359 backend tests pass, and 31 of 31 drafts on a stand-in backend finished with legal moves. On real data, over 150 games, the top-3 hit rate stayed the same: 23.8% of picks (23.9% before) and 31.6% of bans (no change). `ruff` was not run.
- **Time saved:** ~
- **PR:** branch `fix/ai-coach-rival-picks`

### 2026-12-27 · Arielle · AI Rival Coach: Opponent tests and backtest (#34)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Review the opponent engine and endpoint tests, check the backtest for look-ahead, and use synthetic test data.
- **Produced:** Tests for opponent draft behavior, API wiring and backtest chronology. Restricted backtest targets to externally verified Fearless series, while retaining earlier games as context.
- **Changed:** Replaced format inference from picks with required Fearless series IDs; added tests for selection, locks and invalid inputs.
- **Result:** The last full test run passed 284 tests and Ruff passed. The opponent endpoint is not yet connected to the practice draft; branch review found further cases to check before sharing.
- **Time saved:** ~
- **PR:** #34

### 2026-12-29 · Mark · AI Rival Coach: Fearless backtest

- **Tool:** Claude Code (Claude Opus 5.6)
- **Asked:** Test the AI rival on more matches confirmed as Fearless, and compare it fairly with "most popular champion".
- **Produced:** `scripts/fearless_events.json` with 35 tournaments and their official sources (LoL Esports articles, and PDFs from Riot's rulebook library, `competitiveops.riotgames.com`); match selection by tournament and date; results by game number with a margin of error; never-offered counts; a repeated-champion warning; 19 new test cases.
- **Changed:** A test showed that event names with a long dash were not matched, so the name comparison was corrected. The extra day after a tournament no longer extends the user's own `--to` date.
- **Result:** 314 backend tests pass on made-up data. First real run, 150 games from 49 matches: the team's real choice was in the rival's top 3 for 23.9% of picks ("most popular": 18.6%) and 31.6% of bans ("most popular": 23.7%). `ruff` was not run.
- **Time saved:** ~
- **PR:** branch `feature/ai-coach-backtest`

### 2026-12-29 · Arielle · AI Rival Coach: Estimated opponent roles (#40)

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Guide a backend change that returns the rival's estimated role with opponent options, without involving frontend work.
- **Produced:** Instructions for adding optional `estimated_role` to the response and estimating it from role evidence and lineup constraints; ambiguous or unknown roles and bans return `null`.
- **Changed:** Arielle typed the backend and synthetic tests; Junie reviewed that the requested changes were present.
- **Result:** Arielle reported running formatting and test commands; results were not shared. Frontend integration remains assigned separately.
- **Time saved:** ~
- **PR:** #40

### 2026-12-30 · Arielle · AI Coach chat and practice UX

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Add a single-question opponent chat to `/practice`, then make chat submissions and manual draft choices clearer.
- **Produced:** A chat panel connected to `POST /ai-coach/chat`, showing the submitted question, answer and cited evidence; it clears the input, scrolls to the exchange and blocks duplicate in-flight requests. “Choose another” now stages a pick or ban until the user explicitly locks it.
- **Changed:** Added frontend chat types/client integration and draft-context mapping, plus chat and draft confirmation UI states. Backend chat and synthetic tests were added earlier in this branch; no live provider call was used for automated checks.
- **Result:** Backend suite passed 569 tests; practice-state tests passed (35), and targeted ESLint checks passed. The frontend build reached type-checking but failed on generated route-validator errors in unrelated pages. Browser verification of the final interaction was not performed; specific questions can still receive a generic unavailable response, and chat does not receive the rival engine's pick reasons.
- **Time saved:** ~
- **PR:** #50

### 2027-01-02 · Arielle · AI Coach chat: History, Enter-to-send and clearer errors #52

- **Tool:** Junie in PyCharm (JetBrains AI Ultimate)
- **Asked:** Send chat messages with Enter, keep a scrollable history of earlier questions, match the scrollbar to the page, and explain chat failures so users understand them.
- **Produced:** Enter sends and Shift+Enter adds a line; a session-only history where each question keeps its own answer, evidence and retry; a navy, gold and teal scrollbar without the gap above "Try asking". "Not enough data" now names the opponent, its number of complete drafts and the 5-draft minimum. Rate limit, timeout and missing key get their own messages.
- **Changed:** Backend logs now name the failure type (for example `rate_limit` or `invalid_json`) without questions, team IDs, model output or provider details. The real "not enough data" replies were for Zeu5 Esports, which has only 4 complete drafts, so Groq was never called.
- **Result:** 591 backend tests and 35 practice-state tests pass; ESLint and Ruff pass on the changed files. Not yet checked in the browser after the last UI change. History is not sent to the AI, so each question is still answered on its own.
- **Time saved:** ~
- **PR:** #52