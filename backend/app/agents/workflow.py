from __future__ import annotations

import asyncio
import json
import os
import random
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

from google import genai
from google.genai import types

from ..auth.security import save_query_history
from ..database.connection import validate_database_connection
from ..database.schema_discovery import discover_schema, format_schema_for_prompt
from ..database.sql_validator import execute_read_only_query, validate_read_only_sql

STAGE_DEFS = [
    ("understanding_request", "Understanding request"),
    ("inspecting_schema", "Inspecting database schema"),
    ("identifying_tables", "Identifying relevant tables"),
    ("planning_query", "Planning query"),
    ("generating_sql", "Generating SQL"),
    ("validating_sql", "Validating SQL"),
    ("executing_query", "Executing database query"),
    ("analyzing_records", "Analyzing records"),
    ("generating_insights", "Generating insights"),
    ("completed", "Completed"),
]

_tasks: Dict[str, Dict[str, Any]] = {}
_subscribers: Dict[str, List[asyncio.Queue]] = {}


PRIMARY_TEXT_MODEL = "gemini-4-hydrogen"
FALLBACK_TEXT_MODEL = "gemini-3.1-flash-lite"


def _get_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise RuntimeError("GEMINI_API_KEY is not configured in environment variables.")
    return genai.Client(api_key=api_key)


def _is_transient_gemini_error(exc: Exception) -> bool:
    text = str(exc).upper()
    return any(
        token in text
        for token in (
            "503",
            "429",
            "500",
            "502",
            "504",
            "UNAVAILABLE",
            "HIGH DEMAND",
            "OVERLOADED",
            "RESOURCE_EXHAUSTED",
            "TRY AGAIN LATER",
            "TIMED OUT",
        )
    )


def _format_agent_error(exc: Exception) -> str:
    raw = str(exc).strip()
    idx = raw.find("{")
    parsed_msg = raw
    parsed_code = None
    parsed_status = ""
    if idx != -1:
        try:
            payload = json.loads(raw[idx:])
            inner = payload.get("error", payload) if isinstance(payload, dict) else {}
            if isinstance(inner, dict):
                parsed_code = inner.get("code")
                parsed_status = str(inner.get("status") or "")
                parsed_msg = str(inner.get("message") or raw)
        except Exception:
            pass
    upper = f"{parsed_status} {parsed_msg}".upper()
    if parsed_code == 503 or "UNAVAILABLE" in upper or "HIGH DEMAND" in upper:
        return (
            "Gemini AI is currently experiencing temporary high demand (503 UNAVAILABLE) "
            "even after automatic retry and fallback. Please retry your query in a few seconds."
        )
    if parsed_code == 429 or "RESOURCE_EXHAUSTED" in upper:
        return "Gemini API rate limit or quota was temporarily reached (429). Please wait a moment and try again."
    if parsed_code == 403 or "PERMISSION_DENIED" in upper or "API_KEY_INVALID" in upper:
        return "Gemini API authentication failed. Please check your GEMINI_API_KEY configuration."
    return parsed_msg


def _generate_content_resilient(
    client: genai.Client,
    contents: str,
    config: types.GenerateContentConfig,
    prefer_fast: bool = False,
) -> Tuple[Any, str]:
    attempts = (
        [
            (FALLBACK_TEXT_MODEL, 0.0),
            (FALLBACK_TEXT_MODEL, 0.45),
            (PRIMARY_TEXT_MODEL, 0.5),
        ]
        if prefer_fast
        else [
            (PRIMARY_TEXT_MODEL, 0.0),
            (PRIMARY_TEXT_MODEL, 0.45),
            (FALLBACK_TEXT_MODEL, 0.55),
        ]
    )
    last_exc: Optional[Exception] = None
    for idx, (model_name, delay_sec) in enumerate(attempts):
        if delay_sec > 0:
            time.sleep(delay_sec + random.uniform(0.05, 0.15))
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
            return resp, model_name
        except Exception as exc:
            last_exc = exc
            has_next = idx < len(attempts) - 1
            if not has_next or not _is_transient_gemini_error(exc):
                raise
    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Gemini generation failed.")


def get_task_snapshot(task_id: str) -> Optional[Dict[str, Any]]:
    return _tasks.get(task_id)


