import React, { useRef, useState } from 'react';
import { Database, Settings, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { NavPage } from '../types/api';

interface DbUnavailableStateProps {
  onNavigate: (page: NavPage) => void;
  onConnected?: () => void;
}

export function DbUnavailableState({ onNavigate, onConnected }: DbUnavailableStateProps) {
  const { dbStatus, apiFetch, refreshDbStatus } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const res = await apiFetch('/api/database/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buffer,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to connect SQLite file.');
      }
      await refreshDbStatus();
      onConnected?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-[#d2d6de] bg-white p-8 dark:border-slate-800 dark:bg-[#161e26]">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Authoritative SQLite Database Not Connected
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No fabricated data is shown. Connect university_intelligence.db to load live metrics and queries.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="font-medium text-slate-700 dark:text-slate-300">Configured Path (UNIVERSITY_DB_PATH)</div>
          <div className="mt-1 font-mono text-slate-600 break-all dark:text-slate-400">
            {dbStatus?.configuredPath || String.raw`C:\Users\Anuvid\Downloads\university_intelligence.db`}
          </div>
          {dbStatus?.error && (
            <p className="mt-2 text-rose-600 dark:text-rose-400">{dbStatus.error}</p>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <input
            ref={fileRef}
            type="file"
            accept=".db,.sqlite,.sqlite3"
            onChange={handleFileAttach}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3c8dbc] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#367fa9] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Inspecting SQLite file...' : 'Attach Read-Only university_intelligence.db'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Settings className="h-3.5 w-3.5" />
            Database Settings
          </button>
        </div>
      </div>
    </div>
  );
}
