## LOGS:

### 2026-12-15 · Alexzander Rojan Payot · Supabase setup (issue pending)
- **Tool:** Claude Code (Claude Opus 5.5)
- **Asked:** Guide the Supabase project setup for storing GRID-derived data, and let every teammate connect from their own `.env`.
- **Produced:** Supabase org `MacroMind-Labs` and project `macromind-labs` (Singapore, Free plan, Data API off, RLS on new tables); a `DATABASE_URL` setting in `apps/apis/.env.example`, `apps/apis/src/api/core/config.py` and the README `.env` table.
- **Changed:** Region switched from East US to Singapore on Benjamin's call; the database password was reset to a new one before sharing it with the team.
- **Result:** Connection through the shared pooler (port 6543) tested from a local `uv run` script; the old password is rejected. No password or key is in the repo.
- **Time saved:** Not measured
- **PR:** This PR (feature/supabase-env)
