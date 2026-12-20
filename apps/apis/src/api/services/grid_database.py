from typing import Any

import psycopg
from psycopg.rows import dict_row


class GridDatabaseError(Exception):
    pass


class GridDatabase:
    """Read access to the Supabase `grid` schema, shared by the providers that query it."""

    def __init__(self, database_url: str | None):
        self.database_url = database_url

    def _query(
        self, sql: str, params: dict[str, str] | None = None
    ) -> list[dict[str, Any]]:
        if not self.database_url:
            raise GridDatabaseError("DATABASE_URL is not set.")
        try:
            # prepare_threshold=None: the transaction pooler does not keep prepared statements.
            with psycopg.connect(
                self.database_url,
                prepare_threshold=None,
                connect_timeout=10,
                row_factory=dict_row,
            ) as conn:
                return conn.execute(sql, params).fetchall()
        except psycopg.Error as error:
            raise GridDatabaseError("The GRID database could not be read.") from error
