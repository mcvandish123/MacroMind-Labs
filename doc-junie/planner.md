## LOGS:

### 2026-12-13 · Lucas Brandon Santos · Series Planner scope and integration plan (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Inspect the existing project and plan Brandon's assigned Series Planner work without taking over teammates' features.
- **Produced:** A five-part implementation plan covering the catalog, draft rules, board, pools, and scenarios.
- **Changed:** Lucas selected browser-owned state, global Fearless locks, GRID as the initial source, and game completion in scope.
- **Result:** The plan established missing-data and integration boundaries; verified player pools and portraits remained dependencies.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5) (foundation work).

### 2026-12-13 · Lucas Brandon Santos · Series Planner GRID champion catalog (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Provide a replaceable GRID champion catalog without inventing identities, roles, or portraits.
- **Produced:** `apps/apis/src/api/services/champion_catalog.py`, `apps/apis/src/api/services/grid_champion_catalog.py`, `apps/apis/src/api/routers/champions.py`, and `apps/apis/tests/test_champion_catalog.py`; registered the route in `apps/apis/src/api/main.py`.
- **Changed:** Junie handled missing and invalid metadata explicitly; the local checkout lacked `meta/characters.csv` and `meta/rosters.csv` when checked. Manual code changes are pending confirmation.
- **Result:** Synthetic catalog tests passed, but local champion selection remained blocked by missing metadata.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5).

### 2026-12-13 · Lucas Brandon Santos · Series Planner draft rules and game completion (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Validate picks and bans, apply completed-game global Fearless locks, and support BO3/BO5 scoring and completion.
- **Produced:** `apps/apis/src/api/schemas/planner.py`, `apps/apis/src/api/services/draft_rules.py`, `apps/apis/src/api/routers/planner.py`, and `apps/apis/tests/test_draft_rules.py`; registered the planner router in `apps/apis/src/api/main.py`.
- **Changed:** Junie removed an unused import reported by Ruff and tightened validation and endpoint tests. Manual code changes are pending confirmation.
- **Result:** Backend checks passed with 21 tests and a clean Ruff run; Fearless-off and invalid-action cases were covered with synthetic data.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5).

### 2026-12-13 · Lucas Brandon Santos · Series Planner main draft board (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Build a browser-owned draft board connected to the existing series API and backend validation.
- **Produced:** `apps/web/src/app/series-planner/page.tsx`, `apps/web/src/app/series-planner/PlannerBoard.tsx`, `apps/web/src/app/series-planner/components/ChampionPicker.tsx`, and `apps/web/src/app/series-planner/planner-state.ts`; updated `apps/web/src/services/api.ts` and `apps/web/src/app/page.tsx`.
- **Changed:** Junie added a Suspense boundary for the planner route during build fixes. Manual code changes are pending confirmation.
- **Result:** The board, score, and completion controls were implemented; missing local champion metadata prevented a full interactive draft, and refresh loses progress.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5).

### 2026-12-13 · Lucas Brandon Santos · Series Planner champion pool panels (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Show searchable champion availability and make missing player and role data clear.
- **Produced:** `apps/web/src/app/series-planner/components/ChampionPoolsPanel.tsx` and availability logic in `planner-state.ts`.
- **Changed:** Junie revised modal focus handling and availability counts during frontend checks. Manual code changes are pending confirmation.
- **Result:** The panel labels available, banned, picked, and Fearless-locked champions; verified role/player pools and portraits remained unavailable.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5).

### 2026-12-13 · Lucas Brandon Santos · Series Planner what-if scenarios (issue number pending confirmation)

- **Tool:** PyCharm + Junie.
- **Asked:** Create independent Scenario A–C copies at a selected draft boundary without changing official results.
- **Produced:** Scenario handling in `apps/web/src/app/series-planner/PlannerBoard.tsx` and `apps/web/src/app/series-planner/planner-state.ts`, plus `apps/web/src/app/series-planner/planner-state.test.mjs` and additional backend coverage in `apps/apis/tests/test_draft_rules.py`.
- **Changed:** Junie added stale-response protection and a scenario Fearless-lock test. Manual code changes are pending confirmation.
- **Result:** Three scenario state tests passed; the pre-merge frontend lint and production build also passed. Scenarios cannot complete official games.
- **Time saved:** Pending confirmation.
- **PR:** [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5).

