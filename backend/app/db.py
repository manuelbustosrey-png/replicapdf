"""Persistencia ligera en SQLite: metadatos de archivos y versiones."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .config import DB_PATH

_LOCK = threading.RLock()
_CONN: sqlite3.Connection | None = None


def _connect() -> sqlite3.Connection:
    global _CONN
    if _CONN is None:
        _CONN = sqlite3.connect(DB_PATH, check_same_thread=False)
        _CONN.row_factory = sqlite3.Row
        _CONN.execute("PRAGMA journal_mode=WAL")
        _CONN.execute("PRAGMA foreign_keys=ON")
        _CONN.executescript(
            """
            CREATE TABLE IF NOT EXISTS files (
                id          TEXT PRIMARY KEY,
                root_id     TEXT NOT NULL,
                version     INTEGER NOT NULL DEFAULT 1,
                current     INTEGER NOT NULL DEFAULT 1,
                name        TEXT NOT NULL,
                ext         TEXT NOT NULL DEFAULT '',
                mime        TEXT NOT NULL DEFAULT 'application/octet-stream',
                kind        TEXT NOT NULL DEFAULT 'other',
                size        INTEGER NOT NULL DEFAULT 0,
                path        TEXT NOT NULL,
                origin      TEXT NOT NULL DEFAULT 'upload',
                note        TEXT NOT NULL DEFAULT '',
                meta        TEXT NOT NULL DEFAULT '{}',
                created_at  REAL NOT NULL,
                updated_at  REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_files_root ON files(root_id);
            CREATE INDEX IF NOT EXISTS idx_files_current ON files(current, updated_at DESC);
            """
        )
        _CONN.commit()
    return _CONN


def init() -> None:
    with _LOCK:
        _connect()


def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    try:
        data["meta"] = json.loads(data.get("meta") or "{}")
    except (TypeError, ValueError):
        data["meta"] = {}
    data["current"] = bool(data["current"])
    return data


def create_file(
    *,
    name: str,
    ext: str,
    mime: str,
    kind: str,
    size: int,
    path: Path | str,
    root_id: str | None = None,
    version: int | None = None,
    origin: str = "upload",
    note: str = "",
    meta: dict[str, Any] | None = None,
    file_id: str | None = None,
) -> dict[str, Any]:
    file_id = file_id or uuid.uuid4().hex
    root = root_id or file_id
    now = time.time()
    with _LOCK:
        conn = _connect()
        if version is None:
            row = conn.execute(
                "SELECT COALESCE(MAX(version), 0) AS v FROM files WHERE root_id = ?", (root,)
            ).fetchone()
            version = int(row["v"]) + 1
        conn.execute("UPDATE files SET current = 0 WHERE root_id = ?", (root,))
        conn.execute(
            """
            INSERT INTO files
              (id, root_id, version, current, name, ext, mime, kind, size, path,
               origin, note, meta, created_at, updated_at)
            VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                file_id,
                root,
                version,
                name,
                ext,
                mime,
                kind,
                size,
                str(path),
                origin,
                note,
                json.dumps(meta or {}, ensure_ascii=False),
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM files WHERE id = ?", (file_id,)).fetchone()
        return _row_to_dict(row)


def get_file(file_id: str, *, include_old: bool = True) -> dict[str, Any] | None:
    with _LOCK:
        conn = _connect()
        if include_old:
            row = conn.execute("SELECT * FROM files WHERE id = ?", (file_id,)).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM files WHERE id = ? AND current = 1", (file_id,)
            ).fetchone()
        return _row_to_dict(row) if row else None


def list_files(limit: int = 500) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        rows = conn.execute(
            "SELECT * FROM files WHERE current = 1 ORDER BY updated_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [_row_to_dict(r) for r in rows]


def list_versions(root_id: str) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        rows = conn.execute(
            "SELECT * FROM files WHERE root_id = ? ORDER BY version DESC", (root_id,)
        ).fetchall()
        return [_row_to_dict(r) for r in rows]


def latest_for_root(root_id: str) -> dict[str, Any] | None:
    with _LOCK:
        conn = _connect()
        row = conn.execute(
            "SELECT * FROM files WHERE root_id = ? ORDER BY version DESC LIMIT 1", (root_id,)
        ).fetchone()
        return _row_to_dict(row) if row else None


def rename_file(file_id: str, name: str) -> dict[str, Any] | None:
    with _LOCK:
        conn = _connect()
        conn.execute(
            "UPDATE files SET name = ?, updated_at = ? WHERE id = ?",
            (name, time.time(), file_id),
        )
        conn.commit()
    return get_file(file_id)


def delete_file(file_id: str) -> bool:
    with _LOCK:
        conn = _connect()
        row = conn.execute("SELECT * FROM files WHERE id = ?", (file_id,)).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM files WHERE id = ?", (file_id,))
        conn.commit()
    return True


def delete_root(root_id: str) -> list[str]:
    """Elimina todas las versiones de un documento y devuelve sus rutas."""
    with _LOCK:
        conn = _connect()
        rows = conn.execute("SELECT path FROM files WHERE root_id = ?", (root_id,)).fetchall()
        conn.execute("DELETE FROM files WHERE root_id = ?", (root_id,))
        conn.commit()
        return [str(r["path"]) for r in rows]


def stats() -> dict[str, Any]:
    with _LOCK:
        conn = _connect()
        row = conn.execute(
            "SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM files WHERE current = 1"
        ).fetchone()
        return {"files": int(row["files"]), "bytes": int(row["bytes"])}
