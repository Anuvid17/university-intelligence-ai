import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from '@google/genai';
import {
  discoverSchema,
  executeReadOnlyQuery,
  formatSchemaForPrompt,
  getDatabaseStatus,
  validateReadOnlySql,
} from './db.ts';
import { saveQueryHistory } from './auth.ts';
import type {
  AgentChartConfig,
  AgentStageEvent,
  AgentStageKey,
  AgentTaskResult,
  DiscoveredSchema,
  QueryExecutionResult,
} from './types.ts';

const STAGE_DEFINITIONS: Array<{ key: AgentStageKey; label: string }> = [
  { key: 'understanding_request', label: 'Understanding request' },
  { key: 'inspecting_schema', label: 'Inspecting database schema' },
  { key: 'identifying_tables', label: 'Identifying relevant tables' },
  { key: 'planning_query', label: 'Planning query' },
  { key: 'generating_sql', label: 'Generating SQL' },
  { key: 'validating_sql', label: 'Validating SQL' },
  { key: 'executing_query', label: 'Executing database query' },
  { key: 'analyzing_records', label: 'Analyzing records' },
  { key: 'generating_insights', label: 'Generating insights' },
  { key: 'completed', label: 'Completed' },
];

const tasks = new Map<string, AgentTaskResult>();
const taskEmitter = new EventEmitter();
taskEmitter.setMaxListeners(100);

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to run autonomous agent queries.'
    );
  }
  if (cachedClient && cachedApiKey === apiKey) {
    return cachedClient;
  }
  cachedApiKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedClient;
}

const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRawErrorPayload(err: unknown): { code?: number; status?: string; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown Gemini error');
  const trimmed = rawMessage.trim();

  const jsonStart = trimmed.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart));
      if (parsed && typeof parsed === 'object') {
        const inner = parsed.error && typeof parsed.error === 'object' ? parsed.error : parsed;
        return {
          code: typeof inner.code === 'number' ? inner.code : undefined,
          status: typeof inner.status === 'string' ? inner.status : undefined,
          message: typeof inner.message === 'string' ? inner.message : rawMessage,
        };
      }
    } catch {
      // fall back to raw message parsing
    }
  }

  const errObj = err as { status?: number; code?: number };
  return {
    code: typeof errObj?.status === 'number' ? errObj.status : errObj?.code,
    message: rawMessage,
  };
}

function isTransientGeminiError(err: unknown): boolean {
  const { code, status, message } = parseRawErrorPayload(err);
  if (code === 503 || code === 429 || code === 500 || code === 502 || code === 504) {
    return true;
  }
  const upper = `${status || ''} ${message}`.toUpperCase();
  return (
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('TRY AGAIN LATER') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED')
  );
}

function formatAgentError(err: unknown): string {
  const { code, status, message } = parseRawErrorPayload(err);
  const upper = `${status || ''} ${message}`.toUpperCase();

  if (code === 503 || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND')) {
    return 'Gemini AI is currently experiencing temporary high demand (503 UNAVAILABLE) even after automatic retry and fallback. Please retry your query in a few seconds.';
  }
  if (code === 429 || upper.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini API rate limit or quota was temporarily reached (429). Please wait a moment and try again.';
  }
  if (code === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) {
    return 'Gemini API authentication failed. Please check your GEMINI_API_KEY in Settings > Secrets.';
  }
  return message;
}

