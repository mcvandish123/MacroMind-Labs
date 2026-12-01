from typing import Literal

from pydantic import BaseModel


class SeriesCreate(BaseModel):
    blue_team: str
    red_team: str
    best_of: Literal[3, 5]
    fearless: bool = True


class Series(SeriesCreate):
    id: int