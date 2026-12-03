from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from ..database.connection import validate_database_connection
from ..database.schema_discovery import discover_schema
from ..database.sql_validator import execute_read_only_query


def _quote(ident: str) -> str:
    return '"' + ident.replace('"', '""') + '"'


def _find_table(schema: Dict[str, Any], candidates: List[str]) -> Optional[Dict[str, Any]]:
    for cand in candidates:
        for t in schema["tables"]:
            if t["name"].lower() == cand.lower():
                return t
    for t in schema["tables"]:
        if any(cand.lower() in t["name"].lower() for cand in candidates):
            return t
    return None


def _find_column(table: Optional[Dict[str, Any]], patterns: List[str]) -> Optional[str]:
    if not table:
        return None
    for pat in patterns:
        regex = re.compile(pat, re.IGNORECASE)
        for col in table["columns"]:
            if regex.search(col["name"]):
                return col["name"]
    return None


def _find_join(from_table: Dict[str, Any], to_table: Dict[str, Any]) -> Optional[Tuple[str, str]]:
    for fk in from_table["foreignKeys"]:
        if fk["table"].lower() == to_table["name"].lower():
            return fk["from"], fk["to"]
    for fk in to_table["foreignKeys"]:
        if fk["table"].lower() == from_table["name"].lower():
            return fk["to"], fk["from"]
    for col in from_table["columns"]:
        for tcol in to_table["columns"]:
            if col["name"].lower() == tcol["name"].lower() and (
                col["name"].lower().endswith("id") or col["primaryKey"] or tcol["primaryKey"]
            ):
                return col["name"], tcol["name"]
    return None


