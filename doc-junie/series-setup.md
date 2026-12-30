## LOGS:

### 2026-12-15 · Benjamin Asjali · Series Setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm
- **Asked:** Read the project context file and summarize the project, its rules, and what each feature still needs.
- **Produced:** A summary of the stack, the finished Series Planner, the empty placeholder features, the GRID data rules, and known issues.
- **Changed:** Nothing; Benjamin chose Series Setup as his feature from the summary.
- **Result:** Confirmed Series Setup had to keep the planner's `blue_team`/`red_team`/`best_of`/`fearless` fields so Series Planner keeps working.
- **Time saved:** Not measured
- **PR:** Not opened yet

### 2026-12-15 · Benjamin Asjali · Series Setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm
- **Asked:** Build the Series Setup backend from the feature description and mockup: team names, Bo3/Bo5, Fearless toggle, a scenario style per team, map scenarios, Run Scenario, results, coach notes, and a handoff to Series Planner.
- **Produced:** Extended `apps/apis/src/api/schemas/series.py` and `apps/apis/src/api/routers/series.py`; added `apps/apis/src/api/services/series_store.py` (in-memory store) and `apps/apis/src/api/services/series_map_simulation.py` (rule-based run); added `apps/apis/tests/test_series_setup.py`.
- **Changed:** Benjamin paused the work to switch to the `feat/series-setup` branch before any files were written. Claude fixed two Ruff warnings and replaced the old `len(_store) + 1` series ids, which could repeat after a delete.
- **Result:** 56 backend tests passed (29 new, all with made-up data) and `uv run ruff check .` was clean. The run uses only the coach's own map plan, no GRID data.
- **Time saved:** Not measured
- **PR:** Not opened yet

### 2026-12-15 · Benjamin Asjali · Series Setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm
- **Asked:** Build the Series Setup frontend page, even if incomplete, and put its button next to the Series Planner button.
- **Produced:** `apps/web/src/app/series-setup/` (`page.tsx`, `SeriesSetupBoard.tsx`, `setup-state.ts`, and `components/SeriesSettingsForm.tsx`, `MapEditor.tsx`, `ResultsPanel.tsx`); added Series Setup calls to `apps/web/src/services/api.ts` and the "Open Series Setup" button to `apps/web/src/app/page.tsx`.
- **Changed:** Claude read the Next.js 16 docs in `node_modules/next/dist/docs/` first, as `AGENTS.md` requires. The map is an original SVG drawing, not the game's map art from the mockup.
- **Result:** `npm run lint` passed. "Continue to Series Planner" opens `/series-planner?seriesId=N`, so the planner loads the series directly.
- **Time saved:** Not measured
- **PR:** Not opened yet

### 2026-12-15 · Benjamin Asjali · Series Setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome
- **Asked:** Check that the page works end to end in a real browser.
- **Produced:** A browser run through creating a series, editing settings, adding a scenario, placing and moving icons, drawing paths, running, saving, writing notes, and opening Series Planner.
- **Changed:** Saving after a preview run cleared the result on screen; it now re-runs the saved plan so the result is kept and stored. Playback was slowed so the movement is easy to follow.
- **Result:** No console errors, and Series Planner loaded the new series. `npm run build` still fails on other features' empty placeholder pages. Starting the backend needed `uv run python -m fastapi dev` because the `.venv` was created before the folder moved.
- **Time saved:** Not measured
- **PR:** Not opened yet

