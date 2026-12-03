import 'dotenv/config';
import express, { type Express, type Response } from 'express';
import crypto from 'node:crypto';
import {
  authenticateUser,
  createAuthToken,
  listQueryHistory,
  registerUser,
  requireAuth,
  resolveRequestAuth,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  clearRuntimeUploadedDatabase,
  discoverSchema,
  executeReadOnlyQuery,
  getDatabaseStatus,
  invalidateSchemaCache,
  setRuntimeUploadedDatabase,
  validateReadOnlySql,
} from './db.ts';
import {
  getAcademicAnalytics,
  getAttendanceAnalytics,
  getDashboardOverview,
  getDepartmentAnalytics,
  getFeeAnalytics,
} from './analytics.ts';
import {
  getAgentTask,
  listRecentTasks,
  runAutonomousAgent,
  subscribeToAgentTask,
} from './agent.ts';

const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  partitioned: true,
  path: '/',
};

function setSessionCookie(res: Response, token: string, rememberMe = false): void {
  res.cookie('uiai_session', token, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: rememberMe ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000,
  });
}

function isStrongPassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

export function createExpressApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/database/upload', express.raw({ type: 'application/octet-stream', limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'UNIVERSITY INTELLIGENCE AI' });
  });

  app.post('/api/auth/register', (req, res) => {
    try {
      const { fullName, email, password } = req.body ?? {};
      if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        return;
      }
      if (
        !email ||
        typeof email !== 'string' ||
        !/^[a-zA-Z0-9._%+-]+@alliance\.edu\.in$/i.test(email.trim())
      ) {
        res.status(400).json({
          error: 'Registration is restricted to official @alliance.edu.in email addresses.',
        });
        return;
      }
      if (!password || typeof password !== 'string') {
        res.status(400).json({ error: 'Password is required.' });
        return;
      }
      const pwErr = isStrongPassword(password);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }

      const user = registerUser(fullName, email, password);
      const token = createAuthToken(user, false);
      setSessionCookie(res, token, false);
      res.status(201).json({
        message: 'Account created successfully.',
        user,
        token,
      });
    } catch (err) {
      const e = err as Error & { statusCode?: number };
      res.status(e.statusCode || 400).json({ error: e.message || 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password, rememberMe } = req.body ?? {};
    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = authenticateUser(email, password);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createAuthToken(user, Boolean(rememberMe));
    setSessionCookie(res, token, Boolean(rememberMe));

    res.json({ user, token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie('uiai_session', SESSION_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const result = resolveRequestAuth(req);
    if (!result.user) {
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({ authenticated: true, user: result.user });
  });

  app.get('/api/database/status', requireAuth, (_req, res) => {
    res.json(getDatabaseStatus());
  });

  app.get('/api/database/schema', requireAuth, (req, res) => {
    try {
      const refresh = req.query.refresh === 'true';
      const schema = discoverSchema(refresh);
      res.json(schema);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to discover schema.';
      res.status(503).json({
        connected: false,
        readOnly: true,
        error: msg,
        tables: [],
        relationships: [],
        tablesFound: [],
        missingTables: ['students', 'courses', 'enrollments', 'attendance', 'assessments', 'fee_payments'],
      });
    }
  });

  app.post('/api/database/upload', requireAuth, (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Empty SQLite file payload.' });
        return;
      }
      const result = setRuntimeUploadedDatabase(req.body);
      res.json({ message: 'Read-only SQLite database connected for preview.', ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid SQLite file.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/database/disconnect-preview', requireAuth, (_req, res) => {
    clearRuntimeUploadedDatabase();
    res.json(getDatabaseStatus());
  });

  app.post('/api/database/refresh-schema', requireAuth, (_req, res) => {
    invalidateSchemaCache();
    res.json(getDatabaseStatus());
  });

  app.post('/api/database/validate-query', requireAuth, (req, res) => {
    const { sql } = req.body ?? {};
    if (typeof sql !== 'string') {
      res.status(400).json({ error: 'SQL string is required.' });
      return;
    }
    let schema;
    try {
      schema = discoverSchema();
    } catch {
      schema = undefined;
    }
    const validation = validateReadOnlySql(sql, schema);
    res.json(validation);
  });

  app.post('/api/database/execute-query', requireAuth, (req, res) => {
    const { sql, maxRows } = req.body ?? {};
    if (typeof sql !== 'string' || !sql.trim()) {
      res.status(400).json({ error: 'SQL query string is required.' });
      return;
    }

    try {
      const result = executeReadOnlyQuery(sql, [], typeof maxRows === 'number' ? maxRows : 250);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Query execution failed.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/dashboard/overview', requireAuth, (_req, res) => {
    res.json(getDashboardOverview());
  });

  app.get('/api/dashboard/departments', requireAuth, (_req, res) => {
    res.json({ charts: getDepartmentAnalytics() });
  });

  app.get('/api/dashboard/attendance', requireAuth, (_req, res) => {
    res.json(getAttendanceAnalytics());
  });

  app.get('/api/dashboard/academics', requireAuth, (_req, res) => {
    res.json({ charts: getAcademicAnalytics() });
  });

  app.get('/api/dashboard/fees', requireAuth, (_req, res) => {
    res.json(getFeeAnalytics());
  });

  app.get('/api/analytics/overview', requireAuth, (_req, res) => {
    const overview = getDashboardOverview();
    const departments = getDepartmentAnalytics();
    const attendance = getAttendanceAnalytics();
    const academics = getAcademicAnalytics();
    const fees = getFeeAnalytics();
    res.json({
      connected: overview.connected,
      error: overview.error,
      metrics: overview.metrics,
      charts: [...departments, attendance, ...academics, fees],
    });
  });

  app.post('/api/analytics/query', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { question } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Analytics question is required.' });
      return;
    }
    const result = await runAutonomousAgent({
      userId: req.user!.id,
      question: question.trim(),
    });
    res.json(result);
  });

  app.post('/api/agent/query', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { question, history, taskId: clientTaskId } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Question cannot be empty.' });
      return;
    }
    const taskId = typeof clientTaskId === 'string' && clientTaskId.trim() ? clientTaskId.trim() : crypto.randomUUID();
    const result = await runAutonomousAgent({
      userId: req.user!.id,
      question: question.trim(),
      history: Array.isArray(history) ? history : [],
      taskId,
    });
    res.json(result);
  });

  app.post('/api/agent/follow-up', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { question, history, taskId: clientTaskId } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Follow-up question cannot be empty.' });
      return;
    }
    const taskId = typeof clientTaskId === 'string' && clientTaskId.trim() ? clientTaskId.trim() : crypto.randomUUID();
    const result = await runAutonomousAgent({
      userId: req.user!.id,
      question: question.trim(),
      history: Array.isArray(history) ? history : [],
      taskId,
    });
    res.json(result);
  });

  app.get('/api/agent/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const records = listQueryHistory(req.user!.id, 60);
    res.json({ history: records });
  });

  app.get('/api/agent/tasks', requireAuth, (_req, res) => {
    res.json({ tasks: listRecentTasks(20) });
  });

  app.get('/api/agent/activity/:taskId', requireAuth, (req, res) => {
    const { taskId } = req.params;
    if (req.headers.accept === 'text/event-stream' || req.query.stream === 'true') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      const current = getAgentTask(taskId);
      if (current) {
        res.write(`data: ${JSON.stringify(current)}\n\n`);
      }

      const unsubscribe = subscribeToAgentTask(taskId, (snapshot) => {
        res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
        if (snapshot.status === 'completed' || snapshot.status === 'error') {
          res.end();
          unsubscribe();
        }
      });

      req.on('close', () => {
        unsubscribe();
      });
      return;
    }

    const task = getAgentTask(taskId);
    if (!task) {
      res.status(404).json({ error: 'Agent task not found.' });
      return;
    }
    res.json(task);
  });

  return app;
}
