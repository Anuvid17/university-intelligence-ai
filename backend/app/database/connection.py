from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from typing import Optional

DEFAULT_WINDOWS_DB_PATH = Path(r"C:\Users\Anuvid\Downloads\university_intelligence.db")
EXPECTED_TABLES = [
    "students",
    "courses",
    "enrollments",
    "attendance",
    "assessments",
    "fee_payments",
]


def get_database_path() -> Path:
    """Resolve the authoritative SQLite database path from UNIVERSITY_DB_PATH or Windows default."""
    env_path = os.getenv("UNIVERSITY_DB_PATH", "").strip()
    if env_path:
        return Path(env_path)
    return DEFAULT_WINDOWS_DB_PATH


def get_readonly_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    """Open a strictly read-only SQLite connection using URI mode=ro."""
    database_path = db_path or get_database_path()
    if not database_path.exists() or not database_path.is_file():
        raise FileNotFoundError(
            f"SQLite database file not found at '{database_path}'. "
            "Set UNIVERSITY_DB_PATH or place university_intelligence.db at the configured location."
        )

    uri = f"file:{database_path.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=10.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Enforce query_only pragma as defense-in-depth on the read-only connection
    conn.execute("PRAGMA query_only = ON")
    return conn


def validate_database_connection(db_path: Optional[Path] = None) -> dict:
    """Validate that the database exists, is readable, and inspect table presence."""
    database_path = db_path or get_database_path()
    if not database_path.exists():
        return {
            "connected": False,
            "readOnly": True,
            "databasePath": str(database_path),
            "configuredPath": str(database_path),
            "fileExists": False,
            "tablesFound": [],
            "missingTables": list(EXPECTED_TABLES),
            "totalRecords": 0,
            "error": (
                f"Database file not accessible at '{database_path}'. "
                "Configure UNIVERSITY_DB_PATH for your environment."
            ),
        }

    try:
        conn = get_readonly_connection(database_path)
        try:
            cursor = conn.execute(
                "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'"
            )
            discovered = [row["name"] for row in cursor.fetchall()]
            lower_discovered = {name.lower() for name in discovered}
            tables_found = [t for t in EXPECTED_TABLES if t.lower() in lower_discovered]
            missing_tables = [t for t in EXPECTED_TABLES if t.lower() not in lower_discovered]

            total_records = 0
            for table_name in discovered:
                safe_name = table_name.replace('"', '""')
                cnt = conn.execute(f'SELECT COUNT(*) AS cnt FROM "{safe_name}"').fetchone()["cnt"]
                total_records += int(cnt)

            return {
                "connected": True,
                "readOnly": True,
                "databasePath": str(database_path),
                "configuredPath": str(database_path),
                "fileExists": True,
                "tablesFound": tables_found,
                "missingTables": missing_tables,
                "totalRecords": total_records,
            }
        finally:
            conn.close()
    except sqlite3.Error as exc:
        return {
            "connected": False,
            "readOnly": True,
            "databasePath": str(database_path),
            "configuredPath": str(database_path),
            "fileExists": True,
            "tablesFound": [],
            "missingTables": list(EXPECTED_TABLES),
            "totalRecords": 0,
            "error": f"SQLite connection error: {exc}",
        }
