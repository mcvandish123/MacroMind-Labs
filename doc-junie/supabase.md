## LOGS:

### 2026-12-15 · Alexzander Rojan Payot · Supabase setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5)
- **Asked:** Guide the Supabase project setup for storing GRID-derived data, and let every teammate connect from their own `.env`.
- **Produced:** Supabase org `MacroMind-Labs` and project `macromind-labs` (Singapore, Free plan, Data API off, RLS on new tables); a `DATABASE_URL` setting in `apps/apis/.env.example`, `apps/apis/src/api/core/config.py` and the README `.env` table.
- **Changed:** Region switched from East US to Singapore on Benjamin's call; the database password was reset to a new one before sharing it with the team.
- **Result:** Connection through the shared pooler (port 6543) tested from a local `uv run` script; the old password is rejected. No password or key is in the repo.
- **Time saved:** Not measured
- **PR:** [#10](https://github.com/mcvandish123/MacroMind-Labs/pull/10)

### 2026-12-19 · Alexzander Rojan Payot · GRID tables and loader in Supabase (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5)
- **Asked:** Give the team one place for GRID data: Supabase tables plus a script that fills them, with each player's role, which GRID does not record.
- **Produced:** `apps/apis/sql/001_grid_schema.sql` (7 tables in a private `grid` schema, RLS on), `apps/apis/scripts/load_grid.py` and `apps/apis/tests/test_load_grid.py`; added `psycopg`; removed the empty `scripts/build_draft_history.py` placeholder.
- **Changed:** The first idea (GRID lists players in role order) failed a check over every game: only 115 of 282 players always sat in the same slot. Roles are now inferred per game from the support item, jungle camp kills and early-game positions, which also handles lane swaps. Unclear games keep an empty role instead of a guess.
- **Result:** Roles found for 99.1% of 17,417 player-games; 98.7% match each player's main role; every Cloud9 player lands on their known role. Loaded 45 teams, 156 champions, 282 players, 745 series, 1,740 games and 34,702 draft actions in 36 s. The public API role cannot read the schema. No GRID data is in the repo.
- **Time saved:** Not measured
- **PR:** [#12](https://github.com/mcvandish123/MacroMind-Labs/pull/12)
