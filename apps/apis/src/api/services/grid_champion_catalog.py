import csv
from pathlib import Path

from api.schemas.planner import ChampionCatalogItem, ChampionCatalogResponse


class _MissingMetadataError(Exception):
    pass


class _InvalidMetadataError(Exception):
    pass


class GridChampionCatalogProvider:
    def __init__(self, data_dir: str | Path):
        self.data_dir = Path(data_dir)

    def get_catalog(self) -> ChampionCatalogResponse:
        try:
            characters = self._read_csv(
                self.data_dir / "meta" / "characters.csv",
                {"character_id", "name"},
            )
            lol_series = self._read_csv(
                self.data_dir / "lol" / "series.csv",
                {"series_id"},
            )
            rosters = self._read_csv(
                self.data_dir / "meta" / "rosters.csv",
                {"series_id", "character_id"},
            )
            champion_names = self._get_champion_names(characters)
            champion_ids = self._get_lol_champion_ids(lol_series, rosters)
            missing_champions = champion_ids - champion_names.keys()
            if missing_champions:
                raise _InvalidMetadataError
        except _MissingMetadataError:
            return ChampionCatalogResponse(
                status="unavailable",
                error_code="missing_metadata",
                message="Required GRID champion metadata is unavailable.",
            )
        except _InvalidMetadataError:
            return ChampionCatalogResponse(
                status="unavailable",
                error_code="invalid_metadata",
                message="GRID champion metadata is invalid or inconsistent.",
            )

        champions = [
            ChampionCatalogItem(id=champion_id, name=champion_names[champion_id])
            for champion_id in sorted(champion_ids, key=lambda value: (champion_names[value].casefold(), value))
        ]
        if not champions:
            return ChampionCatalogResponse(
                status="empty",
                message="No League of Legends champions were found in GRID metadata.",
            )
        return ChampionCatalogResponse(status="available", champions=champions)

    @staticmethod
    def _read_csv(path: Path, required_fields: set[str]) -> list[dict[str, str]]:
        try:
            with path.open(encoding="utf-8-sig", newline="") as csv_file:
                reader = csv.DictReader(csv_file)
                if not reader.fieldnames:
                    raise _InvalidMetadataError

                columns: dict[str, str] = {}
                for field in reader.fieldnames:
                    if not field.strip():
                        raise _InvalidMetadataError
                    normalized_field = field.strip().casefold()
                    if normalized_field in columns:
                        raise _InvalidMetadataError
                    columns[normalized_field] = field
                if not required_fields.issubset(columns):
                    raise _InvalidMetadataError

                rows = []
                for row in reader:
                    if row.get(None):
                        raise _InvalidMetadataError
                    rows.append(
                        {
                            field: (row.get(columns[field]) or "").strip()
                            for field in required_fields
                        }
                    )
                return rows
        except FileNotFoundError as error:
            raise _MissingMetadataError from error
        except (OSError, UnicodeDecodeError, csv.Error) as error:
            raise _InvalidMetadataError from error

    @staticmethod
    def _get_champion_names(characters: list[dict[str, str]]) -> dict[str, str]:
        champion_names = {}
        for character in characters:
            character_id = character["character_id"]
            name = character["name"]
            if not character_id or not name or character_id in champion_names:
                raise _InvalidMetadataError
            champion_names[character_id] = name
        return champion_names

    @staticmethod
    def _get_lol_champion_ids(
        lol_series: list[dict[str, str]],
        rosters: list[dict[str, str]],
    ) -> set[str]:
        series_ids = {series["series_id"] for series in lol_series}
        if any(not series_id for series_id in series_ids):
            raise _InvalidMetadataError

        champion_ids = set()
        for roster in rosters:
            series_id = roster["series_id"]
            character_id = roster["character_id"]
            if not series_id:
                raise _InvalidMetadataError
            # GRID leaves the champion blank on a few roster rows; those rows name no champion.
            if series_id in series_ids and character_id:
                champion_ids.add(character_id)
        return champion_ids
