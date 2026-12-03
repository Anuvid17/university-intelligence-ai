import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AgentTimeline } from '../components/AgentTimeline';
import { SqlHighlight } from '../components/SqlHighlight';
import type { AgentTaskResult } from '../types/api';

interface AgentActivityPageProps {
  latestTask: AgentTaskResult | null;
}

export function AgentActivityPage({ latestTask }: AgentActivityPageProps) {
  const { apiFetch } = useAuth();
  const [tasks, setTasks] = useState<AgentTaskResult[]>([]);
  const [selected, setSelected] = useState<AgentTaskResult | null>(latestTask);
  const [loading, setLoading] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/agent/tasks');
      if (res.ok) {
        const data = await res.json();
        const list = (Array.isArray(data.tasks) ? data.tasks : []) as AgentTaskResult[];
        setTasks(list);
        if (!selected && list.length > 0) {
          setSelected(list[0]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selected]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (latestTask) {
      setSelected(latestTask);
    }
  }, [latestTask]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Agent Activity Monitor
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Inspect genuine backend stage transitions, query plans, SQL validation, and execution diagnostics
          </p>
        </div>
        <button
          type="button"
          onClick={loadTasks}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Traces
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-[#d2d6de] bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-[#161e26]">
          <h2 className="mb-3 text-xs font-semibold text-slate-900 dark:text-white">
            Recent Executions
          </h2>
          {tasks.length === 0 && !selected ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No agent executions recorded in this server session yet.
            </div>
          ) : (
            <div className="space-y-2">
              {(tasks.length > 0 ? tasks : selected ? [selected] : []).map((t) => {
                const isSelected = selected?.taskId === t.taskId;
                return (
                  <button
                    key={t.taskId}
                    type="button"
                    onClick={() => setSelected(t)}
                    className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                      isSelected
                        ? 'border-[#3c8dbc] bg-[#3c8dbc]/10 dark:bg-[#3c8dbc]/15'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                      {t.question}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span>{t.intentType}</span>
                      <span>
                        {t.status} · {t.totalDurationMs ?? 0}ms
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-5 lg:col-span-8">
          <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
            <AgentTimeline task={selected} />
          </div>

          {selected && selected.planSteps.length > 0 && (
            <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Structured Query Plan
              </h3>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs text-slate-600 dark:text-slate-300">
                {selected.planSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}

          {selected?.sql && <SqlHighlight sql={selected.sql} title="Generated & Validated SQL" />}
        </div>
      </div>
    </div>
  );
}
