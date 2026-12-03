import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Code2, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SqlHighlight } from '../components/SqlHighlight';
import type { AgentTaskResult, QueryHistoryRecord } from '../types/api';

interface QueryHistoryPageProps {
  onOpenTask: (task: AgentTaskResult) => void;
  onInspectSql: (sql: string) => void;
}

export function QueryHistoryPage({ onOpenTask, onInspectSql }: QueryHistoryPageProps) {
  const { apiFetch } = useAuth();
  const [records, setRecords] = useState<QueryHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<QueryHistoryRecord | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/agent/history');
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.history) ? (data.history as QueryHistoryRecord[]) : [];
        setRecords(list);
        if (list.length > 0 && !selected) {
          setSelected(list[0]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selected]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.question.toLowerCase().includes(q) ||
        (r.sql && r.sql.toLowerCase().includes(q))
    );
  }, [records, search]);

  const handleRestore = (rec: QueryHistoryRecord) => {
    try {
      const parsed = JSON.parse(rec.resultJson) as AgentTaskResult;
      if (parsed && parsed.taskId) {
        onOpenTask(parsed);
      }
    } catch {
      // ignore invalid stored json
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Query History
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Reopen previous investigations, generated SQL queries, and database record counts
          </p>
        </div>
        <button
          type="button"
          onClick={loadHistory}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-[#d2d6de] bg-white p-4 lg:col-span-5 dark:border-slate-800 dark:bg-[#161e26]">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search questions or SQL..."
              className="w-full rounded-lg border border-[#d2d6de] bg-[#f8fafc] py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
            />
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No saved queries match your search.
            </div>
          ) : (
            <div className="max-h-[600px] space-y-2 overflow-y-auto pr-1">
              {filtered.map((rec) => {
                const isSelected = selected?.id === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelected(rec)}
                    className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                      isSelected
                        ? 'border-[#3c8dbc] bg-[#3c8dbc]/10 dark:bg-[#3c8dbc]/15'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                      {rec.question}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span>{new Date(rec.createdAt).toLocaleString()}</span>
                      <span>
                        {rec.status} · {rec.rowCount} rows
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#d2d6de] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#161e26]">
          {!selected ? (
            <div className="flex h-64 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Select a query from the list to inspect its SQL and answer.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {selected.question}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {new Date(selected.createdAt).toLocaleString()} · {selected.rowCount} rows ·{' '}
                    {selected.executionTimeMs}ms
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selected.sql && (
                    <button
                      type="button"
                      onClick={() => onInspectSql(selected.sql!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      SQL Explorer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRestore(selected)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#3c8dbc] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#367fa9]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Reopen in Workspace
                  </button>
                </div>
              </div>

              {selected.sql && <SqlHighlight sql={selected.sql} title="Executed SQL" />}

              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  Response Summary
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                  {selected.answerMarkdown}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
