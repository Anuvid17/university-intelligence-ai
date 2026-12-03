import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ColumnSchema,
  DatabaseRelationship,
  DatabaseStatus,
  DiscoveredSchema,
  ForeignKeySchema,
  QueryExecutionResult,
  SqlValidationResult,
  TableSchema,
} from './types.ts';

export const EXPECTED_TABLES = [
  'students',
  'courses',
  'enrollments',
  'attendance',
  'assessments',
  'fee_payments',
];

export const WINDOWS_DEFAULT_DB_PATH = String.raw`C:\Users\Anuvid\Downloads\university_intelligence.db`;
const BUNDLED_PREVIEW_DB_PATH = path.resolve(process.cwd(), '.runtime_data', 'uploaded_university_intelligence.db');
const DATA_DIR_DB_PATH = path.resolve(process.cwd(), 'data', 'university_intelligence.db');
const UPLOADED_PREVIEW_DB_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), 'uiai_runtime', 'uploaded_university_intelligence.db')
  : BUNDLED_PREVIEW_DB_PATH;
const WORKSPACE_DB_PATH = path.resolve(process.cwd(), 'university_intelligence.db');

let runtimeOverridePath: string | null = null;
let cachedSchema: DiscoveredSchema | null = null;
let cachedSchemaPath: string | null = null;

function isValidSqliteHeader(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);
    if (bytesRead < 16) return false;
    return buf.toString('utf8', 0, 15) === 'SQLite format 3';
  } catch {
    return false;
  }
}

export function resolveDatabasePath(): { activePath: string; configuredPath: string; exists: boolean } {
  const configuredPath = (process.env.UNIVERSITY_DB_PATH || WINDOWS_DEFAULT_DB_PATH).trim();

  if (runtimeOverridePath && fs.existsSync(runtimeOverridePath) && isValidSqliteHeader(runtimeOverridePath)) {
    return { activePath: runtimeOverridePath, configuredPath, exists: true };
  }

  if (configuredPath && fs.existsSync(configuredPath) && isValidSqliteHeader(configuredPath)) {
    return { activePath: configuredPath, configuredPath, exists: true };
  }

  if (fs.existsSync(WORKSPACE_DB_PATH) && isValidSqliteHeader(WORKSPACE_DB_PATH)) {
    return { activePath: WORKSPACE_DB_PATH, configuredPath, exists: true };
  }

  if (fs.existsSync(DATA_DIR_DB_PATH) && isValidSqliteHeader(DATA_DIR_DB_PATH)) {
    return { activePath: DATA_DIR_DB_PATH, configuredPath, exists: true };
  }

  if (fs.existsSync(UPLOADED_PREVIEW_DB_PATH) && isValidSqliteHeader(UPLOADED_PREVIEW_DB_PATH)) {
    return { activePath: UPLOADED_PREVIEW_DB_PATH, configuredPath, exists: true };
  }

  if (
    BUNDLED_PREVIEW_DB_PATH !== UPLOADED_PREVIEW_DB_PATH &&
    fs.existsSync(BUNDLED_PREVIEW_DB_PATH) &&
    isValidSqliteHeader(BUNDLED_PREVIEW_DB_PATH)
  ) {
    return { activePath: BUNDLED_PREVIEW_DB_PATH, configuredPath, exists: true };
  }

  return { activePath: configuredPath, configuredPath, exists: false };
}

export function setRuntimeUploadedDatabase(buffer: Buffer): { path: string; status: DatabaseStatus } {
  if (buffer.length < 100 || buffer.subarray(0, 15).toString('utf8') !== 'SQLite format 3') {
    throw new Error('The uploaded file is not a valid SQLite 3 database.');
  }
  const dir = path.dirname(UPLOADED_PREVIEW_DB_PATH);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(UPLOADED_PREVIEW_DB_PATH, buffer);
  runtimeOverridePath = UPLOADED_PREVIEW_DB_PATH;
  invalidateSchemaCache();
  return { path: UPLOADED_PREVIEW_DB_PATH, status: getDatabaseStatus() };
}