async function generateContentResilient(
  ai: GoogleGenAI,
  params: {
    contents: string;
    config: GenerateContentConfig;
    lowThinking?: boolean;
    preferFastModel?: boolean;
  }
): Promise<{ response: GenerateContentResponse; modelUsed: string }> {
  const attempts: Array<{ model: string; delayMs: number }> = params.preferFastModel
    ? [
        { model: FALLBACK_TEXT_MODEL, delayMs: 0 },
        { model: FALLBACK_TEXT_MODEL, delayMs: 450 },
        { model: PRIMARY_TEXT_MODEL, delayMs: 500 },
      ]
    : [
        { model: PRIMARY_TEXT_MODEL, delayMs: 0 },
        { model: PRIMARY_TEXT_MODEL, delayMs: 450 },
        { model: FALLBACK_TEXT_MODEL, delayMs: 550 },
      ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs + Math.floor(Math.random() * 150));
    }
    try {
      const config: GenerateContentConfig = { ...params.config };
      if (attempt.model === PRIMARY_TEXT_MODEL && (params.lowThinking ?? true)) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config,
      });
      return { response, modelUsed: attempt.model };
    } catch (err) {
      lastError = err;
      const hasNext = i < attempts.length - 1;
      if (!hasNext || !isTransientGeminiError(err)) {
        throw err;
      }
    }
  }

  throw lastError;
}

function createInitialStages(): AgentStageEvent[] {
  return STAGE_DEFINITIONS.map((def, idx) => ({
    key: def.key,
    label: def.label,
    order: idx + 1,
    status: 'pending',
  }));
}

function emitTaskUpdate(task: AgentTaskResult): void {
  tasks.set(task.taskId, structuredClone(task));
  taskEmitter.emit(`task:${task.taskId}`, structuredClone(task));
}

function startStage(task: AgentTaskResult, key: AgentStageKey, detail?: string): number {
  const stage = task.stages.find((s) => s.key === key);
  if (stage) {
    stage.status = 'running';
    stage.startedAt = new Date().toISOString();
    if (detail) stage.detail = detail;
  }
  emitTaskUpdate(task);
  return performance.now();
}

function finishStage(
  task: AgentTaskResult,
  key: AgentStageKey,
  startMs: number,
  detail?: string,
  status: 'completed' | 'failed' | 'skipped' = 'completed'
): void {
  const stage = task.stages.find((s) => s.key === key);
  if (stage) {
    stage.status = status;
    stage.completedAt = new Date().toISOString();
    stage.durationMs = Math.max(1, Math.round(performance.now() - startMs));
    if (detail) stage.detail = detail;
  }
  emitTaskUpdate(task);
}

export function getAgentTask(taskId: string): AgentTaskResult | undefined {
  return tasks.get(taskId);
}

export function subscribeToAgentTask(
  taskId: string,
  listener: (task: AgentTaskResult) => void
): () => void {
  const eventName = `task:${taskId}`;
  taskEmitter.on(eventName, listener);
  return () => {
    taskEmitter.off(eventName, listener);
  };
}

export function listRecentTasks(limit = 20): AgentTaskResult[] {
  return Array.from(tasks.values())
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, limit);
}

export interface ConversationTurn {
  question: string;
  sql?: string | null;
  answerSummary?: string;
}

function summarizeRowsForAnalysis(execResult: QueryExecutionResult): string {
  const { columns, rows, rowCount, truncated } = execResult;
  if (rowCount === 0) {
    return 'Query returned 0 rows.';
  }

  const numericSummaries: string[] = [];
  for (const col of columns) {
    const nums = rows
      .map((r) => r[col])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (nums.length > 0) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const avg = sum / nums.length;
      numericSummaries.push(
        `${col}: count=${nums.length}, min=${min}, max=${max}, avg=${avg.toFixed(2)}, sum=${sum.toFixed(2)}`
      );
    }
  }

  const previewRows = rows.slice(0, 15);
  return JSON.stringify({
    rowCount,
    truncated,
    columns,
    numericSummaries,
    rowsPreview: previewRows,
  });
}

