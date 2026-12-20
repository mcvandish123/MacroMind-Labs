# C9 Fearless

Our project for the **Sky's The Limit 2026: Cloud9 x JetBrains Hackathon**. It is a FastAPI backend and a Next.js frontend, built on the GRID esports match data.

```
<any parent folder>/
├── cloud9-hackathon/                      # This repo
│   ├── apps/
│   │   ├── apis/                          # Backend: FastAPI (Python, managed with uv)
│   │   └── web/                           # Frontend: Next.js (TypeScript, Tailwind)
│   └── README.md
└── stl-hackathon-2026-grid-starter/       # Hackathon match data, cloned NEXT TO this repo (never commit it)
```

---

## 1. Install the tools

| Tool | Version | Check with | Install |
|------|---------|------------|---------|
| Git | any recent | `git --version` | https://git-scm.com |
| uv | 0.12 or newer | `uv --version` | `brew install uv` or https://docs.astral.sh/uv/ |
| Python | 3.14 | `uv python list` | `uv python install 3.14` (uv can install it for you) |
| Node.js | 20.9 or newer | `node -v` | https://nodejs.org (LTS) |

You don't need to install Python packages with `pip`: uv handles that.

---

## 2. Get the code and the data

Run these from the folder that should hold **both** repos:

```bash
git clone https://github.com/<owner>/<repo>.git cloud9-hackathon

# Hackathon match data, cloned NEXT TO the project (not inside it)
git clone https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git

cd cloud9-hackathon
```

The full data repo is about 1.4 GB. To download only one game, replace the second `git clone` with:

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set val val-ability-supplements   # or: lol
cd ..
```

If you keep the data somewhere else, set `STL_DATA_DIR` in `apps/apis/.env` to its path (an absolute path works too).

> ⚠️ **Never commit the match data.** Its license allows use only for this hackathon, and pushing it anywhere (even to a private repo) counts as redistribution. That includes decompressed or extracted copies (`.jsonl`, `.parquet`, `.sqlite`, `.duckdb`, copies of `meta/` or `series.csv`). `.gitignore` excludes these as a safety net. Don't override those rules, and don't copy data files into this repo. Before pushing, this check should print nothing:
>
> ```bash
> git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter'
> ```

---

## 3. Set up the backend (`apps/apis`)

```bash
cd apps/apis
cp .env.example .env      # then fill in values (see below)
uv sync                   # creates .venv and installs everything, including dev tools
```

`.env` settings:

| Variable | Default | Meaning |
|----------|---------|---------|
| `STL_DATA_DIR` | `../../../stl-hackathon-2026-grid-starter` | Path to the match data, relative to `apps/apis` |
| `FRONTEND_ORIGINS` | `["http://localhost:3000","http://127.0.0.1:3000"]` | Browser origins allowed to call the API (CORS) |
| `LLM_API_KEY` | *(empty)* | Your own key. Never commit it, and never put it in `.env.example` |
| `DATABASE_URL` | *(empty)* | Supabase Postgres connection string: Supabase → **Connect** → **Shared pooler** (port 6543). Ask Roj for the database password (sent by DM). Without it, the planner has no champions to pick or ban, and series are kept in memory and lost on restart. Never commit it, and never post it in the group chat |

Run it:

```bash
uv run fastapi dev src/api/main.py
```

- API: http://127.0.0.1:8000
- Interactive docs: http://127.0.0.1:8000/docs
- Health check: http://127.0.0.1:8000/health returns `{"status":"ok"}`

---

## 4. Set up the frontend (`apps/web`)

In a **second terminal**:

```bash
cd apps/web
cp .env.example .env      # sets NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
npm install
npm run dev
```

Open http://localhost:3000. The page should show **API status: connected (ok)**. If it says *not reachable*, check that the backend from step 3 is running.

> Only variables starting with `NEXT_PUBLIC_` reach the browser. Restart `npm run dev` after you change `.env`.

---

## Everyday commands

| Task | Where | Command |
|------|-------|---------|
| Run the backend | `apps/apis` | `uv run fastapi dev src/api/main.py` |
| Run backend tests | `apps/apis` | `uv run pytest` |
| Reload GRID data into Supabase (replaces all `grid` tables, ~5 min) | `apps/apis` | `uv run python scripts/load_grid.py` (needs `DATABASE_URL` and the GRID data next to the repo) |
| Lint and format Python | `apps/apis` | `uv run ruff check .` / `uv run ruff format .` |
| Add a Python package | `apps/apis` | `uv add <package>` (`uv add --dev <package>` for dev tools) |
| Run the frontend | `apps/web` | `npm run dev` |
| Lint the frontend | `apps/web` | `npm run lint` |
| Production build check | `apps/web` | `npm run build` |

---

## Project structure

### Backend: `apps/apis/src/api/`

| Path | Purpose |
|------|---------|
| `main.py` | Creates the FastAPI `app`, sets up CORS, registers routers |
| `core/config.py` | Settings loaded from `.env` (`from api.core.config import settings`) |
| `routers/` | One file per resource (e.g. `series.py`), each with its own `APIRouter` |
| `schemas/` | Pydantic models for request and response bodies |
| `../../tests/` | pytest tests using FastAPI's `TestClient` |

The Python package is named **`api`**, so imports look like `from api.schemas.series import Series`, never `from app...`.

To add an endpoint, create `routers/<name>.py` with an `APIRouter`, add its models in `schemas/<name>.py`, register it in `main.py` with `app.include_router(...)`, and add a test.

### Frontend: `apps/web/src/`

| Path | Purpose |
|------|---------|
| `app/` | Next.js App Router pages and layouts (`page.tsx`, `layout.tsx`) |
| `services/api.ts` | Typed client for the backend. Call the API through this, not with raw `fetch` |
| `../public/` | Static files |

`@/` points to `apps/web/src/`, so you can write `import { api } from "@/services/api"`.

---

## Contributing

1. Pull the latest `main`, then create a branch: `git checkout -b feat/<short-name>`
2. Before you push, make sure `uv run pytest`, `npm run lint` and `npm run build` all pass.
3. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org): `feat: …`, `fix: …`, `docs: …`, `refactor: …`
4. Open a pull request into `main`.

**Never commit** `.env` files, `.venv/`, `node_modules/`, `.next/`, or any hackathon data. All are git-ignored already; check `git status` before you commit.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `ModuleNotFoundError: No module named 'app'` | Imports must use `api.`, not `app.` |
| `Failed to spawn: pytest` / `fastapi` after moving or renaming a folder | The virtual environment holds the old path. Run `rm -rf .venv && uv sync` in `apps/apis` |
| Browser console shows a CORS error | Add the page's exact origin (scheme, host and port) to `FRONTEND_ORIGINS` in `apps/apis/.env`, then restart the backend |
| Page shows *API status: not reachable* | The backend isn't running, or `NEXT_PUBLIC_API_URL` in `apps/web/.env` is wrong |
| Port already in use | Backend: add `--port 8001`. Frontend: `npm run dev -- -p 3001`. Then update `NEXT_PUBLIC_API_URL` / `FRONTEND_ORIGINS` to match |
| Data files not found | Check that `stl-hackathon-2026-grid-starter/` sits next to `cloud9-hackathon/` (same parent folder), or that `STL_DATA_DIR` points to wherever it is |