def subscribe_task(task_id: str) -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue()
    _subscribers.setdefault(task_id, []).append(q)
    return q


def unsubscribe_task(task_id: str, q: asyncio.Queue) -> None:
    if task_id in _subscribers and q in _subscribers[task_id]:
        _subscribers[task_id].remove(q)


def _emit(task: Dict[str, Any]) -> None:
    snapshot = json.loads(json.dumps(task))
    _tasks[task["taskId"]] = snapshot
    for q in _subscribers.get(task["taskId"], []):
        q.put_nowait(snapshot)


def _start_stage(task: Dict[str, Any], key: str, detail: str = "") -> float:
    for st in task["stages"]:
        if st["key"] == key:
            st["status"] = "running"
            st["startedAt"] = datetime.now(timezone.utc).isoformat()
            if detail:
                st["detail"] = detail
            break
    _emit(task)
    return time.perf_counter()


def _finish_stage(task: Dict[str, Any], key: str, t0: float, detail: str = "", status: str = "completed") -> None:
    for st in task["stages"]:
        if st["key"] == key:
            st["status"] = status
            st["completedAt"] = datetime.now(timezone.utc).isoformat()
            st["durationMs"] = max(1, round((time.perf_counter() - t0) * 1000))
            if detail:
                st["detail"] = detail
            break
    _emit(task)


