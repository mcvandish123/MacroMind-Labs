# Junie & JetBrains workflow log

How MacroMind Labs used JetBrains tools and Junie to build the project.

## Tools

- PyCharm + Junie: FastAPI backend, Fearless rules, GRID data scripts
- WebStorm + Junie: Next.js frontend and shared components
- Data privacy: training and retention opt-out turned on in every AI tool that touched GRID data (required by the data license)

**Confirmation pending:** The data privacy settings above have not been independently verified.

## Log

The entries below reconstruct Lucas Brandon Santos's work from the available Junie session, Git history, and PR metadata. The local session index listed only the current session; work from any other sessions remains unverified. Issue numbers, time saved, and any unrecorded manual changes are pending confirmation. Other developers can add their own entries below in chronological order.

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

## Highlights

<!-- Fill in during the submission week: the 3–5 best moments from the log -->

## What worked / what didn't

<!-- Short lessons: where Junie was strongest, where we had to step in -->

## By the numbers

<!-- e.g. entries per feature, tests written with Junie, rough hours saved -->