def get_dashboard_overview() -> Dict[str, Any]:
    status = validate_database_connection()
    if not status["connected"]:
        return {"connected": False, "error": status.get("error"), "metrics": [], "totalRecords": 0}

    schema = discover_schema()
    students_t = _find_table(schema, ["students"])
    courses_t = _find_table(schema, ["courses"])
    enrollments_t = _find_table(schema, ["enrollments"])
    attendance_t = _find_table(schema, ["attendance"])
    assessments_t = _find_table(schema, ["assessments"])
    fees_t = _find_table(schema, ["fee_payments", "fees"])

    metrics: List[Dict[str, Any]] = []
    for mid, label, table in [
        ("total_students", "Total Students", students_t),
        ("total_courses", "Total Courses", courses_t),
        ("total_enrollments", "Total Enrollments", enrollments_t),
    ]:
        if table:
            metrics.append(
                {
                    "id": mid,
                    "label": label,
                    "value": table["rowCount"],
                    "subtitle": f"Records in {table['name']}",
                    "available": True,
                    "sql": f"SELECT COUNT(*) AS count FROM {_quote(table['name'])}",
                }
            )
        else:
            metrics.append({"id": mid, "label": label, "value": None, "available": False, "reason": "Table not found."})

    # Average attendance
    att_pct = _find_column(attendance_t, [r"^attendance_?(?:pct|percent|percentage)$", r"percentage|pct"])
    att_status = _find_column(attendance_t, [r"status|present|is_present"])
    if attendance_t and att_pct:
        sql = f"SELECT ROUND(AVG(CAST({_quote(att_pct)} AS REAL)), 2) AS avg_val FROM {_quote(attendance_t['name'])} WHERE {_quote(att_pct)} IS NOT NULL"
        res = execute_read_only_query(sql, max_rows=5)
        val = res["rows"][0]["avg_val"] if res["rows"] else None
        metrics.append(
            {
                "id": "avg_attendance",
                "label": "Average Attendance",
                "value": val,
                "unit": "%",
                "available": val is not None,
                "sql": sql,
            }
        )
    elif attendance_t and att_status:
        sql = f"SELECT ROUND(100.0 * SUM(CASE WHEN LOWER(CAST({_quote(att_status)} AS TEXT)) IN ('present','p','1','true','yes') THEN 1 ELSE 0 END) / NULLIF(COUNT(*),0), 2) AS avg_val FROM {_quote(attendance_t['name'])}"
        res = execute_read_only_query(sql, max_rows=5)
        val = res["rows"][0]["avg_val"] if res["rows"] else None
        metrics.append(
            {
                "id": "avg_attendance",
                "label": "Average Attendance",
                "value": val,
                "unit": "%",
                "available": val is not None,
                "sql": sql,
            }
        )
    else:
        metrics.append(
            {
                "id": "avg_attendance",
                "label": "Average Attendance",
                "value": None,
                "available": False,
                "reason": "Attendance schema column unavailable.",
            }
        )

    # Academic average
    score_col = _find_column(assessments_t, [r"marks_obtained|obtained_marks|score|marks|percentage|gpa|cgpa"])
    max_col = _find_column(assessments_t, [r"max_marks|total_marks|out_of"])
    if assessments_t and score_col:
        expr = (
            f"100.0 * CAST({_quote(score_col)} AS REAL) / NULLIF(CAST({_quote(max_col)} AS REAL), 0)"
            if max_col
            else f"CAST({_quote(score_col)} AS REAL)"
        )
        sql = f"SELECT ROUND(AVG({expr}), 2) AS avg_score FROM {_quote(assessments_t['name'])} WHERE {_quote(score_col)} IS NOT NULL"
        res = execute_read_only_query(sql, max_rows=5)
        val = res["rows"][0]["avg_score"] if res["rows"] else None
        metrics.append(
            {
                "id": "avg_performance",
                "label": "Avg Academic Score",
                "value": val,
                "unit": "%" if max_col else "pts",
                "available": val is not None,
                "sql": sql,
            }
        )
    else:
        metrics.append(
            {
                "id": "avg_performance",
                "label": "Avg Academic Score",
                "value": None,
                "available": False,
                "reason": "Assessment marks column unavailable.",
            }
        )

    # Outstanding fees
    pending_col = _find_column(fees_t, [r"pending|outstanding|balance|due_amount|amount_due"])
    if fees_t and pending_col:
        sql = f"SELECT ROUND(COALESCE(SUM(CAST({_quote(pending_col)} AS REAL)), 0), 2) AS total_due FROM {_quote(fees_t['name'])}"
        res = execute_read_only_query(sql, max_rows=5)
        val = res["rows"][0]["total_due"] if res["rows"] else 0
        metrics.append({"id": "outstanding_fees", "label": "Outstanding Fees", "value": val, "unit": "INR", "available": True, "sql": sql})
    else:
        metrics.append(
            {
                "id": "outstanding_fees",
                "label": "Outstanding Fees",
                "value": None,
                "available": False,
                "reason": "Outstanding fee column unavailable.",
            }
        )

    return {
        "connected": True,
        "totalRecords": schema["totalRecords"],
        "discoveredAt": schema["discoveredAt"],
        "metrics": metrics,
    }


def get_department_analytics() -> List[Dict[str, Any]]:
    status = validate_database_connection()
    if not status["connected"]:
        return []
    schema = discover_schema()
    students_t = _find_table(schema, ["students"])
    charts: List[Dict[str, Any]] = []
    if students_t:
        dept_col = _find_column(students_t, [r"department|dept|program|branch|major|school"])
        if dept_col:
            sql = f"SELECT COALESCE(CAST({_quote(dept_col)} AS TEXT), 'Unspecified') AS department, COUNT(*) AS students FROM {_quote(students_t['name'])} GROUP BY {_quote(dept_col)} ORDER BY students DESC LIMIT 15"
            res = execute_read_only_query(sql, max_rows=25)
            charts.append(
                {
                    "id": "students_by_department",
                    "title": "Student Distribution by Department",
                    "available": len(res["rows"]) > 0,
                    "chartType": "bar",
                    "xKey": "department",
                    "yKeys": ["students"],
                    "data": res["rows"],
                    "sql": sql,
                }
            )
    return charts


