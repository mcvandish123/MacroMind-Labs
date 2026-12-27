import logging
from pathlib import Path
from threading import Thread
from time import perf_counter
from typing import Protocol

logger = logging.getLogger(__name__)


class Warmable(Protocol):
    def warm_up(self) -> None: ...


def start_scouting_warmup(
    service: Warmable,
    data_dir: str | Path,
    enabled: bool,
) -> Thread | None:
    if not enabled or not (Path(data_dir).resolve() / "lol" / "series.csv").is_file():
        return None

    def run() -> None:
        started = perf_counter()
        try:
            service.warm_up()
        except Exception:
            logger.exception("GRID scouting warm-up failed")
        else:
            logger.info("GRID scouting warm-up completed in %.2f seconds", perf_counter() - started)

    thread = Thread(target=run, name="scouting-grid-warmup", daemon=True)
    thread.start()
    return thread