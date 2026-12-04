"""Local, owner-bound storage for manually launched comparison attempts."""

import json
import os
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel

from src.profile_analysis import comparison
from src.profile_analysis.inputs import compact_json

Owner = tuple[int, int, str]  # Account ID, profile ID, account creation time.
Status = Literal["running", "done", "failed", "interrupted"]
DEFAULT_PATH = comparison.EXPERIMENTS / "novio-model-compare" / "history.sqlite3"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS comparison_attempt (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id INTEGER NOT NULL,
    profile_id INTEGER NOT NULL,
    account_created_at TEXT NOT NULL,
    process_id TEXT NOT NULL,
    model TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    result TEXT,
    error TEXT,
    snapshot TEXT
)
"""
_OWNER_MATCH = "account_id = ? AND profile_id = ? AND account_created_at = ?"


class Attempt(BaseModel):
    id: str
    model: comparison.Model
    started_at: datetime
    finished_at: datetime | None
    status: Status
    result: comparison.Result | None
    error: str | None


class HistoryOut(BaseModel):
    account_id: int
    attempts: list[Attempt]


@dataclass(frozen=True)
class SavedRun:
    result: comparison.Result
    snapshot: dict


def _parsed_result(data: str | None, snapshot: str | None) -> comparison.Result | None:
    if data is None:
        return None
    result = comparison.Result.model_validate_json(data)
    if result.analysis and snapshot is not None:
        comparison.complete_quotes(result.analysis, json.loads(snapshot))
    return result


class History:
    def __init__(self, path: Path = DEFAULT_PATH) -> None:
        self._path = path
        self._process_id = uuid4().hex

    @contextmanager
    def _connection(self):
        self._path.parent.mkdir(parents=True, exist_ok=True)
        try:
            descriptor = os.open(self._path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            pass
        else:
            os.close(descriptor)
        with closing(sqlite3.connect(self._path)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute(_SCHEMA)
            yield db

    def start(self, owner: Owner, model: comparison.Model) -> str:
        run_id = uuid4().hex
        with self._connection() as db:
            db.execute(
                """INSERT INTO comparison_attempt
                    (id, account_id, profile_id, account_created_at, process_id, model, started_at, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'running')""",
                (run_id, *owner, self._process_id, model, datetime.now(UTC).isoformat()),
            )
        return run_id

    def complete(self, owner: Owner, run_id: str, *, status: Literal["done", "failed", "interrupted"],
                 result: comparison.Result | None = None, error: str | None = None, snapshot: dict | None = None) -> None:
        with self._connection() as db:
            updated = db.execute(
                f"""UPDATE comparison_attempt SET finished_at = ?, status = ?, result = ?, error = ?, snapshot = ?
                    WHERE {_OWNER_MATCH} AND id = ? AND process_id = ? AND status = 'running'""",
                (datetime.now(UTC).isoformat(), status, result.model_dump_json() if result else None, error,
                 compact_json(snapshot) if snapshot is not None else None, *owner, run_id, self._process_id),
            )
            if updated.rowcount != 1:
                raise sqlite3.OperationalError("Comparison attempt could not be completed.")

    def list(self, owner: Owner) -> list[Attempt]:
        with self._connection() as db:
            rows = db.execute(
                f"""SELECT id, model, started_at, finished_at,
                        CASE WHEN status = 'running' AND process_id <> ? THEN 'interrupted' ELSE status END AS status,
                        result, error, snapshot
                    FROM comparison_attempt WHERE {_OWNER_MATCH} ORDER BY sequence""",
                (self._process_id, *owner),
            ).fetchall()
        return [
            Attempt.model_validate(dict(row) | {"result": _parsed_result(row["result"], row["snapshot"])})
            for row in rows
        ]

    def load_run(self, owner: Owner, run_id: str) -> SavedRun | None:
        with self._connection() as db:
            row = db.execute(
                f"""SELECT result, snapshot FROM comparison_attempt
                    WHERE {_OWNER_MATCH} AND id = ? AND status = 'done'""",
                (*owner, run_id),
            ).fetchone()
        if row is None or row["result"] is None or row["snapshot"] is None:
            return None
        return SavedRun(comparison.Result.model_validate_json(row["result"]), json.loads(row["snapshot"]))
