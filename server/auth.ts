import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface HistoryRecord {
  id: string;
  userId: string;
  taskId: string;
  question: string;
  sql: string | null;
  status: string;
  rowCount: number;
  executionTimeMs: number;
  answerMarkdown: string;
  resultJson: string;
  createdAt: string;
}

const RUNTIME_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'uiai_runtime')
  : path.resolve(process.cwd(), '.runtime_data');
const APP_STATE_DB_PATH = path.join(RUNTIME_DIR, 'app_state.db');

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

let stateDb: DatabaseSync | null = null;

function getStateDb(): DatabaseSync {
  if (stateDb) return stateDb;
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  const db = new DatabaseSync(APP_STATE_DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Administrator',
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
  `);
  stateDb = db;
  return db;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedKey = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedKey.length) return false;
  return crypto.timingSafeEqual(derived, storedKey);
}

interface TokenPayload {
  sub: string;
  email: string;
  fullName: string;
  role: string;
  exp: number;
}

export function createAuthToken(user: AuthUser, rememberMe = false): string {
  const ttlSeconds = rememberMe ? 7 * 24 * 60 * 60 : 12 * 60 * 60;
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function registerUser(fullName: string, email: string, password: string): AuthUser {
  const db = getStateDb();
  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    const err = new Error('An account with this email address already exists.');
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const user: AuthUser = {
    id: crypto.randomUUID(),
    fullName: fullName.trim(),
    email: normalizedEmail,
    role: 'University Analyst',
    createdAt: new Date().toISOString(),
  };

  db.prepare(
    'INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(user.id, user.fullName, user.email, hashPassword(password), user.role, user.createdAt);

  return user;
}

export function authenticateUser(email: string, password: string): AuthUser | null {
  const db = getStateDb();
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare('SELECT id, full_name, email, password_hash, role, created_at FROM users WHERE email = ?')
    .get(normalizedEmail) as
    | { id: string; full_name: string; email: string; password_hash: string; role: string; created_at: string }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return null;
  }

  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
}

export function getUserById(id: string): AuthUser | null {
  const db = getStateDb();
  const row = db
    .prepare('SELECT id, full_name, email, role, created_at FROM users WHERE id = ?')
    .get(id) as { id: string; full_name: string; email: string; role: string; created_at: string } | undefined;

  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
}

export function saveQueryHistory(entry: Omit<HistoryRecord, 'id' | 'createdAt'>): HistoryRecord {
  const db = getStateDb();
  const record: HistoryRecord = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO query_history (
      id, user_id, task_id, question, sql, status, row_count, execution_time_ms, answer_markdown, result_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    record.id,
    record.userId,
    record.taskId,
    record.question,
    record.sql,
    record.status,
    record.rowCount,
    record.executionTimeMs,
    record.answerMarkdown,
    record.resultJson,
    record.createdAt
  );
  return record;
}

export function listQueryHistory(userId: string, limit = 50): HistoryRecord[] {
  const db = getStateDb();
  const rows = db
    .prepare(
      `SELECT id, user_id, task_id, question, sql, status, row_count, execution_time_ms, answer_markdown, result_json, created_at
       FROM query_history
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as Array<{
    id: string;
    user_id: string;
    task_id: string;
    question: string;
    sql: string | null;
    status: string;
    row_count: number;
    execution_time_ms: number;
    answer_markdown: string;
    result_json: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    taskId: r.task_id,
    question: r.question,
    sql: r.sql,
    status: r.status,
    rowCount: r.row_count,
    executionTimeMs: r.execution_time_ms,
    answerMarkdown: r.answer_markdown,
    resultJson: r.result_json,
    createdAt: r.created_at,
  }));
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function getOrRestoreUserFromPayload(payload: TokenPayload): AuthUser | null {
  const existing = getUserById(payload.sub);
  if (existing) return existing;
  if (!process.env.VERCEL) return null;

  const db = getStateDb();
  const normalizedEmail = payload.email.trim().toLowerCase();
  const createdAt = new Date().toISOString();
  const placeholderHash = `vercel_ephemeral:${crypto.randomBytes(16).toString('hex')}`;

  db.prepare('DELETE FROM users WHERE email = ? AND id != ?').run(normalizedEmail, payload.sub);
  db.prepare(
    `INSERT OR IGNORE INTO users (id, full_name, email, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(payload.sub, payload.fullName, normalizedEmail, placeholderHash, payload.role, createdAt);

  return (
    getUserById(payload.sub) ?? {
      id: payload.sub,
      fullName: payload.fullName,
      email: normalizedEmail,
      role: payload.role,
      createdAt,
    }
  );
}

export function resolveRequestAuth(req: Request): {
  user?: AuthUser;
  error?: string;
  statusCode?: number;
} {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let usedCookie = false;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.uiai_session) {
      token = cookies.uiai_session;
      usedCookie = true;
    }
  }

  if (!token) {
    return { statusCode: 401, error: 'Authentication required. Please sign in.' };
  }

  // CSRF check for cookie-authenticated mutations
  if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
    let originMatches = false;
    if (origin && host) {
      try {
        originMatches = new URL(origin).host === host;
      } catch {
        originMatches = false;
      }
    }
    if (!originMatches && !hasCustomHeader) {
      return { statusCode: 403, error: 'Cross-site request validation failed.' };
    }
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    return { statusCode: 401, error: 'Invalid or expired session token.' };
  }

  const user = getOrRestoreUserFromPayload(payload);
  if (!user) {
    return { statusCode: 401, error: 'Account no longer exists.' };
  }

  return { user };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const result = resolveRequestAuth(req);
  if (!result.user) {
    res.status(result.statusCode || 401).json({ error: result.error || 'Authentication required.' });
    return;
  }

  req.user = result.user;
  next();
}
