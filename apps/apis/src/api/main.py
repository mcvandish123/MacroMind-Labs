from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.core.config import settings
from api.routers import ai_coach, champions, planner, scouting, series, teams
from api.services.scouting_warmup import start_scouting_warmup


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    start_scouting_warmup(
        scouting.stats_service,
        settings.stl_data_dir,
        settings.scouting_warmup,
    )
    yield


app = FastAPI(title="MacroMind-Labs", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(series.router)
app.include_router(champions.router)
app.include_router(planner.router)
app.include_router(scouting.router)
app.include_router(teams.router)
app.include_router(ai_coach.router)
