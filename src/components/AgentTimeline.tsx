import React from 'react';
import { AlertCircle, CheckCircle2, Circle, Loader2, SkipForward } from 'lucide-react';
import type { AgentStageEvent, AgentTaskResult } from '../types/api';

function StageIcon({ status }: { status: AgentStageEvent['status'] }) {
  if (status === 'completed') {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />;
  }
  if (status === 'running') {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#3c8dbc]" />;
  }
  if (status === 'failed') {
    return <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />;
  }
  if (status === 'skipped') {
    return <SkipForward className="h-4 w-4 shrink-0 text-slate-400" />;
  }
  return <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-700" />;
}

export function AgentTimeline({ task, compact = false }: { task: AgentTaskResult | null; compact?: boolean }) {
  if (!task) {
    return (
      <div className="rounded-xl border border-[#d2d6de] bg-white p-5 text-sm text-slate-500 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-400">
        Submit a question to observe live 10-stage autonomous agent execution.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Agent Execution Pipeline
          </h3>
          <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {task.status === 'running'
              ? 'Processing live backend stages'
              : task.status === 'completed'
                ? `Completed in ${task.totalDurationMs ?? 0}ms`
                : 'Execution halted with error'}
          </p>
        </div>
        <span
          className={`text-xs font-medium ${
            task.status === 'completed'
              ? 'text-emerald-600 dark:text-emerald-400'
              : task.status === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[#3c8dbc] dark:text-[#6cb6e3]'
          }`}
        >
          {task.status === 'completed' ? 'Completed' : task.status === 'error' ? 'Failed' : 'Running'}
        </span>
      </div>

      <ol className="space-y-2.5">
        {task.stages.map((stage) => (
          <li key={stage.key} className="flex items-start gap-2.5">
            <div className="mt-0.5">
              <StageIcon status={stage.status} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-medium ${
                    stage.status === 'pending'
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {stage.order}. {stage.label}
                </span>
                {stage.durationMs !== undefined && (
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {stage.durationMs}ms
                  </span>
                )}
              </div>
              {stage.detail && !compact && (
                <p className="mt-0.5 text-xs leading-snug text-slate-500 dark:text-slate-400">
                  {stage.detail}
                </p>
              )}
              {stage.detail && compact && stage.status !== 'pending' && (
                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400" title={stage.detail}>
                  {stage.detail}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      {task.tablesAccessed.length > 0 && (
        <div className="border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <div className="font-medium text-slate-700 dark:text-slate-300">Tables Accessed</div>
          <div className="mt-1 font-mono text-slate-500 dark:text-slate-400">
            {task.tablesAccessed.join(' · ')}
          </div>
        </div>
      )}

      {task.validation && (
        <div className="border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700 dark:text-slate-300">SQL Validation</span>
            <span
              className={
                task.validation.valid
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {task.validation.valid ? 'Read-Only Verified' : 'Rejected'}
            </span>
          </div>
          {task.execution && (
            <div className="mt-1 text-slate-500 tabular-nums dark:text-slate-400">
              {task.execution.rowCount} records retrieved · {task.execution.executionTimeMs}ms
            </div>
          )}
        </div>
      )}

      {task.recoveryAttempted && task.recoveryNote && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
          {task.recoveryNote}
        </div>
      )}
    </div>
  );
}
