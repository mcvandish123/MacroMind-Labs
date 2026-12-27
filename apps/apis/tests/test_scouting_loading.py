import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from api.schemas.scouting import ScoutingSeriesData
from api.services.data_loader import GridDataLoader
from api.services.scouting_stats import ScoutingStatsService


def unavailable_series(series_id: str) -> ScoutingSeriesData:
    return ScoutingSeriesData(
        series_id=series_id,
        status="unavailable",
        metadata_available=False,
        session_count=0,
        valid_session_count=0,
    )


def test_concurrent_load_series_reads_one_series_once(tmp_path: Path, monkeypatch) -> None:
    loader = GridDataLoader(tmp_path)
    loader._index = {"series-1": {"file": "series-1.jsonl.zst"}}
    load_count = 0
    count_lock = threading.Lock()
    start = threading.Barrier(8)

    def load_indexed_series(series_id: str, index_entry: dict[str, str]) -> ScoutingSeriesData:
        nonlocal load_count
        with count_lock:
            load_count += 1
        time.sleep(0.05)
        return unavailable_series(series_id)

    monkeypatch.setattr(loader, "_load_indexed_series", load_indexed_series)

    def load() -> ScoutingSeriesData:
        start.wait()
        return loader.load_series("series-1")

    with ThreadPoolExecutor(max_workers=8) as executor:
        results = list(executor.map(lambda _: load(), range(8)))

    assert load_count == 1
    assert all(result is results[0] for result in results)


class CachedCountingProvider:
    def __init__(self) -> None:
        self.cache: dict[str, ScoutingSeriesData] = {}
        self.load_count = 0
        self.count_lock = threading.Lock()

    def list_series_ids(self) -> list[str]:
        return ["series-1"]

    def load_series(self, series_id: str) -> ScoutingSeriesData:
        if series_id not in self.cache:
            with self.count_lock:
                self.load_count += 1
            time.sleep(0.05)
            self.cache[series_id] = unavailable_series(series_id)
        return self.cache[series_id]

    def invalidate(self, series_id: str | None = None) -> None:
        self.cache.clear()


def test_concurrent_get_teams_reuses_loaded_series() -> None:
    provider = CachedCountingProvider()
    service = ScoutingStatsService(provider)

    with ThreadPoolExecutor(max_workers=3) as executor:
        results = list(executor.map(lambda _: service.get_teams(), range(3)))

    assert provider.load_count == 1
    assert results[0] == results[1] == results[2]


def test_scouting_warmup_skips_disabled_or_missing_data(tmp_path: Path) -> None:
    from api.services.scouting_warmup import start_scouting_warmup
    class WarmableService:
        def warm_up(self) -> None:
            raise AssertionError("warm-up should not start")

    service = WarmableService()

    assert start_scouting_warmup(service, tmp_path, enabled=False) is None
    assert start_scouting_warmup(service, tmp_path, enabled=True) is None


def test_scouting_warmup_runs_in_background_when_index_exists(tmp_path: Path) -> None:
    from api.services.scouting_warmup import start_scouting_warmup
    index_path = tmp_path / "lol" / "series.csv"
    index_path.parent.mkdir()
    index_path.write_text("series_id,file\n", encoding="utf-8")
    warmed = threading.Event()

    class WarmableService:
        def warm_up(self) -> None:
            warmed.set()

    thread = start_scouting_warmup(WarmableService(), tmp_path, enabled=True)

    assert thread is not None
    thread.join(timeout=1)
    assert not thread.is_alive()
    assert warmed.is_set()