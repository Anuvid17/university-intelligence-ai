from __future__ import annotations

import asyncio
import json
import re
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse

from ..agents.workflow import (
    get_task_snapshot,
    run_autonomous_agent,
    subscribe_task,
    unsubscribe_task,
)
from ..auth.security import (
    authenticate_user,
    create_access_token,
    get_current_user,
    list_query_history,
    register_user,
)
from ..database.connection import validate_database_connection
from ..database.schema_discovery import discover_schema, invalidate_schema_cache
from ..database.sql_validator import execute_read_only_query, validate_read_only_sql
from ..schemas.models import (
    AgentQueryRequest,
    AnalyticsQueryRequest,
    LoginRequest,
    RegisterRequest,
    SqlRequest,
)
from ..services.analytics import (
    get_academic_analytics,
    get_attendance_analytics,
    get_dashboard_overview,
    get_department_analytics,
    get_fee_analytics,
)

router = APIRouter(prefix="/api")


@router.get("/health")
def health():
    return {"status": "ok", "service": "UNIVERSITY INTELLIGENCE AI"}


# Authentication
@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def api_register(body: RegisterRequest):
    if not re.match(r"^[a-zA-Z0-9._%+-]+@alliance\.edu\.in$", body.email.strip(), re.IGNORECASE):
        raise HTTPException(
            status_code=400,
            detail="Registration is restricted to official @alliance.edu.in email addresses.",
        )
    if not (
        re.search(r"[A-Z]", body.password)
        and re.search(r"[a-z]", body.password)
        and re.search(r"[0-9]", body.password)
    ):
        raise HTTPException(
            status_code=400,
            detail="Password must include uppercase, lowercase, and numeric characters.",
        )
    user = register_user(body.fullName, body.email, body.password)
    token = create_access_token(user, remember_me=False)
    return {"message": "Account created successfully.", "user": user, "token": token}


@router.post("/auth/login")
def api_login(body: LoginRequest, response: Response):
    user = authenticate_user(body.email, body.password)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    token = create_access_token(user, remember_me=body.rememberMe)
    if body.rememberMe:
        response.set_cookie(
            key="uiai_session",
            value=token,
            httponly=True,
            secure=True,
            samesite="none",
            max_age=7 * 24 * 3600,
            path="/",
        )
    return {"user": user, "token": token}


@router.post("/auth/logout")
def api_logout(response: Response):
    response.delete_cookie("uiai_session", path="/")
    return {"ok": True}


@router.get("/auth/me")
def api_me(user=Depends(get_current_user)):
    return {"user": user}


# Database
@router.get("/database/status")
def api_database_status(user=Depends(get_current_user)):
    return validate_database_connection()


@router.get("/database/schema")
def api_database_schema(refresh: bool = False, user=Depends(get_current_user)):
    try:
        return discover_schema(force_refresh=refresh)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@router.post("/database/refresh-schema")
def api_refresh_schema(user=Depends(get_current_user)):
    invalidate_schema_cache()
    return validate_database_connection()


@router.post("/database/validate-query")
def api_validate_query(body: SqlRequest, user=Depends(get_current_user)):
    try:
        schema = discover_schema()
    except Exception:
        schema = None
    return validate_read_only_sql(body.sql, schema)


@router.post("/database/execute-query")
def api_execute_query(body: SqlRequest, user=Depends(get_current_user)):
    try:
        return execute_read_only_query(body.sql, max_rows=body.maxRows)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# Dashboard & Analytics
@router.get("/dashboard/overview")
def api_dashboard_overview(user=Depends(get_current_user)):
    return get_dashboard_overview()


@router.get("/dashboard/departments")
def api_dashboard_departments(user=Depends(get_current_user)):
    return {"charts": get_department_analytics()}


@router.get("/dashboard/attendance")
def api_dashboard_attendance(user=Depends(get_current_user)):
    return get_attendance_analytics()


@router.get("/dashboard/academics")
def api_dashboard_academics(user=Depends(get_current_user)):
    return {"charts": get_academic_analytics()}


@router.get("/dashboard/fees")
def api_dashboard_fees(user=Depends(get_current_user)):
    return get_fee_analytics()


@router.get("/analytics/overview")
def api_analytics_overview(user=Depends(get_current_user)):
    ov = get_dashboard_overview()
    return {
        "connected": ov["connected"],
        "error": ov.get("error"),
        "metrics": ov["metrics"],
        "charts": [
            *get_department_analytics(),
            get_attendance_analytics(),
            *get_academic_analytics(),
            get_fee_analytics(),
        ],
    }


@router.post("/analytics/query")
async def api_analytics_query(body: AnalyticsQueryRequest, user=Depends(get_current_user)):
    return await asyncio.to_thread(run_autonomous_agent, user["id"], body.question)


# Autonomous Agent
@router.post("/agent/query")
async def api_agent_query(body: AgentQueryRequest, user=Depends(get_current_user)):
    history = [h.model_dump() for h in body.history]
    return await asyncio.to_thread(run_autonomous_agent, user["id"], body.question, history, body.taskId)


@router.post("/agent/follow-up")
async def api_agent_follow_up(body: AgentQueryRequest, user=Depends(get_current_user)):
    history = [h.model_dump() for h in body.history]
    return await asyncio.to_thread(run_autonomous_agent, user["id"], body.question, history, body.taskId)


@router.get("/agent/history")
def api_agent_history(user=Depends(get_current_user)):
    return {"history": list_query_history(user["id"], limit=60)}


@router.get("/agent/activity/{task_id}")
async def api_agent_activity(task_id: str, request: Request, stream: bool = False, user=Depends(get_current_user)):
    accept = request.headers.get("accept", "")
    if stream or "text/event-stream" in accept:
        async def event_gen():
            q = subscribe_task(task_id)
            try:
                snap = get_task_snapshot(task_id)
                if snap:
                    yield f"data: {json.dumps(snap)}\n\n"
                while True:
                    if await request.is_disconnected():
                        break
                    snap = await q.get()
                    yield f"data: {json.dumps(snap)}\n\n"
                    if snap.get("status") in ("completed", "error"):
                        break
            finally:
                unsubscribe_task(task_id, q)

        return StreamingResponse(event_gen(), media_type="text/event-stream")

    snap = get_task_snapshot(task_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Agent task not found.")
    return snap
