---
sessionId: session-261213-122944-4459
---

# Requirements

### Approved scope
- Build the interactive draft board, champion pool panels, deterministic draft rules, and independent Main Draft / Scenario A–C branches.
- Include actual game completion, score updates, BO3/BO5 progression, and global Fearless locks from completed games only. When Fearless is disabled, do not apply locks.
- Use browser-owned draft state and backend validation. Reloading the page loses draft progress; there is no cross-device persistence or automatic cross-screen synchronization.
- Use GRID as the initial champion source through a replaceable provider. Do not introduce Riot Data Dragon or another external source without approval. Use portrait placeholders when none are available.
- Display availability with labels or icons as well as color, and provide loading, empty, missing-data and error states.

### Boundaries and dependencies
- Do not implement Series Setup, Scout Report, Stage Mode, scouting, saved-plan suggestions, draft evaluations, or other teammates' features. Specify integration contracts and missing dependencies instead.
- Group champions by role or show player-specific pools only where an approved source supplies verified assignments. Otherwise show an explicit insufficient-data state; historical picks alone are not a complete player pool.
- The Figma image content is not visible to this planning session despite being described as attached. Verify the screenshots before implementing visual details; close visual acceptance remains blocked until they can be inspected.
- GRID data and derived datasets must stay local and outside Git; hosting or externally transmitting restricted data requires separate authorization.

# Technical Design

### Existing implementation
- `apps/apis/src/api/routers/series.py` and `schemas/series.py` provide create/get for a process-local series containing team names, format, and a Fearless toggle. `main.py` registers the router; `tests/test_api.py` uses FastAPI `TestClient`.
- `apps/web/src/app/page.tsx` is a starter health page; `services/api.ts` is its typed API client. No existing planner, champion loader, role mapping, shared feature contracts, or planner assets were found.
- The GRID documentation describes `meta/characters.csv` as champion IDs/names and `meta/rosters.csv` as historical player/champion records, without documented role or portrait fields. The local checkout currently lacks `meta/`; `lol/series.csv` exists. Do not scan all compressed matches as a fallback.

### Design and contracts
- Keep the existing series API compatible. Add a stateless planner API backed by pure Python rules: `POST /planner/validate-action` accepts a series configuration, completed-game history, current draft and proposed action, and returns either the updated draft or a structured rejection; `POST /planner/complete-game` accepts the same main-draft context plus a winner and returns the completed game, score, locks, next-game/series-finished status. Validate submitted history and state for internal consistency; browser-provided results are not authoritative proof of real-world play.
- Use stable `team_a` / `team_b` identities, string champion IDs, explicit game-side assignments where known, ordered `pick`/`ban` actions, nullable role/player references, and a main-versus-scenario discriminator. The existing series team names initialize the two team identities; do not infer sides for later games.
- Derive locks from picks in completed games only. Reject picks already banned, already picked by either team, or globally locked; omit Fearless locks when disabled. Completion is main-draft-only, requires a valid winner and complete valid draft, updates score once, and ends the series at the required majority. Never mutate official history, score, or locks from a scenario.
- `GET /champions` returns verified GRID champion IDs/names and nullable portrait/role metadata through a replaceable provider. Read `meta/characters.csv` under `settings.stl_data_dir` if present, filtering by LoL title; report missing or invalid data explicitly. The catalog represents only champions observed in GRID, not necessarily every playable champion. A separate typed pool input accepts only independently verified team/player/role assignments; leave it unavailable until an approved source is identified.
- React owns serializable main state and independent deep-copied scenario snapshots at the selected action boundary. Each action goes through `services/api.ts` to the same backend rules; reject stale validation responses rather than applying them to a changed draft. Completion and scoring controls operate only on the main draft. Expose typed snapshot contracts for later integrations, without implementing other features.
- Build the planner in the existing App Router and Tailwind conventions, following accessible modal, keyboard, search and status patterns. Read the relevant bundled Next.js documentation before coding, as required by `apps/web/AGENTS.md`.

### File structure
- Add `apps/apis/src/api/schemas/planner.py`, `routers/planner.py`, and `services/` modules for draft rules and the GRID champion provider; register the router in `main.py`.
- Add focused synthetic tests under `apps/apis/tests/`; extend existing API tests only where needed.
- Add `apps/web/src/app/series-planner/` for the route and scoped UI components; add typed planner state/helpers under `apps/web/src/` and extend `services/api.ts`.
- `main.py` and `services/api.ts` are shared integration files; explain their minimal changes before implementation and preserve teammates' changes.