export function clearRuntimeUploadedDatabase(): void {
  runtimeOverridePath = null;
  if (fs.existsSync(UPLOADED_PREVIEW_DB_PATH)) {
    fs.unlinkSync(UPLOADED_PREVIEW_DB_PATH);
  }
  invalidateSchemaCache();
}

export function invalidateSchemaCache(): void {
  cachedSchema = null;
  cachedSchemaPath = null;
}

function openReadOnlyDb(dbPath: string): DatabaseSync {
  return new DatabaseSync(dbPath, { readOnly: true });
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export function getDatabaseStatus(): DatabaseStatus {
  const { activePath, configuredPath, exists } = resolveDatabasePath();
  if (!exists) {
    return {
      connected: false,
      readOnly: true,
      databasePath: activePath,
      configuredPath,
      fileExists: false,
      tablesFound: [],
      missingTables: [...EXPECTED_TABLES],
      totalRecords: 0,
      error: `Database file not accessible at "${configuredPath}". Set UNIVERSITY_DB_PATH or attach a read-only SQLite file in Settings.`,
    };
  }

  try {
    const schema = discoverSchema();
    return {
      connected: true,
      readOnly: true,
      databasePath: activePath,
      configuredPath,
      fileExists: true,
      tablesFound: schema.tablesFound,
      missingTables: schema.missingTables,
      totalRecords: schema.totalRecords,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to inspect SQLite database';
    return {
      connected: false,
      readOnly: true,
      databasePath: activePath,
      configuredPath,
      fileExists: true,
      tablesFound: [],
      missingTables: [...EXPECTED_TABLES],
      totalRecords: 0,
      error: message,
    };
  }
}

export function discoverSchema(forceRefresh = false): DiscoveredSchema {
  const { activePath, exists } = resolveDatabasePath();
  if (!exists) {
    throw new Error(
      `Database file not found at "${activePath}". Place university_intelligence.db at UNIVERSITY_DB_PATH or upload a read-only copy in Settings.`
    );
  }

  if (!forceRefresh && cachedSchema && cachedSchemaPath === activePath) {
    return cachedSchema;
  }

  const db = openReadOnlyDb(activePath);
  try {
    const masterRows = db
      .prepare(
        `SELECT name, type, sql FROM sqlite_master
         WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
         ORDER BY name`
      )
      .all() as Array<{ name: string; type: 'table' | 'view'; sql: string | null }>;

    const tables: TableSchema[] = [];
    const relationships: DatabaseRelationship[] = [];
    let totalRecords = 0;

    for (const entry of masterRows) {
      const quoted = quoteIdentifier(entry.name);

      const colRows = db.prepare(`PRAGMA table_info(${quoted})`).all() as Array<{
        cid: number;
        name: string;
        type: string;
        notnull: number;
        dflt_value: string | null;
        pk: number;
      }>;

      const columns: ColumnSchema[] = colRows.map((c) => ({
        cid: c.cid,
        name: c.name,
        type: c.type || 'TEXT',
        notnull: Boolean(c.notnull),
        defaultValue: c.dflt_value,
        primaryKey: c.pk > 0,
      }));

      const primaryKeys = columns.filter((c) => c.primaryKey).map((c) => c.name);

      let foreignKeys: ForeignKeySchema[] = [];
      if (entry.type === 'table') {
        const fkRows = db.prepare(`PRAGMA foreign_key_list(${quoted})`).all() as Array<{
          id: number;
          table: string;
          from: string;
          to: string;
          on_update: string;
          on_delete: string;
        }>;
        foreignKeys = fkRows.map((fk) => ({
          id: fk.id,
          table: fk.table,
          from: fk.from,
          to: fk.to,
          onUpdate: fk.on_update,
          onDelete: fk.on_delete,
        }));

        for (const fk of foreignKeys) {
          relationships.push({
            fromTable: entry.name,
            fromColumn: fk.from,
            toTable: fk.table,
            toColumn: fk.to,
          });
        }
      }

      const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM ${quoted}`).get() as { cnt: number };
      const rowCount = Number(countRow?.cnt ?? 0);
      totalRecords += rowCount;

      const sampleRows = db.prepare(`SELECT * FROM ${quoted} LIMIT 3`).all() as Record<string, unknown>[];

      tables.push({
        name: entry.name,
        type: entry.type,
        rowCount,
        columns,
        primaryKeys,
        foreignKeys,
        sampleRows,
        ddl: entry.sql || '',
      });
    }

    const discoveredNames = tables.map((t) => t.name);
    const tablesFound = EXPECTED_TABLES.filter((expected) =>
      discoveredNames.some((n) => n.toLowerCase() === expected.toLowerCase())
    );
    const missingTables = EXPECTED_TABLES.filter(
      (expected) => !discoveredNames.some((n) => n.toLowerCase() === expected.toLowerCase())
    );

    const schema: DiscoveredSchema = {
      connected: true,
      readOnly: true,
      databasePath: activePath,
      tables,
      relationships,
      expectedTables: EXPECTED_TABLES,
      tablesFound,
      missingTables,
      totalRecords,
      discoveredAt: new Date().toISOString(),
    };

    cachedSchema = schema;
    cachedSchemaPath = activePath;
    return schema;
  } finally {
    db.close();
  }
}

const FORBIDDEN_SQL_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'REPLACE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'RELEASE',
  'LOAD_EXTENSION',
  'EXPLAIN',
];

function stripSqlCommentsAndLiterals(sql: string): {
  strippedForKeywordCheck: string;
  hasMultipleStatements: boolean;
  trimmed: string;
} {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let semicolonCount = 0;
  let contentAfterSemicolon = false;

  const trimmed = sql.trim();

  while (i < trimmed.length) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (!inSingle && !inDouble && ch === '-' && next === '-') {
      while (i < trimmed.length && trimmed[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      i += 2;
      while (i < trimmed.length - 1 && !(trimmed[i] === '*' && trimmed[i + 1] === '/')) {
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        i += 2;
        continue;
      }
      inSingle = !inSingle;
      out += ' ';
      i++;
      continue;
    }

    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
      i++;
      continue;
    }

    if (!inSingle && !inDouble) {
      if (ch === ';') {
        semicolonCount++;
      } else if (semicolonCount > 0 && !/\s/.test(ch)) {
        contentAfterSemicolon = true;
      }
      out += ch;
    }
    i++;
  }

  return {
    strippedForKeywordCheck: out,
    hasMultipleStatements: semicolonCount > 1 || contentAfterSemicolon,
    trimmed: trimmed.replace(/;+\s*$/, '').trim(),
  };
}

function extractCteNames(sqlNoStrings: string): Set<string> {
  const cteNames = new Set<string>();
  const cteRegex = /(?:WITH|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = cteRegex.exec(sqlNoStrings)) !== null) {
    cteNames.add(match[1].toLowerCase());
  }
  return cteNames;
}

export function validateReadOnlySql(rawSql: string, schema?: DiscoveredSchema): SqlValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!rawSql || typeof rawSql !== 'string' || !rawSql.trim()) {
    return {
      valid: false,
      normalizedSql: '',
      errors: ['SQL query cannot be empty.'],
      warnings: [],
      referencedTables: [],
      statementType: 'UNKNOWN',
    };
  }

  const { strippedForKeywordCheck, hasMultipleStatements, trimmed } = stripSqlCommentsAndLiterals(rawSql);

  if (hasMultipleStatements) {
    errors.push('Multiple SQL statements are prohibited. Submit a single SELECT query.');
  }

  const normalizedUpper = strippedForKeywordCheck.trim().toUpperCase();
  let statementType = 'UNKNOWN';
  if (normalizedUpper.startsWith('SELECT')) {
    statementType = 'SELECT';
  } else if (normalizedUpper.startsWith('WITH')) {
    statementType = 'WITH_SELECT';
  } else {
    errors.push('Only read-only SELECT or WITH (CTE) queries are permitted.');
  }

  for (const keyword of FORBIDDEN_SQL_KEYWORDS) {
    const regex = new RegExp(`\\b${keyword}\\b`, 'i');
    if (regex.test(strippedForKeywordCheck)) {
      errors.push(`Forbidden SQL operation detected: ${keyword}. Database access is strictly read-only.`);
    }
  }

  if (/\bsqlite_master\b|\bsqlite_schema\b|\bsqlite_temp_master\b/i.test(strippedForKeywordCheck)) {
    warnings.push('Query references SQLite internal metadata tables.');
  }

  const cteNames = extractCteNames(strippedForKeywordCheck);
  const referencedTablesSet = new Set<string>();
  const tableRefRegex = /\b(?:FROM|JOIN)\s+("?[a-zA-Z_][a-zA-Z0-9_]*"?)/gi;
  let match: RegExpExecArray | null;
  while ((match = tableRefRegex.exec(strippedForKeywordCheck)) !== null) {
    const candidate = match[1].replace(/"/g, '');
    if (candidate.startsWith('(') || cteNames.has(candidate.toLowerCase())) {
      continue;
    }
    referencedTablesSet.add(candidate);
  }

  const referencedTables = Array.from(referencedTablesSet);

  if (schema && schema.tables.length > 0) {
    const validNames = new Set(schema.tables.map((t) => t.name.toLowerCase()));
    for (const table of referencedTables) {
      if (!validNames.has(table.toLowerCase()) && !table.toLowerCase().startsWith('sqlite_')) {
        errors.push(`Table "${table}" does not exist in the discovered database schema.`);
      }
    }
  }

  if (!/\bLIMIT\b/i.test(strippedForKeywordCheck)) {
    warnings.push('No explicit LIMIT clause specified; execution engine enforces a safe maximum row cap.');
  }

  return {
    valid: errors.length === 0,
    normalizedSql: trimmed,
    errors,
    warnings,
    referencedTables,
    statementType,
  };
}

export function executeReadOnlyQuery(
  rawSql: string,
  params: Array<string | number | null> = [],
  maxRows = 500
): QueryExecutionResult {
  const schema = discoverSchema();
  const validation = validateReadOnlySql(rawSql, schema);
  if (!validation.valid) {
    throw new Error(validation.errors.join(' '));
  }

  const { activePath } = resolveDatabasePath();
  const db = openReadOnlyDb(activePath);
  const start = performance.now();

  try {
    const cappedSql = `SELECT * FROM (${validation.normalizedSql}) AS _uiai_subquery LIMIT ${Math.max(1, Math.min(maxRows + 1, 1001))}`;
    const stmt = db.prepare(cappedSql);
    const allRows = stmt.all(...params) as Record<string, unknown>[];
    const truncated = allRows.length > maxRows;
    const rows = truncated ? allRows.slice(0, maxRows) : allRows;

    const columns =
      rows.length > 0
        ? Object.keys(rows[0])
        : stmt.columns().map((c) => c.name);

    const executionTimeMs = Math.round((performance.now() - start) * 100) / 100;

    return {
      columns,
      rows,
      rowCount: rows.length,
      truncated,
      executionTimeMs,
      sql: validation.normalizedSql,
    };
  } finally {
    db.close();
  }
}

export function formatSchemaForPrompt(schema: DiscoveredSchema): string {
  const lines: string[] = [];
  lines.push(`SQLite Database (Read-Only): ${schema.tables.length} tables, ${schema.totalRecords} total records`);
  lines.push('');

  for (const t of schema.tables) {
    lines.push(`TABLE ${t.name} (${t.rowCount} rows):`);
    for (const c of t.columns) {
      const flags = [c.type];
      if (c.primaryKey) flags.push('PK');
      if (c.notnull) flags.push('NOT NULL');
      lines.push(`  - ${c.name} (${flags.join(', ')})`);
    }
    if (t.foreignKeys.length > 0) {
      lines.push(
        `  Foreign Keys: ${t.foreignKeys.map((fk) => `${fk.from} -> ${fk.table}.${fk.to}`).join('; ')}`
      );
    }
    if (t.sampleRows.length > 0) {
      lines.push(`  Sample Row: ${JSON.stringify(t.sampleRows[0])}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