def run_autonomous_agent(
    user_id: str,
    question: str,
    history: Optional[List[Dict[str, Any]]] = None,
    task_id: Optional[str] = None,
) -> Dict[str, Any]:
    tid = task_id or str(uuid.uuid4())
    overall_start = time.perf_counter()

    task: Dict[str, Any] = {
        "taskId": tid,
        "question": question,
        "intentType": "analytical",
        "status": "running",
        "stages": [
            {"key": k, "label": lbl, "order": idx + 1, "status": "pending"}
            for idx, (k, lbl) in enumerate(STAGE_DEFS)
        ],
        "tablesAccessed": [],
        "planSteps": [],
        "sql": None,
        "validation": None,
        "execution": None,
        "recoveryAttempted": False,
        "answerMarkdown": "",
        "keyMetrics": [],
        "chart": None,
        "followUpSuggestions": [],
        "startedAt": datetime.now(timezone.utc).isoformat(),
    }
    _emit(task)

    history_ctx = "\n".join(
        f"Turn {i + 1}: Q={h.get('question')} | SQL={h.get('sql') or ''}"
        for i, h in enumerate((history or [])[-5:])
    )

    try:
        client = _get_client()

        # Stage 1 & 2: Inspect schema locally + unified Intent, Plan & SQL call
        t1 = _start_stage(task, "understanding_request", "Resolving intent, context, and query plan")
        db_status = validate_database_connection()
        if not db_status["connected"]:
            _finish_stage(task, "understanding_request", t1, db_status.get("error", "Unavailable"), "failed")
            raise RuntimeError(db_status.get("error", "SQLite database unavailable"))

        schema = discover_schema()
        schema_text = format_schema_for_prompt(schema)

        plan_resp, _ = _generate_content_resilient(
            client,
            contents=f"Question: {question}\nHistory:\n{history_ctx or 'None'}\n\nDiscovered Schema:\n{schema_text}",
            config=types.GenerateContentConfig(
                system_instruction=(
                    "Return JSON with resolvedQuestion (str), intentType (str), tablesAccessed (list), "
                    "planSteps (list), sql (single read-only SQLite SELECT), rationale (str). "
                    "Use ONLY exact table and column names from the Discovered Schema."
                ),
                response_mime_type="application/json",
            ),
        )
        plan_data = json.loads((plan_resp.text or "{}").strip())
        resolved_q = plan_data.get("resolvedQuestion") or question
        task["resolvedQuestion"] = resolved_q
        task["intentType"] = plan_data.get("intentType", "analytical")
        _finish_stage(task, "understanding_request", t1, f"Intent: {task['intentType']}")

        t2 = _start_stage(task, "inspecting_schema", "Reading sqlite_master and PRAGMA table_info")
        _finish_stage(task, "inspecting_schema", t2, f"Discovered {len(schema['tables'])} tables")

        t3 = _start_stage(task, "identifying_tables", "Mapping entities to schema tables")
        task["tablesAccessed"] = plan_data.get("tablesAccessed", [])
        _finish_stage(task, "identifying_tables", t3, ", ".join(task["tablesAccessed"]))

        t4 = _start_stage(task, "planning_query", "Creating structured query plan")
        task["planSteps"] = plan_data.get("planSteps", [])
        _finish_stage(task, "planning_query", t4, f"{len(task['planSteps'])} steps")

        t5 = _start_stage(task, "generating_sql", "Generating SQLite SELECT query")
        task["sql"] = (plan_data.get("sql") or "").strip()
        _finish_stage(task, "generating_sql", t5, plan_data.get("rationale", "Generated SQL"))

        # Stage 6: Validating SQL
        t6 = _start_stage(task, "validating_sql", "Enforcing read-only SQL validation")
        validation = validate_read_only_sql(task["sql"], schema)
        task["validation"] = validation
        if not validation["valid"]:
            _finish_stage(task, "validating_sql", t6, " ".join(validation["errors"]), "failed")
            raise ValueError(" ".join(validation["errors"]))
        _finish_stage(task, "validating_sql", t6, f"Validated {validation['statementType']}")

        # Stage 7: Executing query
        t7 = _start_stage(task, "executing_query", "Executing read-only SQLite query")
        execution = execute_read_only_query(task["sql"])
        task["execution"] = execution
        _finish_stage(task, "executing_query", t7, f"Retrieved {execution['rowCount']} rows in {execution['executionTimeMs']}ms")

        # Stage 8 & 9: Analyzing & Insights
        t8 = _start_stage(task, "analyzing_records", "Computing record summaries")
        _finish_stage(task, "analyzing_records", t8, f"Analyzed {execution['rowCount']} records")

        t9 = _start_stage(task, "generating_insights", "Synthesizing grounded insights")
        if execution["rowCount"] == 0:
            task["answerMarkdown"] = f"No matching records were found in the database for **{resolved_q}**."
            task["keyMetrics"] = [{"label": "Matching Records", "value": "0"}]
            task["followUpSuggestions"] = []
        else:
            insight_resp, _ = _generate_content_resilient(
                client,
                contents=f"Question: {resolved_q}\nSQL: {task['sql']}\nRows: {json.dumps(execution['rows'][:15])}",
                config=types.GenerateContentConfig(
                    system_instruction="Return JSON with answerMarkdown, keyMetrics ([{label, value}]), followUpSuggestions (list). Use ONLY facts from Rows.",
                    response_mime_type="application/json",
                ),
                prefer_fast=True,
            )
            insight_data = json.loads((insight_resp.text or "{}").strip())
            task["answerMarkdown"] = insight_data.get("answerMarkdown") or f"Returned {execution['rowCount']} records."
            task["keyMetrics"] = insight_data.get("keyMetrics", [])
            task["followUpSuggestions"] = insight_data.get("followUpSuggestions", [])
        _finish_stage(task, "generating_insights", t9, "Insights ready")

        t10 = _start_stage(task, "completed")
        task["status"] = "completed"
        task["completedAt"] = datetime.now(timezone.utc).isoformat()
        task["totalDurationMs"] = round((time.perf_counter() - overall_start) * 1000)
        _finish_stage(task, "completed", t10, f"Completed in {task['totalDurationMs']}ms")

        save_query_history(
            user_id=user_id,
            task_id=tid,
            question=question,
            sql_text=task["sql"],
            task_status="completed",
            row_count=execution["rowCount"],
            execution_time_ms=execution["executionTimeMs"],
            answer_markdown=task["answerMarkdown"],
            result_obj=task,
        )
        return task
    except Exception as exc:
        clean_message = _format_agent_error(exc)
        now_iso = datetime.now(timezone.utc).isoformat()
        for st in task["stages"]:
            if st["status"] == "running":
                st["status"] = "failed"
                st["completedAt"] = now_iso
                st["detail"] = clean_message
        task["status"] = "error"
        task["error"] = clean_message
        task["answerMarkdown"] = f"**Investigation stopped:** {clean_message}"
        task["completedAt"] = now_iso
        task["totalDurationMs"] = round((time.perf_counter() - overall_start) * 1000)
        _emit(task)
        return task
