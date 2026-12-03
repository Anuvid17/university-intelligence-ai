import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Play, RefreshCw, ShieldCheck, Table2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DataTable } from '../components/DataTable';
import { DbUnavailableState } from '../components/DbUnavailableState';
import { SqlHighlight } from '../components/SqlHighlight';
import type {
  DiscoveredSchema,
  NavPage,
  QueryExecutionResult,
  SqlValidationResult,
} from '../types/api';

interface SqlExplorerPageProps {
  initialSql?: string | null;
  onConsumeInitialSql?: () => void;
  onNavigate: (page: NavPage) => void;
}

export function SqlExplorerPage({
  initialSql,
  onConsumeInitialSql,
  onNavigate,
}: SqlExplorerPageProps) {
  const { apiFetch } = useAuth();
  const [schema, setSchema] = useState<DiscoveredSchema | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(true);
  const [sql, setSql] = useState('');
  const [validation, setValidation] = useState<SqlValidationResult | null>(null);
  const [execution, setExecution] = useState<QueryExecutionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const loadSchema = useCallback(
    async (refresh = false) => {
      setSchemaLoading(true);
      try {
        const res = await apiFetch(`/api/database/schema${refresh ? '?refresh=true' : ''}`);
        const data = await res.json();
        setSchema(data);
        if (!sql && data.connected && data.tables?.length > 0) {
          setSql(`SELECT * FROM "${data.tables[0].name}" LIMIT 25`);
        }
      } catch {
        setSchema(null);
      } finally {
        setSchemaLoading(false);
      }
    },
    [apiFetch, sql]
  );

  useEffect(() => {
    loadSchema(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runSql = useCallback(
    async (targetSql: string) => {
      if (!targetSql.trim()) return;
      setRunning(true);
      setError(null);
      try {
        const valRes = await apiFetch('/api/database/validate-query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sql: targetSql }),
        });
        const valData = (await valRes.json()) as SqlValidationResult;
        setValidation(valData);

        if (!valData.valid) {
          setExecution(null);
          setError(valData.errors.join(' '));
          return;
        }

        const execRes = await apiFetch('/api/database/execute-query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sql: targetSql, maxRows: 250 }),
        });
        const execData = await execRes.json();
        if (!execRes.ok) {
          setExecution(null);
          setError(execData.error || execData.detail || 'Query execution failed.');
          return;
        }
        setExecution(execData as QueryExecutionResult);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to execute query.');
      } finally {
        setRunning(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    if (initialSql) {
      setSql(initialSql);
      onConsumeInitialSql?.();
      runSql(initialSql);
    }
  }, [initialSql, onConsumeInitialSql, runSql]);

  const handleValidateOnly = async () => {
    if (!sql.trim()) return;
    setError(null);
    const res = await apiFetch('/api/database/validate-query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
    });
    const data = (await res.json()) as SqlValidationResult;
    setValidation(data);
    if (!data.valid) {
      setError(data.errors.join(' '));
    }
  };

  if (!schemaLoading && schema && !schema.connected) {
    return <DbUnavailableState onNavigate={onNavigate} onConnected={() => loadSchema(true)} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            SQL Explorer
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Inspect discovered SQLite tables and execute strictly validated read-only SELECT queries
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadSchema(true)}
          disabled={schemaLoading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${schemaLoading ? 'animate-spin' : ''}`} />
          Refresh Schema
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Schema sidebar */}
        <div className="rounded-xl border border-[#d2d6de] bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-[#161e26]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
              Discovered Schema
            </h2>
            <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {schema?.tables.length ?? 0} tables
            </span>
          </div>

          <div className="max-h-[640px] space-y-3 overflow-y-auto pr-1">
            {(schema?.tables || []).map((table) => (
              <div
                key={table.name}
                className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSql(`SELECT * FROM "${table.name}" LIMIT 25`)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#3c8dbc] hover:text-[#367fa9] dark:text-[#6cb6e3]"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    {table.name}
                  </button>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    {table.rowCount.toLocaleString()} rows
                  </span>
                </div>
                <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800/70">
                  {table.columns.map((col) => (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-2 font-mono text-[11px]"
                    >
                      <span className="truncate text-slate-700 dark:text-slate-300">
                        {col.name}
                        {col.primaryKey ? ' (PK)' : ''}
                      </span>
                      <span className="shrink-0 text-slate-400">{col.type}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Query editor + execution results */}
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Read-Only SQL Query Editor
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleValidateOnly}
                  disabled={!sql.trim() || running}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Validate
                </button>
                <button
                  type="button"
                  onClick={() => runSql(sql)}
                  disabled={!sql.trim() || running}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#3c8dbc] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#367fa9] disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  {running ? 'Running...' : 'Run Query'}
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              spellCheck={false}
              placeholder="SELECT * FROM students LIMIT 25"
              className="w-full rounded-lg border border-[#d2d6de] bg-[#f8fafc] p-3 font-mono text-xs text-slate-900 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-slate-100"
            />

            {sql.trim() && (
              <div className="mt-3">
                <SqlHighlight sql={sql} title="Syntax Preview" />
              </div>
            )}

            {validation && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  {validation.valid ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-500" />
                  )}
                  <span
                    className={
                      validation.valid
                        ? 'font-medium text-emerald-600 dark:text-emerald-400'
                        : 'font-medium text-rose-600 dark:text-rose-400'
                    }
                  >
                    {validation.valid
                      ? `Valid ${validation.statementType} · Read-only check passed`
                      : 'Validation Failed'}
                  </span>
                </div>
                {execution && (
                  <span className="text-slate-500 tabular-nums dark:text-slate-400">
                    {execution.rowCount} rows returned · {execution.executionTimeMs}ms
                    {execution.truncated ? ' (capped at 250)' : ''}
                  </span>
                )}
              </div>
            )}

            {error && (
              <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
          </div>

          {execution && (
            <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
              <DataTable columns={execution.columns} rows={execution.rows} pageSize={15} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