### 2026-12-19 · Alexzander Rojan Payot · Save series and map scenarios in Supabase (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5)
- **Asked:** Keep series, map scenarios and coach notes after the API restarts, without changing Benjamin's pages or endpoints.
- **Produced:** `apps/apis/sql/002_app_schema.sql` (`app.series` and `app.scenarios`, RLS on), `apps/apis/src/api/services/supabase_series_store.py`, `apps/apis/tests/conftest.py`; `routers/series.py` uses Supabase when `DATABASE_URL` is set and the in-memory store otherwise.
- **Changed:** The tables are in their own `app` schema because the GRID loader empties every `grid` table. Tests always use the in-memory store, because they clear all series and would have wiped the team's saved work.
- **Result:** Benjamin's Series Setup tests also passed against Supabase in a temporary schema. In the browser, a series with a scenario, notes and a run result was still there after an API restart.
- **Time saved:** Not measured
- **PR:** [#14](https://github.com/mcvandish123/MacroMind-Labs/pull/14)

### 2026-12-22 · Benjamin Asjali · Series Setup map and layout polish (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome to check the page
- **Asked:** Replace the drawn map with a real Summoner's Rift map, remove the status banner and series summary bar, and give every dropdown a modern style that fits the site.
- **Produced:** `apps/web/src/app/series-setup/map-projection.ts`, the map image layer in `components/MapEditor.tsx`, Riot's legal notice under the map, Edit settings moved to the page header in `SeriesSetupBoard.tsx`, a shared `<select>` style in `apps/web/src/app/globals.css`, and the minimap download in `apps/web/scripts/fetch-champion-assets.mjs`.
- **Changed:** Benjamin first supplied a 3D map render from the League of Legends wiki, and Claude fitted it with a perspective mapping. The wiki file page gave no source or licence for the image, so Benjamin switched to Riot's official Data Dragon minimap (`map11.png`), and the wiki image was removed. Success messages no longer show; errors still do.
- **Result:** Baron and Dragon land on their pits, and screen positions convert back to the exact map coordinates. ESLint and the TypeScript check passed for the changed files, with no console errors in the browser. Champion icons, paths and a run on the new map were not checked in the browser because no series had a scenario.
- **Time saved:** Not measured
- **PR:** Not opened yet (design/planner)

### 2026-12-23 · Alexzander Rojan Payot · Series Setup scenario game type and fight markers (issue pending)
- **Tool:** Junie in PyCharm for the code and tests. Claude Code in the PyCharm terminal for the plan, review and live check.
- **Asked:** Save a game phase with each map scenario and support coach-placed fight markers without changing simulations.
- **Produced:** `game_type` persistence for scenarios and validated `fight` map elements with an increased scenario element limit.
- **Changed:** Nothing in Junie's code was edited by hand. The Figma only shows "Early Game", so Mid Game, Late Game and the limit of 10 markers are our own choices.
- **Result:** 166 backend tests and ruff pass. The new column was added to the live Supabase and checked there with a temporary series that was then deleted. The saved series did not change.
- **Time saved:** Not measured
- **PR:** [#26](https://github.com/mcvandish123/MacroMind-Labs/pull/26)

### 2026-12-24 · Benjamin Asjali · Series Setup map tools and coach notes (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome to check the page
- **Asked:** Add map tools under the map from Benjamin's toolbar mockup (draw, place champions, movement arrows, wards, execution strats), saved coach notes with a history, and then the extra ideas Claude suggested: champion art, a timeline, opponent overlay, compare, game-plan export and richer notes.
- **Produced:** `components/MapToolbar.tsx`, `StrategyPanel.tsx`, `TimelineBar.tsx`, `CompareView.tsx`, `NotesPanel.tsx`, plus `strategies.ts`, `map-export.ts`, `game-plan-export.ts`, `notes-utils.ts`, `series-links.ts` and `use-series-notes.ts` in `apps/web/src/app/series-setup/`. Backend: drawings and note pins as map elements, champion names on icons, timeline steps on scenarios, series and per-game notes, notes history with named versions, new endpoints in `routers/series.py`, and new tables and columns in `002_app_schema.sql`. All 173 champion tiles were added to `public/assets/champions/tiles/` through `fetch-champion-assets.mjs`.
- **Changed:** No public API offers League strategies, so the six strats are a built-in library with hand-placed positions. The opponent overlay uses the existing team pools endpoint; GRID data has no positions, so it shows lane stats, not paths. Objective timers are editable defaults; only Baron at 20:00 was checked for the 2026 season. The Supabase store still works before the new SQL is run and says the SQL is needed when a feature depends on it.
- **Result:** 197 backend tests and ruff pass; ESLint and the TypeScript check are clean. Every tool was clicked through in the browser against an in-memory API with made-up data (overlay team data was faked in the page), with no console errors. Benjamin ran the updated SQL on Supabase, and a read-only check found the new tables and columns there.
- **Time saved:** Not measured
- **PR:** Not opened yet (design/series-setup)

### 2026-12-27 · Lucas Brandon Santos · Shared Prep Day navigation
- **Tool:** Junie in PyCharm.
- **Asked:** Make every page use the Scout Report navigation: Home, Prep Day and AI Rival Coach at the top, with Series Setup, Series Planner and Scout Report as tabs under Prep Day.
- **Produced:** Shared `apps/web/src/components/PrepDayTabs.tsx`, which highlights the current tab and keeps `?seriesId=` on its links. The old `features/scouting/components/PrepDayTabs.tsx` path re-exports it.
- **Changed:** `apps/web/src/components/NavBar.tsx` now shows Home / Prep Day / AI Rival Coach by default, with an optional `seriesId` for the Prep Day link. The `hrefs` and `links` props still work. `SeriesSetupBoard.tsx`, `PlannerBoard.tsx` and `ScoutReport.tsx` show the Prep Day tabs.
- **Result:** `npm run lint` and `git diff --check` passed. The build compiled, then failed type checking only in the existing empty `planner`, `series/new` and `stage` routes.
- **Time saved:** Not measured
- **PR:** Pending (feat/series-planner-figma-redesign)

### 2026-12-29 · Benjamin Asjali · Series Setup redesign (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome to check the page
- **Asked:** Redesign Series Setup to match the other Prep Day pages: team dropdowns like Scout Report's settings, no Compare, cleaner execution strats, map tools usable as soon as the settings are saved, a coach-notes dropdown instead of the checklist view, and a modal listing every scenario with a map preview. Then make notes history and champion choice modals too.
- **Produced:**
  - `apps/web/src/app/series-setup/theme.ts`: shared Scout Report / Planner colours and styles for the page.
  - `components/ScenariosModal.tsx`: one card per scenario with a read-only map of its last save, phase, last edit, last run, and Open / Duplicate / Delete, plus a "+ New scenario" card.
  - Rewrites of `components/SeriesSettingsForm.tsx` (team dropdowns from `getScoutingTeams()`), `components/StrategyPanel.tsx` (strat list by phase with a detail panel and map preview) and the notes controls in `components/NotesPanel.tsx`.
- **Changed:**
  - Picking a team also saves its GRID team id through `setSeriesGridTeams`. Cloud9 is preselected for Team A on a new series, and the same team can't be picked for both sides. A saved name that isn't in the list shows as "Name (current name)". If the list can't load, the field falls back to a text box.
  - A series always has a scenario open. Creating a series opens "Scenario 1", opening a series opens its most recently edited scenario, and deleting the last one starts a blank one. The header is now `[Scenarios (n)] [name] [phase]`.
  - `CompareView.tsx` was deleted.
  - Coach notes:
    - A "Notes for" dropdown replaces the tabs, with • marking unsaved notes.
    - An Insert menu (Sections, Checklist, Player tags) replaces the chip rows.
    - History opens in a modal; Restore closes it and puts the version in the editor.
    - The checklist view and tag filter were removed, along with their helpers in `notes-utils.ts`. `- [ ]` lines stay as text with a done count.
  - The champion on a map icon is chosen from a portrait grid modal. It reuses the Series Planner's `ChampionPicker`, which was restyled (see the Series Planner log). The list comes from the bundled Data Dragon champion list, so it works without GRID data.
  - Body text uses Lato and headings use Cinzel. No backend or SQL change.
- **Result:** ESLint and the TypeScript check passed. Every change was clicked through in the browser against an in-memory API with made-up data, with no console errors. The team list was faked in the page. Mobile widths and keyboard-only use of the Insert menu were not checked.
- **Time saved:** Not measured
- **PR:** Not opened yet (feat/series-setup)

### 2026-12-30 · Alexzander Rojan Payot · Series Setup team list from Supabase

- **Tool:** Junie in PyCharm for the code. Claude Code in the PyCharm terminal for the plan, review and browser checks.
- **Asked:** Load the team dropdown without the GRID files, which take minutes to load after a backend restart and won't be on a hosted server.
- **Produced:** `components/SeriesSettingsForm.tsx` now uses `GET /teams` (Supabase) instead of `GET /scouting/teams` (GRID files).
- **Changed:** Nothing in Junie's code was edited by hand. The design and `/scouting/teams` are unchanged; the Scout Report still uses that endpoint.
- **Result:** Both lists have the same 44 teams. In the browser without the GRID files: the list loaded with the page, Cloud9 was preselected, the same team was blocked for both sides, the right team ids were saved, an older custom name was kept, and the text box appeared when the list failed.
- **Time saved:** Not measured
- **PR:** Pending (feature/planner-connect-first-picks-igl)