def get_attendance_analytics() -> Dict[str, Any]:
    status = validate_database_connection()
    if not status["connected"]:
        return {"id": "attendance_overview", "title": "Attendance Overview", "available": False, "reason": status.get("error"), "chartType": "bar", "xKey": "status", "yKeys": ["count"], "data": []}
    schema = discover_schema()
    att_t = _find_table(schema, ["attendance"])
    status_col = _find_column(att_t, [r"status|present"])
    if att_t and status_col:
        sql = f"SELECT CAST({_quote(status_col)} AS TEXT) AS status, COUNT(*) AS count FROM {_quote(att_t['name'])} GROUP BY {_quote(status_col)} ORDER BY count DESC LIMIT 10"
        res = execute_read_only_query(sql, max_rows=20)
        return {"id": "attendance_overview", "title": "Attendance Status Breakdown", "available": len(res["rows"]) > 0, "chartType": "pie", "xKey": "status", "yKeys": ["count"], "data": res["rows"], "sql": sql}
    return {"id": "attendance_overview", "title": "Attendance Overview", "available": False, "reason": "Attendance column unavailable.", "chartType": "bar", "xKey": "status", "yKeys": ["count"], "data": []}


def get_academic_analytics() -> List[Dict[str, Any]]:
    status = validate_database_connection()
    if not status["connected"]:
        return []
    schema = discover_schema()
    ass_t = _find_table(schema, ["assessments"])
    stud_t = _find_table(schema, ["students"])
    score_col = _find_column(ass_t, [r"marks_obtained|obtained_marks|score|marks|percentage|gpa"])
    dept_col = _find_column(stud_t, [r"department|dept|program|branch"])
    if ass_t and stud_t and score_col and dept_col:
        join = _find_join(ass_t, stud_t)
        if join:
            sql = f"SELECT s.{_quote(dept_col)} AS department, ROUND(AVG(CAST(a.{_quote(score_col)} AS REAL)), 2) AS average_score FROM {_quote(ass_t['name'])} a JOIN {_quote(stud_t['name'])} s ON a.{_quote(join[0])} = s.{_quote(join[1])} GROUP BY s.{_quote(dept_col)} ORDER BY average_score DESC LIMIT 15"
            res = execute_read_only_query(sql, max_rows=25)
            return [{"id": "department_academic_comparison", "title": "Department-Wise Academic Comparison", "available": len(res["rows"]) > 0, "chartType": "bar", "xKey": "department", "yKeys": ["average_score"], "data": res["rows"], "sql": sql}]
    return []


def get_fee_analytics() -> Dict[str, Any]:
    status = validate_database_connection()
    if not status["connected"]:
        return {"id": "fee_payment_status", "title": "Fee Payment Status", "available": False, "reason": status.get("error"), "chartType": "pie", "xKey": "status", "yKeys": ["count"], "data": []}
    schema = discover_schema()
    fees_t = _find_table(schema, ["fee_payments", "fees"])
    status_col = _find_column(fees_t, [r"status|payment_status|fee_status"])
    if fees_t and status_col:
        sql = f"SELECT COALESCE(CAST({_quote(status_col)} AS TEXT), 'Unknown') AS status, COUNT(*) AS count FROM {_quote(fees_t['name'])} GROUP BY {_quote(status_col)} ORDER BY count DESC"
        res = execute_read_only_query(sql, max_rows=20)
        return {"id": "fee_payment_status", "title": "Fee Payment Status Breakdown", "available": len(res["rows"]) > 0, "chartType": "pie", "xKey": "status", "yKeys": ["count"], "data": res["rows"], "sql": sql}
    return {"id": "fee_payment_status", "title": "Fee Payment Status", "available": False, "reason": "Fee status column unavailable.", "chartType": "pie", "xKey": "status", "yKeys": ["count"], "data": []}
