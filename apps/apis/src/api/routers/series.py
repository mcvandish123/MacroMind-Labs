from fastapi import APIRouter, HTTPException

from api.schemas.series import Series, SeriesCreate

router = APIRouter(prefix="/series", tags=["series"])

_store: dict[int, Series] = {}


@router.post("", response_model=Series, status_code=201)
def create_series(body: SeriesCreate) -> Series:
    series = Series(id=len(_store) + 1, **body.model_dump())
    _store[series.id] = series
    return series


@router.get("/{series_id}", response_model=Series)
def get_series(series_id: int) -> Series:
    if series_id not in _store:
        raise HTTPException(status_code=404, detail="Series not found")
    return _store[series_id]