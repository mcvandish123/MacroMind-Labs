## LOGS:

### 2026-12-18 · Lucas Brandon Santos · Scout Report Supabase setup (in progress)

- **Tool:** PyCharm + Junie.
- **Asked:** Help set up Supabase for the backend and use this file for Scout Report documentation.
- **Produced:** An inspection of the existing Supabase configuration and backend dependencies.
- **Changed:** No database configuration or schema was changed.
- **Result:** The backend has an optional `DATABASE_URL` setting, but the local URL is not configured and the existing Python environment has no `psycopg` driver. The team's Supabase log records an earlier shared-pooler connection test; this local connection has not been tested.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-18 · Lucas Brandon Santos · GRID scouting provider

- **Tool:** PyCharm + Junie.
- **Asked:** Implement the first Scout Report milestone by establishing safe GRID-backed scouting data.
- **Produced:** A streaming, cached provider, normalized scouting schemas, and synthetic tests for session validity, partial states, missing data, and repeated events.
- **Changed:** Added `apps/apis/src/api/schemas/scouting.py`, `apps/apis/src/api/services/data_loader.py`, and `apps/apis/tests/test_scouting.py`.
- **Result:** Targeted pytest passed (9 tests), Ruff passed, and the IDE build reported success with limited diagnostics. A live feed smoke check normalized one valid session, three games, and 60 draft actions as partial because optional metadata tables are absent. No source or derived GRID data was added to the repository.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-18 · Lucas Brandon Santos · Scout Report historical analytics and filters

- **Tool:** PyCharm + Junie; PowerShell.
- **Asked:** Implement the historical analytics and report filters in the approved Scout Report plan.
- **Produced:** A sample-aware `GET /scouting/report` API, explicit pick/ban denominators and confidence tiers, pre-game score and recent-period calculations, unsupported Fearless-fallback status, and a documented shared contract for Scout Report and Planner clients.
- **Changed:** Added analytics in `apps/apis/src/api/services/scouting_stats.py`, the endpoint in `apps/apis/src/api/routers/scouting.py`, registration in `apps/apis/src/api/main.py`, API coverage in `apps/apis/tests/test_scouting_stats.py`, and the contract in `apps/web/src/features/scouting/README.md`; extended `apps/apis/src/api/schemas/scouting.py` for report responses.
- **Result:** The targeted scouting suites passed (17 tests), the full backend suite passed (73 tests), and `ruff check .` passed. Team-side, game-number, and pre-game-score filters and invalid-filter HTTP validation are covered. The IDE build reported success with limited diagnostics available. Fearless fallback remains explicitly unsupported because the inspected feeds do not establish lock scope and comparable role/player context; Planner files and persistence were not changed.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-18 · Lucas Brandon Santos · Responsive Scout Report interface

- **Tool:** PyCharm + Junie; PowerShell.
- **Asked:** Implement the responsive Scout Report interface and typed API integration according to the approved plan.
- **Produced:** A team comparison view with GRID-backed team selection, side/game/pre-game-score filters, champion pick/ban observations, sample-size confidence, coverage and methodology states, and an explicit pending summary area.
- **Changed:** Updated `apps/web/src/app/scouting/page.tsx`, added `apps/web/src/features/scouting/ScoutReport.tsx`, extended `apps/web/src/services/api.ts` and `apps/web/src/services/api-types.ts`, documented the visual state in `apps/web/src/features/scouting/README.md`, and added ambiguous-team-name coverage in `apps/apis/tests/test_scouting_stats.py`.
- **Result:** Backend pytest passed (76 tests), `ruff check .` passed, and `npm run lint` passed. The Next production build compiled the application bundle but its type-check phase remains blocked by four pre-existing empty teammate route placeholders; the IDE build reported success with limited diagnostics. The supplied frames show Game Summaries expanded as an alternate right-side state; current placement remains inline pending Step 4. No browser-based viewport or interaction run was performed. Fearless fallback remains unsupported by the inspected feed evidence.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-18 · Lucas Brandon Santos · Scout Report official summaries and Planner integration

