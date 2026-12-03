import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const EXPECTED_TABLES = [
  'students',
  'courses',
  'enrollments',
  'attendance',
  'assessments',
  'fee_payments',
];

export function SettingsPage() {
  const { user, dbStatus, refreshDbStatus, apiFetch } = useAuth();
  const { theme, setTheme } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRefresh = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/database/refresh-schema', { method: 'POST' });
      const status = await refreshDbStatus();
      setFeedback({
        type: status?.connected ? 'ok' : 'err',
        text: status?.connected
          ? `Connected to ${status.databasePath} (${status.totalRecords.toLocaleString()} records).`
          : status?.error || 'Database unavailable.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setFeedback(null);
    try {
      const buffer = await file.arrayBuffer();
      const res = await apiFetch('/api/database/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buffer,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to inspect uploaded SQLite file.');
      await refreshDbStatus();
      setFeedback({
        type: 'ok',
        text: `Connected read-only preview database (${data.status?.totalRecords?.toLocaleString() ?? 0} total records).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDisconnectPreview = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/database/disconnect-preview', { method: 'POST' });
      await refreshDbStatus();
      setFeedback({ type: 'ok', text: 'Preview database attachment cleared.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          System Settings
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          SQLite read-only database configuration, schema inspection status, and display preferences
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border p-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Database status panel */}
      <div className="rounded-xl border border-[#d2d6de] bg-white p-6 dark:border-slate-800 dark:bg-[#161e26]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#3c8dbc]/12 text-[#3c8dbc] dark:text-[#6cb6e3]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Authoritative SQLite Database
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Strict read-only mode enforced on every query
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              Verify Connection
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="text-slate-500 dark:text-slate-400">Connection State</div>
            <div className="mt-1 flex items-center gap-2 font-semibold">
              {dbStatus?.connected ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Connected (Read-Only)
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-rose-500" />
                  <span className="text-rose-600 dark:text-rose-400">Disconnected</span>
                </>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="text-slate-500 dark:text-slate-400">Discovered Records</div>
            <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {(dbStatus?.totalRecords ?? 0).toLocaleString()}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            Configured Path (UNIVERSITY_DB_PATH)
          </div>
          <div className="mt-1 font-mono text-slate-600 break-all dark:text-slate-400">
            {dbStatus?.configuredPath || String.raw`C:\Users\Anuvid\Downloads\university_intelligence.db`}
          </div>
          {dbStatus?.connected && dbStatus.databasePath !== dbStatus.configuredPath && (
            <div className="mt-2 font-mono text-[11px] text-[#3c8dbc] break-all dark:text-[#6cb6e3]">
              Active Preview File: {dbStatus.databasePath}
            </div>
          )}
        </div>

        {/* 6 Core Tables status */}
        <div className="mt-4">
          <div className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            Expected University Tables
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {EXPECTED_TABLES.map((t) => {
              const present = dbStatus?.tablesFound.includes(t);
              return (
                <div
                  key={t}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs dark:border-slate-800"
                >
                  <span className="text-slate-800 dark:text-slate-200">{t}</span>
                  <span
                    className={
                      present
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400'
                    }
                  >
                    {present ? 'Found' : 'Missing'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Preview SQLite attach control */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Attach a read-only copy of <span className="font-mono">university_intelligence.db</span> for cloud preview without altering the source file.
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              onChange={handleUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3c8dbc] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#367fa9] disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" />
              Attach .db File
            </button>
            {dbStatus?.connected && dbStatus.databasePath.includes('uploaded_university_intelligence.db') && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnectPreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Detach Preview
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Appearance & Account */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Appearance</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Switch between AUERP light workspace and dark slate themes.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-[#ecf0f5] p-1 dark:bg-[#0f1419]">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                theme === 'light'
                  ? 'bg-[#3c8dbc] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Light Mode
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                theme === 'dark'
                  ? 'bg-[#3c8dbc] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Dark Slate
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#d2d6de] bg-white p-5 dark:border-slate-800 dark:bg-[#161e26]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#3c8dbc]" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Authenticated Profile
            </h2>
          </div>
          <div className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Name</span>
              <span className="font-medium text-slate-900 dark:text-white">{user?.fullName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Email</span>
              <span className="font-mono text-slate-900 dark:text-white">{user?.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Role</span>
              <span className="font-medium text-slate-900 dark:text-white">{user?.role}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
