from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=200)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str
    rememberMe: bool = False


class SqlRequest(BaseModel):
    sql: str = Field(..., min_length=1)
    maxRows: int = Field(default=250, ge=1, le=500)


class ConversationTurn(BaseModel):
    question: str
    sql: Optional[str] = None
    answerSummary: Optional[str] = None


class AgentQueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    history: List[ConversationTurn] = Field(default_factory=list)
    taskId: Optional[str] = None


class AnalyticsQueryRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
