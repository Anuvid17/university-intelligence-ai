import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Code2,
  MessageSquareText,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DbUnavailableState } from '../components/DbUnavailableState';
import { DynamicChart } from '../components/DynamicChart';
import { ThreeCampusPrism } from '../components/ThreeCampusPrism';
import type { ChartDataset, MetricItem, NavPage, QueryHistoryRecord } from '../types/api';

interface DashboardPageProps {
  onNavigate: (page: NavPage) => void;
  onLaunchPrompt: (prompt: string) => void;
  onInspectSql: (sql: string) => void;
}

const QUICK_PROMPTS = [
  'Give me an overview of university performance.',
  'How many students are enrolled in each department?',
  'Which students have attendance below 75%?',
  'Show students who have pending fee payments.',
];

export function DashboardPage({ onNavigate, onLaunchPrompt, onInspectSql }: DashboardPageProps) {
  const { user, apiFetch, refreshDbStatus } = useAuth();
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [metrics, setMetrics] = useState<MetricItem[]>([]);
  const [charts, setCharts] = useState<ChartDataset[]>([]);
  const [history, setHistory] = useState<QueryHistoryRecord[]>([]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      await refreshDbStatus();
      const [ovRes, deptRes, attRes, acadRes, feeRes, histRes] = await Promise.all([
        apiFetch('/api/dashboard/overview'),
        apiFetch('/api/dashboard/departments'),
        apiFetch('/api/dashboard/attendance'),
        apiFetch('/api/dashboard/academics'),
        apiFetch('/api/dashboard/fees'),
        apiFetch('/api/agent/history'),
      ]);

      const ov = await ovRes.json();
      setConnected(Boolean(ov.connected));
      setMetrics(Array.isArray(ov.metrics) ? ov.metrics : []);

      const nextCharts: ChartDataset[] = [];
      if (deptRes.ok) {
        const d = await deptRes.json();
        if (Array.isArray(d.charts)) nextCharts.push(...d.charts);
      }
      if (attRes.ok) {
        const a = await attRes.json();
        if (a && a.id) nextCharts.push(a);
      }
      if (acadRes.ok) {
        const ac = await acadRes.json();
        if (Array.isArray(ac.charts)) nextCharts.push(...ac.charts);
      }
      if (feeRes.ok) {
        const f = await feeRes.json();
        if (f && f.id) nextCharts.push(f);
      }
      setCharts(nextCharts);

      if (histRes.ok) {
        const h = await histRes.json();
        setHistory(Array.isArray(h.history) ? h.history.slice(0, 5) : []);
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, refreshDbStatus]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const formatMetricValue = (m: MetricItem) => {
    if (!m.available || m.value === null || m.value === undefined) return 'Unavailable';
    const num = Number(m.value);
    if (!Number.isFinite(num)) return String(m.value);
    if (m.unit === '%') return `${num.toFixed(1)}%`;
    if (m.unit === 'INR') return `₹${num.toLocaleString('en-IN')}`;
    if (m.unit === 'pts') return `${num.toFixed(1)}`;
    return num.toLocaleString();
  };

  return (
    <div className="space-y-6">
      {/* Header & quick actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {user?.fullName.split(' ')[0]}
          </h1>
          <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            {' · '}
            {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Data
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('workspace')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3c8dbc] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#367fa9]"
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Ask AI Agent
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('sql')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Code2 className="h-3.5 w-3.5" />
            SQL Explorer
          </motion.button>
        </div>
      </div>

      {/* Interactive 3D University Intelligence Model Banner */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="grid grid-cols-1 overflow-hidden rounded-xl border border-[#2c3b41] bg-[#1a2226] text-white lg:grid-cols-12"
      >
        <div className="flex flex-col justify-between p-6 lg:col-span-5">
          <div>
            <div className="text-xs font-semibold tracking-wide text-[#6cb6e3] uppercase">
              3D Relational Architecture
            </div>
            <h2 className="mt-1.5 text-lg font-bold tracking-tight [text-wrap:balance]">
              Autonomous University Intelligence Core
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Inspect the 6 relational tables orbiting the core lattice. Every dashboard chart and
              agent output below renders interactive 3D figures directly from validated SQLite queries.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('workspace')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3c8dbc] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#367fa9]"
            >
              Launch Investigation
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              3D Analytics
            </button>
          </div>
        </div>
        <div className="h-[290px] lg:col-span-7 lg:h-[310px]">
          <ThreeCampusPrism compact />
        </div>
      </motion.div>

      {!loading && !connected ? (
        <DbUnavailableState onNavigate={onNavigate} onConnected={loadDashboard} />
      ) : (
        <>
          {/* KPI Grid with staggered motion */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {loading
              ? Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-24 animate-pulse rounded-xl border border-[#d2d6de] bg-white p-4 dark:border-slate-800 dark:bg-[#161e26]"
                  />
                ))
              : metrics.map((m, idx) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: idx * 0.04 }}
                    whileHover={{ y: -2 }}
                    className="rounded-xl border border-[#d2d6de] border-t-2 border-t-[#3c8dbc] bg-white p-4 transition-colors hover:border-[#3c8dbc]/60 dark:border-slate-800 dark:border-t-[#3c8dbc] dark:bg-[#161e26]"
                  >
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {m.label}
                    </div>
                    <div
                      className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
                        m.available
                          ? 'text-slate-900 dark:text-white'
                          : 'text-sm font-medium text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatMetricValue(m)}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {m.available ? m.subtitle : m.reason}
                    </div>
                  </motion.div>
                ))}
          </div>

          {/* Dynamic SQL-Driven 3D Charts */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {charts.map((chart, idx) => (
              <motion.div
                key={chart.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.05 }}
                className="rounded-xl border border-[#d2d6de] border-t-2 border-t-[#3c8dbc] bg-white p-5 dark:border-slate-800 dark:border-t-[#3c8dbc] dark:bg-[#161e26]"
              >
                <div className="mb-3 flex items-start justify-between gap-3">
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
                    {chart.reason || 'Required schema columns unavailable for this chart.'}
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </>
      )}

      {/* Quick Prompts & Recent Query History */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-[#d2d6de] bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#161e26]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Quick Investigations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#3c8dbc] hover:text-[#367fa9] dark:text-[#6cb6e3]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Analytics
            </button>
          </div>
          <div className="space-y-2">
            {QUICK_PROMPTS.map((q) => (
              <motion.button
                key={q}
                type="button"
                whileHover={{ x: 3 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => onLaunchPrompt(q)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-[#3c8dbc]/50 hover:bg-[#3c8dbc]/5 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-[#3c8dbc]/10"
              >
                <span>{q}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </motion.button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#d2d6de] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#161e26]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Query History
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#3c8dbc] hover:text-[#367fa9] dark:text-[#6cb6e3]"
            >
              View all
            </button>
          </div>

          {history.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No queries run yet. Ask the AI Agent to investigate the university database.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {history.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {item.question}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {new Date(item.createdAt).toLocaleString()} · {item.rowCount} rows · {item.executionTimeMs}ms
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLaunchPrompt(item.question)}
                    className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Re-run
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
