from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, HTTPException, Request, status

RUNTIME_DIR = Path(__file__).resolve().parents[2] / ".runtime_data"
AUTH_DB_PATH = RUNTIME_DIR / "python_app_state.db"
SESSION_SECRET = os.getenv("SESSION_SECRET") or secrets.token_hex(32)


def _get_auth_conn() -> sqlite3.Connection:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(AUTH_DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'University Analyst',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS query_history (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            task_id TEXT NOT NULL,
            question TEXT NOT NULL,
            sql TEXT,
            status TEXT NOT NULL,
            row_count INTEGER NOT NULL DEFAULT 0,
            execution_time_ms REAL NOT NULL DEFAULT 0,
            answer_markdown TEXT NOT NULL DEFAULT '',
            result_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id)
        );
        """
    )
    return conn


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"{salt.hex()}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, key_hex = stored_hash.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        stored_key = bytes.fromhex(key_hex)
    except ValueError:
        return False
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return hmac.compare_digest(derived, stored_key)


def create_access_token(user: Dict[str, Any], remember_me: bool = False) -> str:
    ttl = 7 * 24 * 3600 if remember_me else 12 * 3600
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "fullName": user["fullName"],
        "role": user["role"],
        "exp": int(time.time()) + ttl,
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("ascii").rstrip("=")
    sig = hmac.new(SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{encoded}.{sig_b64}"


def verify_access_token(token: str) -> Optional[Dict[str, Any]]:
    parts = token.split(".")
    if len(parts) != 2:
        return None
    encoded, sig = parts
    expected_sig = hmac.new(SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    expected_b64 = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")
    if not hmac.compare_digest(sig, expected_b64):
        return None
    try:
        padded = encoded + "=" * (-len(encoded) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def register_user(full_name: str, email: str, password: str) -> Dict[str, Any]:
    conn = _get_auth_conn()
    try:
        norm_email = email.strip().lower()
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (norm_email,)).fetchone()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email address already exists.",
            )
        user = {
            "id": str(uuid.uuid4()),
            "fullName": full_name.strip(),
            "email": norm_email,
            "role": "University Analyst",
            "createdAt": datetime.now(timezone.utc).isoformat(),
        }
        conn.execute(
            "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (user["id"], user["fullName"], user["email"], hash_password(password), user["role"], user["createdAt"]),
        )
        conn.commit()
        return user
    finally:
        conn.close()


def authenticate_user(email: str, password: str) -> Optional[Dict[str, Any]]:
    conn = _get_auth_conn()
    try:
        row = conn.execute(
            "SELECT id, full_name, email, password_hash, role, created_at FROM users WHERE email = ?",
            (email.strip().lower(),),
        ).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            return None
        return {
            "id": row["id"],
            "fullName": row["full_name"],
            "email": row["email"],
            "role": row["role"],
            "createdAt": row["created_at"],
        }
    finally:
        conn.close()


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    conn = _get_auth_conn()
    try:
        row = conn.execute(
            "SELECT id, full_name, email, role, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not row:
            return None
        return {
            "id": row["id"],
            "fullName": row["full_name"],
            "email": row["email"],
            "role": row["role"],
            "createdAt": row["created_at"],
        }
    finally:
        conn.close()


def save_query_history(
    user_id: str,
    task_id: str,
    question: str,
    sql_text: Optional[str],
    task_status: str,
    row_count: int,
    execution_time_ms: float,
    answer_markdown: str,
    result_obj: Dict[str, Any],
) -> None:
    conn = _get_auth_conn()
    try:
        conn.execute(
            """
            INSERT INTO query_history (
                id, user_id, task_id, question, sql, status, row_count,
                execution_time_ms, answer_markdown, result_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                user_id,
                task_id,
                question,
                sql_text,
                task_status,
                row_count,
                execution_time_ms,
                answer_markdown,
                json.dumps(result_obj),
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        conn.commit()
    finally:
        conn.close()


def list_query_history(user_id: str, limit: int = 50) -> List[Dict[str, Any]]:
    conn = _get_auth_conn()
    try:
        rows = conn.execute(
            """
            SELECT id, user_id, task_id, question, sql, status, row_count,
                   execution_time_ms, answer_markdown, result_json, created_at
            FROM query_history
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (user_id, limit),
        ).fetchall()
        return [
            {
                "id": r["id"],
                "userId": r["user_id"],
                "taskId": r["task_id"],
                "question": r["question"],
                "sql": r["sql"],
                "status": r["status"],
                "rowCount": r["row_count"],
                "executionTimeMs": r["execution_time_ms"],
                "answerMarkdown": r["answer_markdown"],
                "resultJson": r["result_json"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ]
    finally:
        conn.close()


async def get_current_user(request: Request) -> Dict[str, Any]:
    auth_header = request.headers.get("Authorization", "")
    token = None
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
    elif "uiai_session" in request.cookies:
        token = request.cookies.get("uiai_session")

    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    payload = verify_access_token(token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")

    user = get_user_by_id(payload["sub"])
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found.")

    return user