### 2026-12-14 · Lucas Brandon Santos · Series Planner post-merge verification (issue number pending confirmation)

- **Tool:** PyCharm + Junie; Lucas ran Git and project checks in PowerShell.
- **Asked:** Bring the latest `main` into the feature branch without losing work and investigate the resulting build failure.
- **Produced:** Guidance for the merge and diagnosis of five empty teammate-owned Next.js placeholder pages.
- **Changed:** Lucas merged `origin/main` and ran the checks; the placeholder pages were left unchanged to respect ownership.
- **Result:** `uv run pytest` passed 21 tests and `uv run ruff check .` passed. The post-merge `npm run build` failed on the empty pages; the shared lint output did not confirm a final result.
- **Time saved:** Pending confirmation.
- **PR:** Association with a post-merge PR pending confirmation; the verified foundation PR [#5](https://github.com/mcvandish123/MacroMind-Labs/pull/5) references the earlier foundation commit.

### 2026-12-19 · Alexzander Rojan Payot · Player pools in the Series Planner (issue pending)

- **Tool:** Claude Code (Claude Opus 5.5)
- **Asked:** Fill the planner's empty "Remaining pools" panel with real players and champions from Supabase.
- **Produced:** `GET /teams` and `GET /teams/{team_id}/pools` (`routers/teams.py`, `services/player_pools.py`, `schemas/pools.py`, `tests/test_player_pools.py`), and real pools in Brandon's `ChampionPoolsPanel.tsx`.
- **Changed:** Uses the lineup from each team's latest GRID game instead of everyone who ever played for it. Also fixed the champion catalog, which rejected the whole GRID file because a few roster rows have no champion.
- **Result:** All 44 teams return one player per role. In a full Fearless game played in the browser, picked champions stayed locked for both teams in Game 2 and banned ones came back.
- **Time saved:** Not measured
- **PR:** [#13](https://github.com/mcvandish123/MacroMind-Labs/pull/13)

### 2026-12-20 · Alexzander Rojan Payot · Champion picker from Supabase (issue pending)

- **Tool:** Claude Agent in PyCharm (Claude Opus 5.5)
- **Asked:** Make the planner's champion picker work without the GRID files, which will not exist on Vercel.
- **Produced:** `SupabaseChampionCatalogProvider` in `services/champion_catalog.py`, a shared `services/grid_database.py`, and new tests in `tests/test_champion_catalog.py`.
- **Changed:** Removed Brandon's file-based `grid_champion_catalog.py`. The player pools now use the same shared database helper.
- **Result:** With no GRID folder, `GET /champions` returned 156 champions, and bans and picks worked in the browser. With the database unreachable, it reports the catalog as unavailable. 90 backend tests passed.
- **Time saved:** Not measured
- **PR:** [#15](https://github.com/mcvandish123/MacroMind-Labs/pull/15)

### 2026-12-20 · Alexzander Rojan Payot · Fearless pool warnings (issue pending)

- **Tool:** Claude Agent in PyCharm (Claude Opus 5.5)
- **Asked:** Warn the coach when a player may run out of comfort champions before a Fearless series ends.
- **Produced:** `getPoolWarning` in `planner-state.ts`, the warning text in `ChampionPoolsPanel.tsx`, and a test in `planner-state.test.mjs`.
- **Changed:** Set "comfort" at 3 or more GRID games after checking all 220 current lineup players (median 10 comfort champions). Bans are ignored because they only last one game.
- **Result:** In a best of 5 in the browser, Tactical went from "Running low" to "Not enough" when T1 picked Kalista, and a ban changed nothing. No warnings with Fearless off. Later games are covered by the unit test only.
- **Time saved:** Not measured
- **PR:** [#17](https://github.com/mcvandish123/MacroMind-Labs/pull/17)

### 2026-12-20 · Alexzander Rojan Payot · Fix pool warnings when comfort champions are banned (issue pending)

- **Tool:** Junie in PyCharm. Claude Code found the bug in a code review, wrote the Junie prompt and checked the result.
- **Asked:** Show a warning when all of a player's comfort champions are banned in the current game, and count bans in the last game.
- **Produced:** The fix to `getPoolWarning` in `planner-state.ts` and four new checks in `planner-state.test.mjs`.
- **Changed:** Nothing in Junie's code was edited by hand.
- **Result:** 5 planner tests and eslint pass. In Game 5 with all four comfort champions banned, the rule now returns "short" instead of no warning. Not rechecked in the browser.
- **Time saved:** Not measured
- **PR:** [#17](https://github.com/mcvandish123/MacroMind-Labs/pull/17)

### 2026-12-21 · Alexzander Rojan Payot · Player KDA and kill participation (issue pending)

- **Tool:** Junie in PyCharm. Claude Code wrote the Junie prompt and checked the result.
- **Asked:** Add KDA and kill participation to each player in `GET /teams/{team_id}/pools`, for the player stats pop-up in the Figma.
- **Produced:** The two fields in `schemas/pools.py`, the query and totals in `services/player_pools.py`, and three new tests in `tests/test_player_pools.py`.
- **Changed:** Nothing in Junie's code was edited by hand.
- **Result:** 98 backend tests and ruff pass. The stats matched a separate calculation for all 220 players in 44 teams, and games, wins and dates did not change.
- **Time saved:** Not measured
- **PR:** [#18](https://github.com/mcvandish123/MacroMind-Labs/pull/18)

### 2026-12-21 · Alexzander Rojan Payot · Player early-game stats (issue pending)

- **Tool:** Junie in PyCharm for the API and its tests. Claude Code in the PyCharm terminal for the database columns, the GRID loader and the checks.
- **Asked:** Add gold per minute, gold difference at 15, CS lead rate at 15, and first-blood rate to each player in `GET /teams/{team_id}/pools`.
- **Produced:** Four nullable stats in the player pools API, compared with the lane opponent (same game, other team, same role). Five new columns in `001_grid_schema.sql`, filled by `load_grid.py`.
- **Changed:** Nothing in Junie's code was edited by hand.
- **Result:** 100 backend tests and ruff pass. The stats matched a separate calculation for all 220 players in 44 teams. The live GRID tables were reloaded with the same row counts. CS at 15 is the reading nearest 15:00 within 2 minutes, and is empty for 11% of player records.
- **Time saved:** Not measured
- **PR:** [#20](https://github.com/mcvandish123/MacroMind-Labs/pull/20)

### 2026-12-22 · Alexzander Rojan Payot · Series Planner draft saving (issue pending)

- **Tool:** Junie in PyCharm for the code and tests. Claude Code in the PyCharm terminal for the plan, review and live check.
- **Asked:** Save and load the Series Planner's main draft and independent scenarios through the backend.
- **Produced:** Planner snapshot and draft schemas, shared draft-rule validation, persistence in both series stores, and `GET`/`PUT /series/{series_id}/draft`.
- **Changed:** Nothing in Junie's code was edited by hand.
- **Result:** 110 backend tests and ruff pass. The new column was added to the live Supabase, and saving, loading and refusing an illegal draft worked there with a temporary series that was then deleted. The 8 saved series did not change.
- **Time saved:** Not measured
- **PR:** [#22](https://github.com/mcvandish123/MacroMind-Labs/pull/22)

### 2026-12-22 · Lucas Brandon Santos · Shared scouting and persistent Planner drafts

- **Tool:** Junie in PyCharm; PowerShell.
- **Asked:** Connect the Planner and Scout Report using the same GRID team IDs, persist and restore Planner drafts, and show live scouting insights while drafting.
- **Produced:** Series-level `team_a_grid_id`/`team_b_grid_id`, Planner `GET`/`PUT /series/{id}/draft` wiring, automatic name matching, and an insights panel with context/overall/recent confidence, Wilson intervals, availability, and head-to-head.
- **Changed:** Updated both series stores, their API and SQL schema, Planner API types/state and `PlannerBoard.tsx`; lifted team selection into the Planner and added series-aware navigation. Removed browser-local completed-summary writes in favor of the saved main draft.
- **Result:** Backend pytest passed (144 tests) and Ruff passed. Frontend Node tests passed (10 tests) and `npm run lint` passed. The production bundle compiled, but TypeScript checking remains blocked by the existing empty `planner`, `practice`, `series/new`, and `stage` route modules. The live GRID smoke call returned Cloud9 Kia overall `high`, n=137, and 29 Cloud9–FlyQuest games (16–13). The two new GRID-ID columns are present in the SQL file but the live Supabase migration was not applied or verified. The Vercel deployment does not package the local GRID files, so the insights panel may show unavailable there. No browser interaction run was performed.
- **Time saved:** Not measured
- **PR:** Pending.

### 2026-12-22 · Benjamin Asjali · Series Planner layout and design polish (issue pending)

- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome to check the page
- **Asked:** Clean up the planner to match the team's design: blank card frames until a pick, brighter bans, a redesigned series bar, the score between the teams, what-if branching under the draft board, coloured Blue/Red side labels, no GRID team dropdown or divider lines in Remaining pools, and the draft board first on narrow screens.
- **Produced:** Changes to `apps/web/src/app/series-planner/PlannerBoard.tsx`, `components/ChampionPoolsPanel.tsx`, and `apps/web/src/features/champion-assets/ChampionArt.tsx` and `champion-assets.ts`; Benjamin added the frames `player-card-blank.png` and `player-card-gold-blank.png`.
- **Changed:** Removed the series overview and "Verified champion data" boxes; a catalog error still shows a banner with Retry. Removed the GRID team dropdown, so pools follow the series' teams through the saved GRID id or name matching. Benjamin's commit had picked up a formatting-only reformat of 20 backend files, so it was dropped from the branch.
- **Result:** ESLint and the TypeScript check passed for the changed files, the planner-state tests passed 7/7, and the backend 144 tests passed. Each change was checked on a live series in the browser with no console errors.
- **Time saved:** Not measured
- **PR:** Not opened yet (design/planner)

### 2026-12-24 · Alexzander Rojan Payot · Series Planner save IGL with draft

- **Tool:** Junie in PyCharm for the code and tests. Claude Code in the PyCharm terminal for the plan and review.
- **Asked:** Save each team's in-game leader role with the Series Planner draft for the whole series.
- **Produced:** A typed `igl_roles` mapping on `PlannerDraft`, defaulting to an empty mapping for older saved drafts.
- **Changed:** Nothing in Junie's code was edited by hand. The IGL is saved inside the existing draft data, so no store, router or SQL change was needed.
- **Result:** 169 backend tests and ruff pass. Drafts saved before this change still load. The Planner screen does not send or load the IGL yet.
- **Time saved:** Not measured
- **PR:** [#28](https://github.com/mcvandish123/MacroMind-Labs/pull/28)

### 2026-12-27 · Alexzander Rojan Payot · Series Planner champion KDA and opponent first picks

- **Tool:** Junie in PyCharm for the code and tests. Claude Code in the PyCharm terminal for the Figma comparison, plan, query and review.
- **Asked:** Add the two backend numbers the Figma shows and the API did not have: KDA for each champion of a player, and the champion a team opens its drafts with.
- **Produced:** `kda` on each champion in `GET /teams/{team_id}/pools`, and a new `GET /teams/{team_id}/first-picks` for the team's latest 20 valid games, with its sample size and confidence tier.
- **Changed:** Nothing in Junie's code was edited by hand. First picks are a separate endpoint so the AI Coach, which also reads the pools, does not get slower. No SQL file changed.
- **Result:** 254 backend tests and ruff pass. Read-only checks against the real data matched a separate calculation: 499 champion KDAs and the first picks of 9 teams through the API, and the first-pick query for all 44 teams. The Planner screen does not show either number yet.
- **Time saved:** Not measured
- **PR:** [#35](https://github.com/mcvandish123/MacroMind-Labs/pull/35)

### 2026-12-27 · Lucas Brandon Santos · Series Planner Figma redesign and interactive states

- **Tool:** Junie in PyCharm; PowerShell; Chrome DevTools CLI for the browser check.
- **Asked:** Restyle the Series Planner to match Figma frame 3, and build frames 3.1–3.5 as interactions on the same page: the Live Insights panel, the player stats popover, the Fearless locked champions modal, the remaining pool modal and the player profile modal. Keep all existing draft, scenario, saving and GRID behaviour, and don't invent statistics.
- **Produced:**
  - `components/PlannerDialog.tsx`: a shared native `<dialog>` wrapper with a dark backdrop, closing by X, Escape or backdrop, focus returned to the trigger, page scroll lock and a short fade.
  - `components/LiveInsightsPanel.tsx`: an overlay on the right of the draft board, opened and closed by the message button next to Clone draft. It shows draft progress, pool warnings, scouting (the existing `ScoutingInsightsPanel` in a new `compact` mode), the saved scenarios and previous games.
  - `components/PlayerStatsPopover.tsx`: a hover/focus popover for one player, kept inside the viewport, with general stats, early-game stats and top champions from the player pools API.
  - `components/PlayerProfileDialog.tsx`: the player profile opened by clicking a player card.
  - `components/ChampionGridDialog.tsx`: the full Fearless lock list (from the "+N" button under each team) and the full role pool (from "+N more" in Remaining Pools) for the team, player and role that was clicked.
  - Helpers for overflow counts, team Fearless locks and observed win rate in `planner-state.ts`, with tests in `planner-state.test.mjs`.
- **Changed:**
  - Restyled `PlannerBoard.tsx` and `components/ChampionPoolsPanel.tsx` to the Figma layout. One `activeModal` state means only one modal is open at a time, and modal data is read from the live draft, so opening and closing keeps the draft, scenario, search and scroll position.
  - `PlayerCard` in `apps/web/src/features/champion-assets/ChampionArt.tsx` got an optional profile button behind the IGL and Pick buttons, so clicking Pick never opens the profile. Other pages use it unchanged.
  - Removed the Series Status and Data Boundaries panels: they repeated the score, the Fearless row and the warnings already shown next to the data.
  - Moved Undo next to the draft progress in the board header, and the team win buttons next to the series score ("Record G{n} result"). Their rules didn't change, and scenario results still can't be recorded.
  - Replaced the GRID observed champions list in the sidebar with an "All champions" button that opens the existing searchable catalog dialog.
  - Overflow counts ("+N") are calculated from the data. Figma's +15, +7 and similar are only examples.
- **Result:** `npm run lint`, the 9 planner-state tests and `git diff --check` passed. `npm run build` compiled, then failed type checking only in the existing empty `planner`, `series/new` and `stage` routes. At 390px the browser showed no horizontal overflow, but no series was set up locally, so the overlays were not clicked through with real data.
- **Limitations:** The data has no real player names, portraits or win probability, so the profile uses the existing test portrait and Live Insights says the outcome estimate is unavailable. Overall win rate is worked out from the player's observed GRID games. Visual sign-off against the Figma frames is still needed.
- **Time saved:** Not measured
- **PR:** Pending (feat/series-planner-figma-redesign)

### 2026-12-29 · Benjamin Asjali · Series Planner Pick modal restyle (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5) in PyCharm, using headless Chrome to check the page
- **Asked:** Give the Pick modal the same design as the "+N more" champion modal, and reuse it for choosing champions in Series Setup.
- **Produced:** `apps/web/src/app/series-planner/components/ChampionPicker.tsx` now uses `PlannerDialog`. It shows a search box and a grid of 80px champion portraits with gold names, like `ChampionGridDialog`.
- **Changed:** Its props didn't change, so `PlannerBoard.tsx` was not touched. Two optional props were added for Series Setup: `selectedId` highlights the current champion, and `emptyMessage` replaces the empty-catalog text. The "Verified GRID catalog" label and the "ID …" line under each name were removed to match the "+N more" modal. The original component is Lucas Brandon Santos's (#7).
- **Result:** ESLint and the TypeScript check passed. In the browser, against an in-memory API with a made-up champion list, Pick opened the new modal, search worked, and choosing a champion filled the slot and closed it, with no console errors. Picks with real GRID catalog data were not checked.
- **Time saved:** Not measured
- **PR:** Not opened yet (feat/series-setup)

### 2026-12-30 · Alexzander Rojan Payot · Series Planner saved IGL, opponent first pick and champion KDA on screen

- **Tool:** Junie in PyCharm for the code and test. Claude Code in the PyCharm terminal for the plan, review and browser checks.
- **Asked:** Connect the backend data from #28 and #35 to the Planner screen, and stop the page from erasing a saved IGL.
- **Produced:** The Planner now loads and saves `igl_roles`. Live Insights shows the opponent's (Team B) most common first pick with its count and confidence. The player profile shows KDA for each champion.
- **Changed:** Nothing in Junie's code was edited by hand. The first pick loads on its own, so it shows even when scouting data is unavailable. No backend or SQL change.
- **Result:** 62 web and 551 backend tests, lint and the type check pass (except the existing errors from the three empty pages). In the browser with real GRID data and series kept in memory: the IGL survived opening, changing, removing and refreshing; first picks of 3 teams and 60 champion KDAs of 10 players matched the API. Saving to the live database and mobile widths were not checked.
- **Time saved:** Not measured
- **PR:** Pending (feature/planner-connect-first-picks-igl)

### 2026-12-30 · Lucas Brandon Santos · Series Planner skipped bans

- **Tool:** Junie in PyCharm; PowerShell.
- **Asked:** Let the Planner record a ban that a team skipped, so those games can be completed and reach the Scout Report's Game Summaries. Part of the Scout Report skipped-ban fix (see [scouting.md](scouting.md)).
- **Produced:** A "Skip ban" button in the champion picker, shown only for ban slots. A skipped ban shows as a dashed "None" square on the board, and as "No ban" in the what-if branch point list and in Game Summaries.
- **Changed:** A ban's `champion_id` can now be `null` (`apps/apis/src/api/schemas/planner.py`, `apps/web/src/services/api.ts`); a pick still needs a champion. `draft_rules.py` counts a skipped ban as one of the team's 5 ban slots and skips the duplicate and picked checks for it. `PlannerBoard.tsx`, `ChampionPicker.tsx`, `ChampionPoolsPanel.tsx`, `planner-state.ts` and `series-setup/series-links.ts` handle a missing champion, and skipped bans never add Fearless locks. New tests in `tests/test_draft_rules.py`.
- **Result:** 559 backend tests, 62 web tests and `npm run lint` pass. Older saved drafts always have a champion, so they are not affected. Junie did not click through the button in a browser, and no draft with a skipped ban was saved to live Supabase.
- **Time saved:** Not measured
- **PR:** Pending (fix/scouting-skipped-bans)

### 2027-01-02 · Junie · Series Planner individual pick and ban editing

- **Tool:** Junie; PowerShell.
- **Asked:** Let users replace or remove any selected pick or ban without undoing later draft actions, while preserving validation, scenarios, Fearless restrictions, persistence, and locked-game behavior.
- **Produced:** A Replace/Remove contextual menu on occupied pick and ban slots, fixed ban-slot positions, per-branch change history for Undo, and tests for slot editing and validation.
- **Changed:** `apps/apis/src/api/schemas/planner.py` and `apps/apis/src/api/services/draft_rules.py` add optional ban slot positions (`0`–`4`), reject slots on picks, and reject duplicate positions per team. `apps/web/src/app/series-planner/planner-state.ts`, `PlannerBoard.tsx`, `components/SlotEditMenu.tsx`, `components/ChampionPicker.tsx`, `apps/web/src/features/champion-assets/ChampionArt.tsx`, and `apps/web/src/services/api.ts` implement fixed-slot editing, replacement through existing validation, independent scenario histories, and focus/slot highlighting. Added coverage in `apps/apis/tests/test_draft_rules.py` and `apps/web/src/app/series-planner/planner-state.test.mjs`.
- **Result:** All 568 API tests, all 16 planner-state tests, frontend ESLint, and Ruff on the changed API files pass. The production web build compiled but its TypeScript step still fails on the existing empty `planner`, `series/new`, and `stage` route modules. A repository-wide Ruff run also found existing violations outside the changed API files; those files were left untouched.
- **Database / PR note:** No SQL or Supabase change was made. The optional ban `slot` is stored in the existing planner draft JSONB; note this in the PR description. No direct database access or migration was performed.
- **Time saved:** Not measured
- **PR:** Pending.

### 2027-01-02 · Junie · Series Planner champion lane filter

- **Tool:** Junie; PowerShell.
- **Asked:** Add a lane filter to the champion picker opened when replacing a selected champion.
- **Produced:** An `All` / Top / Jungle / Mid / Bot / Support filter row in the Planner champion picker, using the existing lane icons and styling. The filter can be combined with the existing champion search.
- **Changed:** `apps/apis/src/api/schemas/planner.py` normalizes optional `roles` data, aliases, and legacy `role` values; `apps/apis/src/api/services/champion_catalog.py` reads the optional JSON `roles` field without requiring it to exist yet. `apps/web/src/services/api.ts`, `apps/web/src/app/series-planner/planner-state.ts`, `components/ChampionPicker.tsx`, `PlannerBoard.tsx`, and `planner-state.test.mjs` add role types, filtering, UI, and coverage. When no lane data is available, lane buttons are disabled and the full champion list remains usable.
- **Result:** 8 catalog API tests, 17 planner-state tests, Ruff on changed API files, and `npm run lint` pass. The production bundle compiles, but TypeScript checking still fails on the existing empty `planner`, `series/new`, and `stage` route modules. No browser interaction or live database check was performed.
- **Database / PR note:** No SQL migration or Supabase change was made. The API safely returns no lane data until the catalog exposes a `roles` field; the database teammate can add it as `text[]` or delimiter-separated text for the filter to become active. Mention this dependency in the PR description.
- **Time saved:** Not measured
- **PR:** Pending.

### 2027-01-02 · Junie · Series Planner availability lane filter

- **Tool:** Junie; PowerShell.
- **Asked:** Add the lane filter to the Champion availability dialog opened from Remaining Pools.
- **Produced:** The availability dialog now has All / Top / Jungle / Mid / Bot / Support lane filters combined with its existing name/ID search. Availability rows show lane metadata when available, and fall back to the existing provider-role label otherwise.
- **Changed:** Added the reusable `components/ChampionRoleFilter.tsx` and shared `matchesChampionFilter` in `planner-state.ts`; `ChampionPicker.tsx` now reuses the filter component, and `ChampionPoolsPanel.tsx` uses it only in the expanded dialog. The dialog filter resets on each opening, does not alter sidebar filtering or global availability counts, and is disabled when no lane data is present. Added predicate coverage in `planner-state.test.mjs`.
- **Result:** All 17 planner-state tests and `npm run lint` pass. The production bundle compiles, but TypeScript checking remains blocked by the existing empty `planner`, `series/new`, and `stage` route modules; no changed-file TypeScript errors remain.
- **Database / PR note:** No backend, SQL, or Supabase change was made; this reuses the optional catalog roles data documented in the previous lane-filter entry.
- **Time saved:** Not measured
- **PR:** Pending.

### 2027-01-02 · Junie · Series Planner update notifications

- **Tool:** Junie; PowerShell.
- **Asked:** Move Planner update notifications to the top so users can see them more easily.
- **Produced:** Draft Board success and error feedback now appears in a fixed toast near the top of the viewport, with a dismiss button. Success notifications close after about six seconds; the timer pauses while the toast is hovered or focused, while errors remain until dismissed or replaced.
- **Changed:** Added `components/DraftFeedbackToast.tsx` and moved the existing `PlannerBoard.tsx` feedback display from beneath the draft to the loaded-series view's top notification layer. Existing feedback messages and their triggers are unchanged; series errors, catalog errors, and static status banners remain in their current positions.
- **Result:** All 17 planner-state tests, `npm run lint`, and `git diff --check` pass. `npm run build` compiles the production bundle but fails during TypeScript checking on the existing empty `planner`, `series/new`, and `stage` route modules; the changed files produced no reported type errors.
- **Time saved:** Not measured
- **PR:** Pending.

### 2027-01-02 · Junie · Series Planner player stats lane trigger

- **Tool:** Junie; PowerShell.
- **Asked:** Open the player stats popover from the lane icon instead of the full player card, so moving between player cards is less obstructed.
- **Produced:** The Draft Board lane icon is now the stats popover trigger. The player-card surface remains available for opening the full profile, and champion art keeps its Replace / Remove behavior.
- **Changed:** `apps/web/src/features/champion-assets/ChampionArt.tsx` makes the lane box an accessible hover, focus, and tap target when player stats are available, with an expanded-state indicator and gold hover/focus treatment. `apps/web/src/app/series-planner/PlannerBoard.tsx` passes the active stats role into each team panel and provides immediate dismissal; `components/PlayerStatsPopover.tsx` now closes on Escape or an outside pointer press while preserving the existing hover bridge into the popover. Static profile cards remain unchanged.
- **Result:** All 17 planner-state tests and `npm run lint` pass. The production bundle compiles, but TypeScript checking still fails on the existing empty `planner`, `series/new`, and `stage` route modules; no errors were reported in the changed files. No browser click-through was performed.
- **Time saved:** Not measured
- **PR:** Pending.