### Architecture
```mermaid
graph LR
  Setup[Existing series API] --> Planner[Planner UI]
  Planner --> State[Browser draft and branches]
  Planner --> API[Stateless planner API]
  API --> Rules[Draft rules]
  API --> Provider[Replaceable champion provider]
  Provider --> GRID[Local GRID metadata]
```

### Risks
- `meta/` is missing locally, and neither a verified role/pool source nor usable portraits has been established. Populate only what is verifiable; do not imply missing pools are empty. Obtain permission before changing the external checkout or adding a source.
- Browser-only state is lost on reload and cannot serve Stage Mode or Scout Report by itself. A future shared persistence/integration design requires teammate agreement.
- GRID usage expires with the hackathon license; avoid raw match data in logs, AI prompts, fixtures, and external services.

# Testing

### Validation
- Use synthetic champion and series fixtures only. Test GRID adapter parsing with synthetic CSVs, missing/invalid files, and unknown roles; do not copy GRID records into tests.
- Test duplicate picks, bans, global locks, Fearless disabled, pool recalculation, invalid actions, valid completion, duplicate completion, BO3/BO5 wins and early termination.
- Verify scenario A/B/C start from the selected snapshot, remain independent, use the same legality rules, and cannot change main scores, completed games, or locks.
- Exercise the planner's available/loading/error/insufficient-data states, accessible labels, modal behavior, supported desktop widths, and API error handling. Use existing tooling where possible without adding unnecessary dependencies.
- Run `uv run pytest` and `uv run ruff check .` from `apps/apis`, plus `npm run lint` and `npm run build` from `apps/web`. Report existing unrelated failures separately; claim success only for commands actually run.
- Suggestions and integrations owned by teammates are contract/dependency checks only, not claims of end-to-end coverage. Report each completed work package with objective, files, decisions, test results, limitations, integration needs, and a suggested Conventional Commit message; do not claim log export without actually exporting.

# Delivery Steps

### ✓ Step 1: Expose a replaceable GRID champion catalog
The planner can request verified champion identities or receive a clear data-unavailable response.
- Add a provider interface and a GRID metadata adapter using `settings.stl_data_dir` and LoL-only records.
- Add a typed catalog response with unknown portraits and roles represented explicitly.
- Register the minimal router and add synthetic parser and missing-data tests.
- Leave role/player pool integration dependent on a verified approved source.

### ✓ Step 2: Implement draft validation and game completion
Stateless backend rules validate draft actions and calculate completed-game outcomes.
- Add Pydantic contracts and pure services for picks, bans, global Fearless locks, and disabled Fearless mode.
- Add validation and main-draft completion endpoints without replacing the existing series API.
- Verify BO3/BO5 scores, early completion, invalid histories, duplicate completion, and lock recalculation with synthetic tests.

### ✓ Step 3: Build the interactive main draft board
A coach can view the series and edit the main draft through the validated API.
- Add the App Router page, typed API client methods, browser-local state, and accessible pick/ban and player/role slots.
- Integrate the existing series configuration without building a duplicate setup flow.
- Add completion controls, result display, loading/error states, and appropriate visual treatment after the supplied designs can be inspected.
- Check the board's action validation and completion flows using available data or synthetic tests.

### ✓ Step 4: Add remaining champion pool panels
The planner displays searchable, correctly labeled pools when verified inputs are available.
- Build role-grouped team panels, champion search, availability states, overflow counts, and accessible expanded views.
- Recalculate statuses from current draft and completed-game locks without inventing role or player mappings.
- Show explicit missing-data and portrait-placeholder states and test updates after valid actions and completed games.

### ✓ Step 5: Add isolated what-if scenario tabs
Three independent scenarios can be explored without changing the main series.
- Clone the main draft at the selected action boundary into Scenario A, B and C.
- Route scenario actions through the same validation API while keeping scenario state separate from main history and scores.
- Test branch independence, stale responses, illegal actions, and the inability to commit scenario outcomes.
- Run the relevant backend and frontend checks and report results and remaining integration dependencies.