# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from .runtime import DEFAULT_DATA, RESOURCE_ROOT

ROOT = RESOURCE_ROOT
DATA = Path(os.environ.get("EXAM_DATA_DIR", DEFAULT_DATA)).resolve()


def init():
    DATA.mkdir(parents=True, exist_ok=True)
    for folder in ("originals", "pages", "crops"):
        (DATA / folder).mkdir(exist_ok=True)
    with connect() as conn:
        conn.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
        INSERT OR IGNORE INTO meta VALUES ('schema_version','1');
        CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS papers (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS bookmarks (question_id TEXT PRIMARY KEY, created_at REAL NOT NULL);
        """)


@contextmanager
def connect(write=False):
    conn = sqlite3.connect(DATA / "exam.sqlite3", timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        if write:
            conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get(conn, table, identifier, include_deleted=False):
    row = conn.execute(
        f"SELECT payload FROM {table} WHERE id=?", (identifier,)
    ).fetchone()
    obj = json.loads(row["payload"]) if row else None
    if table == "papers" and obj and obj.get("deleted_at") and not include_deleted:
        return None
    return obj


def all_items(conn, table, include_deleted=False):
    items = [
        json.loads(r["payload"])
        for r in conn.execute(f"SELECT payload FROM {table} ORDER BY rowid DESC")
    ]
    if table == "papers" and not include_deleted:
        items = [obj for obj in items if not obj.get("deleted_at")]
    return items


def put(conn, table, obj):
    conn.execute(
        f"INSERT INTO {table}(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
        (obj["id"], json.dumps(obj, ensure_ascii=False)),
    )