async function understandAndPlanSql(
  ai: GoogleGenAI,
  question: string,
  schemaText: string,
  conversationContext: string
): Promise<{
  resolvedQuestion: string;
  intentType: 'retrieval' | 'aggregation' | 'comparison' | 'analytical' | 'clarification';
  entities: string[];
  needsClarification: boolean;
  clarificationPrompt: string;
  tablesAccessed: string[];
  planSteps: string[];
  sql: string;
  rationale: string;
}> {
  const { response } = await generateContentResilient(ai, {
    lowThinking: true,
    contents: [
      `Current User Question: ${question}`,
      conversationContext ? `Recent Conversation Context:\n${conversationContext}` : '',
      `Discovered SQLite Schema:\n${schemaText}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    config: {
      systemInstruction: `You are a senior database architect for Alliance University's Autonomous University Intelligence System.
In one concise JSON response:
1. Resolve any follow-up references using conversation history into a self-contained resolvedQuestion, classify intentType, extract entities, and set needsClarification=true ONLY if genuinely ambiguous.
2. Unless clarification is required, identify exact tables/columns from Discovered SQLite Schema, outline 3 concise planSteps, and write ONE valid read-only SQLite SELECT (or WITH ... SELECT) query.

CRITICAL RULES:
- Use ONLY exact table names and column names in Discovered SQLite Schema.
- Never emit INSERT, UPDATE, DELETE, DROP, ALTER, PRAGMA, or multiple statements.
- Use clear column aliases (e.g. AS student_name, AS department, AS avg_marks).
- Add appropriate ORDER BY and LIMIT (default LIMIT 100 unless top N or overall summary).
- Avoid division by zero using NULLIF(..., 0).`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          resolvedQuestion: { type: Type.STRING },
          intentType: {
            type: Type.STRING,
            enum: ['retrieval', 'aggregation', 'comparison', 'analytical', 'clarification'],
          },
          entities: { type: Type.ARRAY, items: { type: Type.STRING } },
          needsClarification: { type: Type.BOOLEAN },
          clarificationPrompt: { type: Type.STRING },
          tablesAccessed: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          planSteps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          sql: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: [
          'resolvedQuestion',
          'intentType',
          'entities',
          'needsClarification',
          'tablesAccessed',
          'planSteps',
          'sql',
          'rationale',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim());
  return {
    resolvedQuestion: typeof parsed.resolvedQuestion === 'string' && parsed.resolvedQuestion ? parsed.resolvedQuestion : question,
    intentType: parsed.intentType || 'analytical',
    entities: Array.isArray(parsed.entities) ? parsed.entities : [],
    needsClarification: Boolean(parsed.needsClarification),
    clarificationPrompt: typeof parsed.clarificationPrompt === 'string' ? parsed.clarificationPrompt : '',
    tablesAccessed: Array.isArray(parsed.tablesAccessed) ? parsed.tablesAccessed : [],
    planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps : [],
    sql: typeof parsed.sql === 'string' ? parsed.sql.trim() : '',
    rationale: typeof parsed.rationale === 'string' ? parsed.rationale : '',
  };
}

async function repairSqlQuery(
  ai: GoogleGenAI,
  resolvedQuestion: string,
  failedSql: string,
  errorMessage: string,
  schemaText: string
): Promise<string> {
  const { response } = await generateContentResilient(ai, {
    lowThinking: true,
    contents: `Question: ${resolvedQuestion}\nFailed SQL:\n${failedSql}\nSQLite/Validation Error: ${errorMessage}\n\nDiscovered Schema:\n${schemaText}`,
    config: {
      systemInstruction:
        'Repair the SQLite SELECT query so it strictly uses exact table and column names from the Discovered Schema and fixes the error. Return JSON with the repaired read-only SQL.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          sql: { type: Type.STRING },
        },
        required: ['sql'],
      },
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim());
  return typeof parsed.sql === 'string' ? parsed.sql.trim() : '';
}

export async function runAutonomousAgent(params: {
  userId: string;
  question: string;
  history?: ConversationTurn[];
  taskId?: string;
}): Promise<AgentTaskResult> {
  const taskId = params.taskId || crypto.randomUUID();
  const overallStart = performance.now();

  const task: AgentTaskResult = {
    taskId,
    question: params.question,
    intentType: 'analytical',
    status: 'running',
    stages: createInitialStages(),
    tablesAccessed: [],
    planSteps: [],
    sql: null,
    validation: null,
    execution: null,
    recoveryAttempted: false,
    answerMarkdown: '',
    keyMetrics: [],
    chart: null,
    followUpSuggestions: [],
    startedAt: new Date().toISOString(),
  };

  emitTaskUpdate(task);

  const historyContext = (params.history || [])
    .slice(-5)
    .map(
      (h, idx) =>
        `Turn ${idx + 1}: Q="${h.question}"${h.sql ? ` | SQL="${h.sql}"` : ''}${h.answerSummary ? ` | Summary="${h.answerSummary.slice(0, 180)}"` : ''}`
    )
    .join('\n');

  try {
    const ai = getGeminiClient();

    // STAGE 1 & 2: Inspect schema locally (~1ms) + single unified Intent, Plan & SQL call
    const s1 = startStage(task, 'understanding_request', 'Classifying intent, resolving context, and planning query');

    const dbStatus = getDatabaseStatus();
    if (!dbStatus.connected) {
      finishStage(task, 'understanding_request', s1, 'Stopped — database unavailable', 'failed');
      throw new Error(
        dbStatus.error ||
          'SQLite database is not connected. Configure UNIVERSITY_DB_PATH or attach university_intelligence.db in Settings.'
      );
    }

    const schema: DiscoveredSchema = discoverSchema();
    const schemaText = formatSchemaForPrompt(schema);

    const planResult = await understandAndPlanSql(
      ai,
      params.question,
      schemaText,
      historyContext
    );

    task.resolvedQuestion = planResult.resolvedQuestion;
    task.intentType = planResult.intentType;

    finishStage(
      task,
      'understanding_request',
      s1,
      `Intent: ${task.intentType}${planResult.entities.length ? ` · Entities: ${planResult.entities.join(', ')}` : ''}`
    );

    if (planResult.needsClarification && planResult.clarificationPrompt) {
      for (const skipped of [
        'inspecting_schema',
        'identifying_tables',
        'planning_query',
        'generating_sql',
        'validating_sql',
        'executing_query',
        'analyzing_records',
        'generating_insights',
      ] as AgentStageKey[]) {
        const st = startStage(task, skipped);
        finishStage(task, skipped, st, 'Skipped pending clarification', 'skipped');
      }
      const s10 = startStage(task, 'completed');
      task.answerMarkdown = planResult.clarificationPrompt;
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
      task.totalDurationMs = Math.round(performance.now() - overallStart);
      finishStage(task, 'completed', s10, 'Clarification requested');
      return task;
    }

    const s2 = startStage(task, 'inspecting_schema', 'Querying sqlite_master and PRAGMA table_info');
    finishStage(
      task,
      'inspecting_schema',
      s2,
      `Discovered ${schema.tables.length} tables (${schema.totalRecords.toLocaleString()} total rows)`
    );

    const s3 = startStage(task, 'identifying_tables', 'Mapping question entities to schema tables & foreign keys');
    task.tablesAccessed = planResult.tablesAccessed;
    finishStage(
      task,
      'identifying_tables',
      s3,
      `Selected tables: ${task.tablesAccessed.join(', ') || 'auto-resolved'}`
    );

    const s4 = startStage(task, 'planning_query', 'Structuring join paths, filters, and aggregations');
    task.planSteps = planResult.planSteps;
    finishStage(
      task,
      'planning_query',
      s4,
      `${task.planSteps.length} execution steps prepared`
    );

    const s5 = startStage(task, 'generating_sql', 'Composing SQLite read-only query');
    task.sql = planResult.sql;
    finishStage(task, 'generating_sql', s5, planResult.rationale || 'SQL query generated');

    // STAGE 6: Validating SQL
    const s6 = startStage(task, 'validating_sql', 'Checking read-only constraints and schema table references');
    let validation = validateReadOnlySql(task.sql, schema);
    task.validation = validation;

    if (!validation.valid) {
      // Attempt 1 bounded repair if validation failed
      task.recoveryAttempted = true;
      task.recoveryNote = `Initial SQL failed validation (${validation.errors.join(' ')}). Attempted automated repair.`;
      const repaired = await repairSqlQuery(
        ai,
        task.resolvedQuestion || params.question,
        task.sql,
        validation.errors.join(' '),
        schemaText
      );
      if (repaired) {
        task.sql = repaired;
        validation = validateReadOnlySql(repaired, schema);
        task.validation = validation;
      }
    }

    if (!validation.valid) {
      finishStage(task, 'validating_sql', s6, validation.errors.join(' '), 'failed');
      throw new Error(`SQL Validation failed: ${validation.errors.join(' ')}`);
    }

    if (validation.referencedTables.length > 0) {
      task.tablesAccessed = validation.referencedTables;
    }

    finishStage(
      task,
      'validating_sql',
      s6,
      `Validated ${validation.statementType} across ${validation.referencedTables.join(', ') || 'schema'}`
    );

    // STAGE 7: Executing database query (with 1 bounded SQLite error recovery attempt)
    const s7 = startStage(task, 'executing_query', 'Running read-only query against SQLite database');
    let execution: QueryExecutionResult;
    try {
      execution = executeReadOnlyQuery(task.sql, [], 500);
    } catch (execErr) {
      const errMsg = execErr instanceof Error ? execErr.message : String(execErr);
      task.recoveryAttempted = true;
      task.recoveryNote = `SQLite execution error (${errMsg}). Repaired query and re-validated.`;
      const repairedSql = await repairSqlQuery(
        ai,
        task.resolvedQuestion || params.question,
        task.sql,
        errMsg,
        schemaText
      );
      const reValidation = validateReadOnlySql(repairedSql, schema);
      task.validation = reValidation;
      if (!reValidation.valid) {
        finishStage(task, 'executing_query', s7, errMsg, 'failed');
        throw new Error(`Query failed and repair did not pass validation: ${errMsg}`);
      }
      task.sql = reValidation.normalizedSql;
      execution = executeReadOnlyQuery(task.sql, [], 500);
    }

    task.execution = execution;
    finishStage(
      task,
      'executing_query',
      s7,
      `Retrieved ${execution.rowCount} rows in ${execution.executionTimeMs}ms${execution.truncated ? ' (capped at 500)' : ''}`
    );

    // STAGE 8: Analyzing records
    const s8 = startStage(task, 'analyzing_records', 'Inspecting returned dataset and computing summaries');
    const dataSummaryJson = summarizeRowsForAnalysis(execution);
    finishStage(
      task,
      'analyzing_records',
      s8,
      execution.rowCount === 0
        ? 'No matching records found in database'
        : `Analyzed ${execution.rowCount} records across ${execution.columns.length} columns`
    );

    // STAGE 9: Generating insights (using fast flash-lite model with MINIMAL thinking)
    const s9 = startStage(task, 'generating_insights', 'Synthesizing grounded narrative, metrics, and chart spec');
    if (execution.rowCount === 0) {
      task.answerMarkdown = `No matching records were found in the database for **${task.resolvedQuestion || params.question}**.`;
      task.keyMetrics = [{ label: 'Matching Records', value: '0' }];
      task.followUpSuggestions = [
        'Give me an overview of university performance.',
        'How many students are enrolled in each department?',
        'Show students who have pending fee payments.',
      ];
      task.chart = null;
    } else {
      const { response: insightRes } = await generateContentResilient(ai, {
        preferFastModel: true,
        lowThinking: true,
        contents: [
          `Question: ${task.resolvedQuestion || params.question}`,
          `SQL:\n${task.sql}`,
          `Query Output:\n${dataSummaryJson}`,
        ].join('\n\n'),
        config: {
          systemInstruction: `Synthesize Query Output into a concise, accurate answer for Alliance University.
STRICT RULES:
- Use ONLY numbers, names, and facts directly in Query Output. Never fabricate records.
- Provide up to 3 short keyMetrics from Query Output.
- If >= 2 rows and suitable (1 text + 1 numeric column), set shouldVisualize=true with exact xKey and yKeys from Query Output; else false.
- Suggest 3 concise follow-up questions.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answerMarkdown: { type: Type.STRING },
              keyMetrics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                  },
                  required: ['label', 'value'],
                },
              },
              shouldVisualize: { type: Type.BOOLEAN },
              chartType: { type: Type.STRING, enum: ['bar', 'line', 'pie', 'area'] },
              chartTitle: { type: Type.STRING },
              xKey: { type: Type.STRING },
              yKeys: { type: Type.ARRAY, items: { type: Type.STRING } },
              followUpSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['answerMarkdown', 'keyMetrics', 'shouldVisualize', 'followUpSuggestions'],
          },
        },
      });

      const insightData = JSON.parse((insightRes.text || '{}').trim());
      task.answerMarkdown =
        typeof insightData.answerMarkdown === 'string' && insightData.answerMarkdown.trim()
          ? insightData.answerMarkdown
          : `Query executed successfully and returned ${execution.rowCount} records.`;

      task.keyMetrics = Array.isArray(insightData.keyMetrics) ? insightData.keyMetrics.slice(0, 4) : [];
      task.followUpSuggestions = Array.isArray(insightData.followUpSuggestions)
        ? insightData.followUpSuggestions.slice(0, 3)
        : [];

      let chart: AgentChartConfig | null = null;
      if (
        insightData.shouldVisualize &&
        execution.rowCount >= 2 &&
        typeof insightData.xKey === 'string' &&
        execution.columns.includes(insightData.xKey) &&
        Array.isArray(insightData.yKeys)
      ) {
        const validYKeys = insightData.yKeys.filter(
          (yk: unknown): yk is string => typeof yk === 'string' && execution.columns.includes(yk)
        );
        if (validYKeys.length > 0) {
          chart = {
            type: insightData.chartType || 'bar',
            title: insightData.chartTitle || 'Query Visualization',
            xKey: insightData.xKey,
            yKeys: validYKeys,
            data: execution.rows.slice(0, 25),
          };
        }
      }
      task.chart = chart;
    }

    finishStage(task, 'generating_insights', s9, 'Response & visualization ready');

    // STAGE 10: Completed
    const s10 = startStage(task, 'completed');
    task.status = 'completed';
    task.completedAt = new Date().toISOString();
    task.totalDurationMs = Math.round(performance.now() - overallStart);
    finishStage(task, 'completed', s10, `Completed in ${task.totalDurationMs}ms`);

    saveQueryHistory({
      userId: params.userId,
      taskId: task.taskId,
      question: params.question,
      sql: task.sql,
      status: 'completed',
      rowCount: execution.rowCount,
      executionTimeMs: execution.executionTimeMs,
      answerMarkdown: task.answerMarkdown,
      resultJson: JSON.stringify(task),
    });

    return task;
  } catch (err) {
    const message = formatAgentError(err);
    const nowIso = new Date().toISOString();
    for (const stage of task.stages) {
      if (stage.status === 'running') {
        stage.status = 'failed';
        stage.completedAt = nowIso;
        stage.durationMs = stage.startedAt
          ? Math.max(1, Date.now() - Date.parse(stage.startedAt))
          : 1;
        stage.detail = message;
      }
    }
    task.status = 'error';
    task.error = message;
    task.completedAt = nowIso;
    task.totalDurationMs = Math.round(performance.now() - overallStart);
    task.answerMarkdown = `**Investigation stopped:** ${message}`;
    emitTaskUpdate(task);

    try {
      saveQueryHistory({
        userId: params.userId,
        taskId: task.taskId,
        question: params.question,
        sql: task.sql,
        status: 'error',
        rowCount: 0,
        executionTimeMs: 0,
        answerMarkdown: task.answerMarkdown,
        resultJson: JSON.stringify(task),
      });
    } catch {
      // ignore history save error
    }

    return task;
  }
}
