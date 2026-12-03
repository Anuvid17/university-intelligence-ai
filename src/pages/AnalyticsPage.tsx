import React, { useCallback, useEffect, useState } from 'react';
import { Code2, Loader2, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DataTable } from '../components/DataTable';
import { DbUnavailableState } from '../components/DbUnavailableState';
import { DynamicChart } from '../components/DynamicChart';
import { MarkdownView } from '../components/MarkdownView';
import type { AgentTaskResult, ChartDataset, MetricItem, NavPage } from '../types/api';

interface AnalyticsPageProps {
  onNavigate: (page: NavPage) => void;
  onInspectSql: (sql: string) => void;
}

export function AnalyticsPage({ onNavigate, onInspectSql }: AnalyticsPageProps) {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [metrics, setMetrics] = useState<MetricItem[]>([]);
  const [charts, setCharts] = useState<ChartDataset[]>([]);

  const [customQuestion, setCustomQuestion] = useState('');
  const [runningCustom, setRunningCustom] = useState(false);
  const [customResult, setCustomResult] = useState<AgentTaskResult | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/analytics/overview');
      const data = await res.json();
      setConnected(Boolean(data.connected));
      setMetrics(Array.isArray(data.metrics) ? data.metrics : []);
      setCharts(Array.isArray(data.charts) ? data.charts : []);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const runCustomAnalytics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customQuestion.trim() || runningCustom) return;
    setRunningCustom(true);
    try {
      const res = await apiFetch('/api/analytics/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: customQuestion.trim() }),
      });
      if (res.ok) {
        const data = (await res.json()) as AgentTaskResult;
        setCustomResult(data);
      }
    } finally {
      setRunningCustom(false);
    }
  };

  if (!loading && !connected) {
    return <DbUnavailableState onNavigate={onNavigate} onConnected={loadAnalytics} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            University Analytics
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Department comparison, course performance, attendance, and fee collection derived from live SQL queries
          </p>
        </div>
        <button
          type="button"
          onClick={loadAnalytics}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recalculate
        </button>
      </div>

      {/* Interactive analytical query bar */}
      <form
        onSubmit={runCustomAnalytics}
        className="rounded-xl border border-[#d2d6de] bg-white p-4 dark:border-slate-800 dark:bg-[#161e26]"
      >
        <label className="mb-2 block text-xs font-semibold text-slate-900 dark:text-white">
          Run Ad-Hoc Analytical Query
        </label>
        <div className="flex flex-wrap gap-2.5 sm:flex-nowrap">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="e.g. Compare academic performance across departments or show top 10 students..."
              className="w-full rounded-lg border border-[#d2d6de] bg-[#f8fafc] py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={runningCustom || !customQuestion.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3c8dbc] px-4 py-2 text-xs font-semibold text-white hover:bg-[#367fa9] disabled:opacity-40"
          >
            {runningCustom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Generate Analysis
          </button>
        </div>
      </form>

      {customResult && (
        <div className="space-y-4 rounded-xl border border-[#3c8dbc]/45 bg-white p-5 dark:bg-[#161e26]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Analytical Result: {customResult.question}
              </h2>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {customResult.execution?.rowCount ?? 0} rows · {customResult.totalDurationMs ?? 0}ms
              </p>
            </div>
            {customResult.sql && (
              <button
                type="button"
                onClick={() => onInspectSql(customResult.sql!)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Code2 className="h-3.5 w-3.5" />
                Inspect SQL
              </button>
            )}
          </div>
          <MarkdownView content={customResult.answerMarkdown} />
          {customResult.chart && (
            <DynamicChart
              chartType={customResult.chart.type}
              data={customResult.chart.data}
              xKey={customResult.chart.xKey}
              yKeys={customResult.chart.yKeys}
            />
          )}
          {customResult.execution && customResult.execution.rows.length > 0 && (
            <DataTable
              columns={customResult.execution.columns}
              rows={customResult.execution.rows}
              pageSize={10}
            />
          )}
        </div>
      )}

      {/* Summary strip */}
      {metrics.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-[#d2d6de] border-t-2 border-t-[#3c8dbc] bg-white p-4 dark:border-slate-800 dark:border-t-[#3c8dbc] dark:bg-[#161e26]"
            >
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {m.label}
              </div>
              <div className="mt-1.5 text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                {m.available && m.value !== null
                  ? m.unit === 'INR'
                    ? `₹${Number(m.value).toLocaleString('en-IN')}`
                    : m.unit === '%'
                      ? `${Number(m.value).toFixed(1)}%`
                      : Number(m.value).toLocaleString()
                  : 'Unavailable'}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Charts grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {charts.map((chart) => (
          <div
            key={chart.id}
            className="rounded-xl border border-[#d2d6de] border-t-2 border-t-[#3c8dbc] bg-white p-5 dark:border-slate-800 dark:border-t-[#3c8dbc] dark:bg-[#161e26]"
          >
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {chart.title}
                </h2>
                {chart.subtitle && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {chart.subtitle}
                  </p>
                )}
              </div>
              {chart.sql && (
                <button
                  type="button"
                  onClick={() => onInspectSql(chart.sql!)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Code2 className="h-3 w-3" />
                  SQL
                </button>
              )}
            </div>
            {chart.available ? (
              <DynamicChart
                chartType={chart.chartType}
                data={chart.data}
                xKey={chart.xKey}
                yKeys={chart.yKeys}
              />
            ) : (
              <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {chart.reason || 'Schema columns unavailable for this visualization.'}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
