from __future__ import annotations

import re
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from .connection import get_readonly_connection
from .schema_discovery import discover_schema

FORBIDDEN_KEYWORDS = [
    "INSERT",
    "UPDATE",
    "DELETE",
    "DROP",
    "ALTER",
    "CREATE",
    "REPLACE",
    "TRUNCATE",
    "ATTACH",
    "DETACH",
    "PRAGMA",
    "VACUUM",
    "REINDEX",
    "BEGIN",
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT",
    "RELEASE",
    "LOAD_EXTENSION",
    "EXPLAIN",
]


def _strip_comments_and_literals(sql: str) -> Tuple[str, bool, str]:
    trimmed = sql.strip()
    out: List[str] = []
    i = 0
    in_single = False
    in_double = False
    semicolon_count = 0
    content_after_semicolon = False
    length = len(trimmed)

    while i < length:
        ch = trimmed[i]
        nxt = trimmed[i + 1] if i + 1 < length else ""

        if not in_single and not in_double and ch == "-" and nxt == "-":
            while i < length and trimmed[i] != "\n":
                i += 1
            out.append(" ")
            continue

        if not in_single and not in_double and ch == "/" and nxt == "*":
            i += 2
            while i < length - 1 and not (trimmed[i] == "*" and trimmed[i + 1] == "/"):
                i += 1
            i += 2
            out.append(" ")
            continue

        if ch == "'" and not in_double:
            if in_single and nxt == "'":
                i += 2
                continue
            in_single = not in_single
            out.append(" ")
            i += 1
            continue

        if ch == '"' and not in_single:
            in_double = not in_double
            out.append(ch)
            i += 1
            continue

        if not in_single and not in_double:
            if ch == ";":
                semicolon_count += 1
            elif semicolon_count > 0 and not ch.isspace():
                content_after_semicolon = True
            out.append(ch)
        i += 1

    has_multiple = semicolon_count > 1 or content_after_semicolon
    normalized = re.sub(r";+\s*$", "", trimmed).strip()
    return "".join(out), has_multiple, normalized


def _extract_cte_names(sql_no_strings: str) -> Set[str]:
    pattern = re.compile(r"(?:WITH|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(", re.IGNORECASE)
    return {m.group(1).lower() for m in pattern.finditer(sql_no_strings)}


def validate_read_only_sql(raw_sql: str, schema: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    errors: List[str] = []
    warnings: List[str] = []

    if not raw_sql or not isinstance(raw_sql, str) or not raw_sql.strip():
        return {
            "valid": False,
            "normalizedSql": "",
            "errors": ["SQL query cannot be empty."],
            "warnings": [],
            "referencedTables": [],
            "statementType": "UNKNOWN",
        }

    stripped, has_multiple, normalized = _strip_comments_and_literals(raw_sql)

    if has_multiple:
        errors.append("Multiple SQL statements are prohibited. Submit a single SELECT query.")

    upper = stripped.strip().upper()
    statement_type = "UNKNOWN"
    if upper.startswith("SELECT"):
        statement_type = "SELECT"
    elif upper.startswith("WITH"):
        statement_type = "WITH_SELECT"
    else:
        errors.append("Only read-only SELECT or WITH (CTE) queries are permitted.")

    for kw in FORBIDDEN_KEYWORDS:
        if re.search(rf"\b{kw}\b", stripped, re.IGNORECASE):
            errors.append(f"Forbidden SQL operation detected: {kw}. Database access is strictly read-only.")

    cte_names = _extract_cte_names(stripped)
    ref_tables: List[str] = []
    seen_tables: Set[str] = set()
    for m in re.finditer(r'\b(?:FROM|JOIN)\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)', stripped, re.IGNORECASE):
        cand = m.group(1).replace('"', "")
        if cand.startswith("(") or cand.lower() in cte_names:
            continue
        if cand.lower() not in seen_tables:
            seen_tables.add(cand.lower())
            ref_tables.append(cand)

    if schema and schema.get("tables"):
        valid_names = {t["name"].lower() for t in schema["tables"]}
        for table in ref_tables:
            if table.lower() not in valid_names and not table.lower().startswith("sqlite_"):
                errors.append(f'Table "{table}" does not exist in the discovered database schema.')

    if not re.search(r"\bLIMIT\b", stripped, re.IGNORECASE):
        warnings.append("No explicit LIMIT clause specified; execution engine enforces a safe row cap.")

    return {
        "valid": len(errors) == 0,
        "normalizedSql": normalized,
        "errors": errors,
        "warnings": warnings,
        "referencedTables": ref_tables,
        "statementType": statement_type,
    }


def execute_read_only_query(
    raw_sql: str,
    params: Sequence[Any] = (),
    max_rows: int = 500,
    timeout_seconds: float = 5.0,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    schema = discover_schema(db_path=db_path)
    validation = validate_read_only_sql(raw_sql, schema)
    if not validation["valid"]:
        raise ValueError(" ".join(validation["errors"]))

    safe_limit = max(1, min(max_rows + 1, 1001))
    capped_sql = f"SELECT * FROM ({validation['normalizedSql']}) AS _uiai_subquery LIMIT {safe_limit}"

    conn = get_readonly_connection(db_path)
    start_time = time.perf_counter()

    def _progress_handler() -> int:
        if (time.perf_counter() - start_time) > timeout_seconds:
            return 1
        return 0

    conn.set_progress_handler(_progress_handler, 10000)
    try:
        cursor = conn.execute(capped_sql, tuple(params))
        fetched = cursor.fetchmany(safe_limit)
        truncated = len(fetched) > max_rows
        rows_slice = fetched[:max_rows]
        rows = [dict(r) for r in rows_slice]
        columns = [desc[0] for desc in (cursor.description or [])]
        elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

        return {
            "columns": columns,
            "rows": rows,
            "rowCount": len(rows),
            "truncated": truncated,
            "executionTimeMs": elapsed_ms,
            "sql": validation["normalizedSql"],
        }
    finally:
        conn.set_progress_handler(None, 0)
        conn.close()
