from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from .connection import EXPECTED_TABLES, get_database_path, get_readonly_connection

_schema_cache: Optional[Dict[str, Any]] = None
_cached_path: Optional[str] = None


def invalidate_schema_cache() -> None:
    global _schema_cache, _cached_path
    _schema_cache = None
    _cached_path = None


def _quote_id(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def discover_schema(force_refresh: bool = False, db_path: Optional[Path] = None) -> Dict[str, Any]:
    """Inspect sqlite_master, PRAGMA table_info, foreign keys, row counts, and sample records."""
    global _schema_cache, _cached_path
    target_path = db_path or get_database_path()
    path_key = str(target_path)

    if not force_refresh and _schema_cache is not None and _cached_path == path_key:
        return _schema_cache

    conn = get_readonly_connection(target_path)
    try:
        master_rows = conn.execute(
            """
            SELECT name, type, sql
            FROM sqlite_master
            WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
            ORDER BY name
            """
        ).fetchall()

        tables: List[Dict[str, Any]] = []
        relationships: List[Dict[str, str]] = []
        total_records = 0

        for entry in master_rows:
            table_name = entry["name"]
            table_type = entry["type"]
            quoted = _quote_id(table_name)

            col_rows = conn.execute(f"PRAGMA table_info({quoted})").fetchall()
            columns = [
                {
                    "cid": int(c["cid"]),
                    "name": c["name"],
                    "type": c["type"] or "TEXT",
                    "notnull": bool(c["notnull"]),
                    "defaultValue": c["dflt_value"],
                    "primaryKey": int(c["pk"]) > 0,
                }
                for c in col_rows
            ]
            primary_keys = [c["name"] for c in columns if c["primaryKey"]]

            foreign_keys: List[Dict[str, Any]] = []
            if table_type == "table":
                fk_rows = conn.execute(f"PRAGMA foreign_key_list({quoted})").fetchall()
                for fk in fk_rows:
                    fk_item = {
                        "id": int(fk["id"]),
                        "table": fk["table"],
                        "from": fk["from"],
                        "to": fk["to"],
                        "onUpdate": fk["on_update"],
                        "onDelete": fk["on_delete"],
                    }
                    foreign_keys.append(fk_item)
                    relationships.append(
                        {
                            "fromTable": table_name,
                            "fromColumn": fk["from"],
                            "toTable": fk["table"],
                            "toColumn": fk["to"],
                        }
                    )

            row_count = int(conn.execute(f"SELECT COUNT(*) AS cnt FROM {quoted}").fetchone()["cnt"])
            total_records += row_count

            sample_rows = [
                dict(r) for r in conn.execute(f"SELECT * FROM {quoted} LIMIT 3").fetchall()
            ]

            tables.append(
                {
                    "name": table_name,
                    "type": table_type,
                    "rowCount": row_count,
                    "columns": columns,
                    "primaryKeys": primary_keys,
                    "foreignKeys": foreign_keys,
                    "sampleRows": sample_rows,
                    "ddl": entry["sql"] or "",
                }
            )

        lower_names = {t["name"].lower() for t in tables}
        tables_found = [t for t in EXPECTED_TABLES if t.lower() in lower_names]
        missing_tables = [t for t in EXPECTED_TABLES if t.lower() not in lower_names]

        schema = {
            "connected": True,
            "readOnly": True,
            "databasePath": path_key,
            "tables": tables,
            "relationships": relationships,
            "expectedTables": EXPECTED_TABLES,
            "tablesFound": tables_found,
            "missingTables": missing_tables,
            "totalRecords": total_records,
            "discoveredAt": datetime.now(timezone.utc).isoformat(),
        }

        _schema_cache = schema
        _cached_path = path_key
        return schema
    finally:
        conn.close()


def format_schema_for_prompt(schema: Dict[str, Any]) -> str:
    lines = [
        f"SQLite Database (Read-Only): {len(schema['tables'])} tables, {schema['totalRecords']} total records",
        "",
    ]
    for t in schema["tables"]:
        lines.append(f"TABLE {t['name']} ({t['rowCount']} rows):")
        for c in t["columns"]:
            flags = [c["type"]]
            if c["primaryKey"]:
                flags.append("PK")
            if c["notnull"]:
                flags.append("NOT NULL")
            lines.append(f"  - {c['name']} ({', '.join(flags)})")
        if t["foreignKeys"]:
            fks = "; ".join(f"{fk['from']} -> {fk['table']}.{fk['to']}" for fk in t["foreignKeys"])
            lines.append(f"  Foreign Keys: {fks}")
        if t["sampleRows"]:
            lines.append(f"  Sample Row: {t['sampleRows'][0]}")
        lines.append("")
    return "\n".join(lines)