- **Tool:** PyCharm + Junie; PowerShell.
- **Asked:** Complete the approved Scout Report plan, including official Planner completion summaries and editable coach notes.
- **Produced:** A stateless main-branch summary normalizer, Planner completion handoff, idempotent browser-local summary storage, confidence derivation from uniquely matched GRID teams, and a responsive expandable summaries panel.
- **Changed:** Updated `apps/apis/src/api/schemas/scouting.py`, `apps/apis/src/api/routers/scouting.py`, `apps/apis/tests/test_scouting_summaries.py`, `apps/web/src/app/series-planner/PlannerBoard.tsx`, `apps/web/src/features/scouting/ScoutReport.tsx`, `apps/web/src/features/scouting/README.md`, and `apps/web/src/services/api.ts`; added `apps/web/src/features/scouting/GameSummaryPanel.tsx`, `summary-store.ts`, `summary-store.test.mjs`, `summary-confidence.ts`, and `summary-confidence.test.mjs`.
- **Result:** The summary API tests passed (4 tests), the full backend suite passed (80 tests), `ruff check .` passed, `npm run lint` passed, and the two frontend Node test files passed (4 tests total). The Next.js production bundle compiled, but its TypeScript stage remains blocked by the existing empty `planner`, `practice`, `series/new`, and `stage` route files. The IDE build reported success with limited diagnostics. Summaries remain browser-local because a compatible configured Supabase persistence service is unavailable; no schema or migration was added. No browser-based interaction run was performed.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-22 · Lucas Brandon Santos · Series-aware Scout Report and matchup confidence

- **Tool:** Junie in PyCharm; PowerShell.
- **Asked:** Connect Scout Report to the Series Planner, use the local GRID history more fully for confidence, and document the completed scouting work.
- **Produced:** `GET /scouting/matchup` with context, overall and recent sample confidence, Wilson rate intervals, and head-to-head; a series-aware Scout Report; official game cards sourced from the saved Planner draft; coach notes kept local by series/game.
- **Changed:** Updated the scouting schemas, service, router and tests; added series loading, shared GRID team selection, summary cards and `ConfidenceBadge`; revised `summary-store.ts`, its tests and this contract README. Removed the superseded summary-confidence module and test.
- **Result:** Backend pytest passed (144 tests) and Ruff passed. Frontend Node tests passed (10 tests) and `npm run lint` passed. The production bundle compiled, but the TypeScript stage remains blocked by the existing empty `planner`, `practice`, `series/new`, and `stage` route modules. The local GRID smoke check returned Cloud9 Kia (47351) overall `high`, n=137, and 29 Cloud9–FlyQuest games (16–13); the response status is partial because the feed contains incomplete/unusable sessions. The new GRID-ID columns are in the SQL migration but were not applied or verified against live Supabase. Vercel does not include the local GRID files, so file-based scouting can be unavailable there. No browser interaction run was performed.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-25 · Lucas Brandon Santos · Scout Report Frontend — Figma Design Integration

- **Tool:** Junie in PyCharm; PowerShell; Chrome DevTools CLI bundled with the IDE.
- **Asked:** Rebuild the Scout Report to match the Figma frames `4. Scout Report.png` and `4. Scout Report-1.png`, using the exported Figma CSS and the HiArrowNarrowRight icon as references. Keep all existing data, filters and Series Planner integration, and show no invented statistics.
- **How Junie was used:**
  - Read the code, both PNGs and the 26,795-line Figma CSS. A helper agent extracted the CSS values into a short token list.
  - Proposed a plan, and three decisions were made with me: an opt-in NavBar `links` prop, a new backend endpoint for situational stats, and a collapsible Report settings panel.
  - Implemented the plan, then checked the page in a local browser against the PNGs.
- **Produced:**
  - The Figma Scout Report: background glows, Prep Day navigation and tabs, controls row, two team comparison cards, Picks and Bans by Situation, Fearless Fallbacks, Recent Changes, and the Game Summaries overlay.
  - `GET /scouting/situations`: top picks and bans by side, game number and Leading/Tied/Trailing. Standing comes from the selected team's pre-game score; unknown sides and scores are counted and left out.
- **Changed:**
  - Backend:
    - Added the situation models to `apps/apis/src/api/schemas/scouting.py`.
    - Added `get_situations` and helpers to `apps/apis/src/api/services/scouting_stats.py`; existing methods and `METHODOLOGY` are unchanged.
    - Added the route to `apps/apis/src/api/routers/scouting.py`.
    - Added `apps/apis/tests/test_scouting_situations.py`.
  - Frontend:
    - Added the opt-in `links` prop and `prep-day` page to `apps/web/src/components/NavBar.tsx`; the default output is unchanged.
    - Added the situation types and client to `apps/web/src/services/api-types.ts` and `api.ts`.
    - Rebuilt `ScoutReport.tsx` and `GameSummaryPanel.tsx`.
    - Added `fonts.ts`, `report-view-model.ts` and `report-view-model.test.mjs`.
    - Added `components/` with ScoutIcons, TierBadge, SegmentedToggle, ReportSection, ChampionPortrait, PrepDayTabs, ReportControls, ReportSettings, TeamComparisonCard, SituationBreakdown, FearlessFallbacks and RecentChangesSection.
    - Updated the scouting `README.md`.
  - `ConfidenceBadge.tsx`, `layout.tsx`, `globals.css`, env files and database schemas were not changed.
- **Decisions:**
  - Badges keep backend tiers: the Figma shows "HIGH · 12 GAMES", but 12 games is Low.
  - Situation bar segments are scaled by each slice's rate, and exact counts appear on hover and to screen readers.
  - Recent Changes cards are labelled from the existing recent and previous counts: New, Shift and Dropped.
  - Fearless shows the backend's "unsupported" message and no champions.
  - Game summaries show the winner, running score and matchup confidence, not generated text.
  - Situational breakdowns cover the full GRID history, while Report settings filters still apply to the comparison cards and Recent Changes.
- **Result:**
  - Backend: pytest passed (216 tests, 8 new) and Ruff passed.
  - Frontend: `npm run lint` passed and Node tests passed (10 tests, 7 new). `tsc --noEmit` shows errors only in generated `.next` validator files for the existing empty `planner`, `series/new` and `stage` route modules. `npm run build` compiled, then failed type checking on those same modules.
  - Browser check with local GRID data at 1440px:
    - The default page and the open Game Summaries panel (series 11) were compared with both PNGs, and the By Side colours were corrected afterwards.
    - Cloud9 Kia's situation slices each add up to 137 complete drafts.
    - Escape, the close button and the icon each close the panel and return focus to the icon.
    - Switching Picks and Bans made no network request, and switching back to a team reused its cached data.
    - Prep Day links and the planner link keep `?seriesId=`, and Series Planner still shows the five-link NavBar.
    - No horizontal overflow at 1920, 1366, 1280, 1024, 768 and 390px.
  - The first GRID load took about 130s before results were cached.
- **Limitations:** Live Supabase was not written to; a series that already existed was used. Error and empty states were checked through tests and code paths, not by stopping the backend. The shared NavBar keeps its own type size. Report settings and data-quality notes are additions not in the Figma frames. Figma's "Bans Orianna first" card needs ban order, which the API doesn't provide.
- **Human review needed:** Visual sign-off against the Figma frames. Confirm that rate-scaled situation bars and the New/Shift/Dropped rules suit coaches. Review the shared NavBar `links` prop with its owners.
- **Time saved:** Not measured.
- **PR:** Pending.

### 2026-12-27 · Lucas Brandon Santos · Faster GRID loading for the Scout Report

- **Tool:** Junie in PyCharm; PowerShell.
- **Asked:** Fix the slow first load behind the Scout Report. The cache was only in memory, parallel requests each started their own 2–3 minute load of all 745 series, and nothing loaded the data at startup.
- **Produced:**
  - Single-flight loading in `apps/apis/src/api/services/data_loader.py`: thread-safe index and cache access and one lock per series, so parallel requests wait for the same load instead of starting another one. `invalidate()` uses the same locks.
  - One full-dataset load at a time in `apps/apis/src/api/services/scouting_stats.py`, plus a `warm_up()` method.
  - `apps/apis/src/api/services/scouting_warmup.py`, started from a FastAPI `lifespan` in `apps/apis/src/api/main.py`. It loads the data in a background thread without slowing startup, and skips quietly when `lol/series.csv` is missing (for example on Vercel).
  - A `SCOUTING_WARMUP` setting in `apps/apis/src/api/core/config.py`, documented in `apps/apis/.env.example` (set it to `false` to turn the warm-up off).
  - `apps/apis/tests/test_scouting_loading.py`: 8 parallel loads of one series read it once, 3 parallel `get_teams` calls load each series once and match, and the warm-up is skipped when disabled or when the data is missing.
- **Changed:** Statistics, response shapes and results are unchanged. `tests/conftest.py` sets `SCOUTING_WARMUP=false` so tests never load the real GRID data. The Scout Report loading text now says "Loading GRID data. The first load after a backend restart can take about 3 minutes." No retries or extra requests were added. The optional disk cache was not needed.
- **Result:** `uv run python -m pytest` passed (290 tests), and Ruff, frontend ESLint and `git diff --check` passed. With the live backend, 3 parallel `/scouting/teams` requests all returned the same 44 teams from 745 indexed series, about 150 s after a cold start. After the warm-up, 3 requests took 0.043 s in total.
- **Limitations:** The cache is still in memory, so each backend restart (including `fastapi dev` reloads) runs the warm-up again. The warm-up now starts at startup instead of when the first user opens the page.
- **Time saved:** Not measured.
- **PR:** Pending (feat/series-planner-figma-redesign).

### 2026-12-30 · Lucas Brandon Santos · Skipped bans in the Scout Report and Series Planner

- **Tool:** Junie in PyCharm; PowerShell.
- **Asked:** Find out what "banned champions don't work in the scout report" means, then fix what was found.
- **How Junie was used:**
  - Ran the backend's own loader and report code, read-only, on all 745 local GRID series. Every one of the 16,782 bans was read with a champion name, and every team's report returned a "Most banned" list (for example Cloud9 Kia: Varus 34, Pantheon 28, Lucian 24 in 137 games). So ban stats worked in general.
  - Found the real problem: games where a team skipped a ban. 13 of 1,680 games have one (8 games with 9 bans, 5 with 8).
    - The loader only counted a draft as complete with exactly 20 actions, so these games were left out of the pick and ban stats.
    - The report status checked every series in the dataset, so these 13 games put the "Partial GRID coverage" warning on every team's report.
    - The Planner could not record a ban without a champion, so a game with a skipped ban could not be completed and never reached Game Summaries.
  - Proposed the fix, then implemented it once Lucas approved.
  - Helped get the app running for testing. `uv run fastapi dev` failed with "uv trampoline failed to canonicalize script path" because of broken launchers in `apps/apis/.venv` (uv issue #17341). `uv sync --reinstall` fixed it, with no change to package versions or code. A "Saved series could not be reached" 503 was traced to `_connect` in `apps/apis/src/api/services/supabase_series_store.py`. A test connection to the Supabase pooler worked, so the 503 was most likely a temporary connection problem.
- **Changed:**
  - Backend:
    - `apps/apis/src/api/services/data_loader.py`: a draft is complete when each team has 5 picks and at most 5 bans. A ban with no champion is left out quietly instead of being reported as a bad action.
    - `apps/apis/src/api/services/scouting_database.py`: the same rule for the Supabase path used by the AI Coach. A missed-ban row still uses a ban slot. Any other dropped row still makes the draft partial.
    - `apps/apis/src/api/services/scouting_stats.py`: a new `_has_partial_team_data` helper, so `get_report`, `get_situations` and `get_matchup` only check the selected team's (or teams') own series and games.
    - `apps/apis/src/api/schemas/planner.py` and `apps/apis/src/api/services/draft_rules.py`: a ban's `champion_id` can be `null`. A pick still needs one, and a blank string is still rejected. A skipped ban still uses one of the team's 5 ban slots.
    - Tests added to `test_scouting.py`, `test_scouting_database.py`, `test_scouting_stats.py`, `test_draft_rules.py` and `test_scouting_summaries.py`.
  - Frontend:
    - `apps/web/src/app/series-planner/components/ChampionPicker.tsx`: an optional "Skip ban" button, shown only when choosing a ban.
    - `apps/web/src/app/series-planner/PlannerBoard.tsx`: records a skipped ban, shows it as a dashed "None" slot, and confirms with "No ban recorded for <team>".
    - `apps/web/src/features/scouting/GameSummaryPanel.tsx`: shows a skipped ban as "No ban".
    - `apps/web/src/services/api.ts`, `planner-state.ts`, `ChampionPoolsPanel.tsx` and `apps/web/src/app/series-setup/series-links.ts`: handle a missing champion. Skipped bans never add Fearless locks.
- **Decisions:**
  - In the Planner, a skipped ban is saved as a ban with no champion, not left out, so a finished game still has 20 actions and the game summary check in `schemas/scouting.py` didn't need to change.
  - Only a ban with no champion is accepted. Any other bad draft data still marks the game partial.
  - Older saved drafts always have a champion, so they are not affected.
- **Result:**
  - Backend: pytest passed (559 tests) and Ruff passed on every changed file. A full `ruff check .` still reports 3 existing errors in AI Coach files (`ai_coach_critique.py` and `test_ai_coach_critique.py`) that this work didn't touch.
  - Frontend: `npm run lint` passed and the Node tests passed (62 tests). `tsc --noEmit` is still blocked only by generated `.next` validator errors for the existing empty `planner`, `series/new` and `stage` routes.
  - Lucas ran the app locally and approved the changes. Junie did not do its own browser check.
- **Limitations:** The team list message on the Scout Report (`get_teams`) still counts partial series across the whole dataset. The Supabase scouting path was checked with tests only, not against live data. No draft with a skipped ban was saved to live Supabase.
- **Human review needed:** Confirm with whoever reported the issue that skipped bans were what they meant. Check that the "Skip ban" button and the "None" slot fit the Planner design.
- **Time saved:** Not measured.
- **PR:** Pending (fix/scouting-skipped-bans).