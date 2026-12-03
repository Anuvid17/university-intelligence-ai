import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AgentTimeline } from '../components/AgentTimeline';
import { DataTable } from '../components/DataTable';
import { DynamicChart } from '../components/DynamicChart';
import { MarkdownView } from '../components/MarkdownView';
import { SqlHighlight } from '../components/SqlHighlight';
import type { AgentTaskResult } from '../types/api';

const SUGGESTED_PROMPTS = [
  'Give me an overview of the university.',
  'Show students with attendance below 75%.',
  'Which departments have the highest enrollment?',
  'Identify students with outstanding fees.',
  'Compare average marks across courses.',
  'Find students with both low attendance and poor academic performance.',
];

interface ChatTurn {
  id: string;
  question: string;
  task: AgentTaskResult | null;
  error?: string;
}

interface AiWorkspacePageProps {
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  restoredTask?: AgentTaskResult | null;
  onConsumeRestoredTask?: () => void;
  onInspectSql: (sql: string) => void;
  onLatestTaskUpdate?: (task: AgentTaskResult) => void;
}

export function AiWorkspacePage({
  initialPrompt,
  onConsumeInitialPrompt,
  restoredTask,
  onConsumeRestoredTask,
  onInspectSql,
  onLatestTaskUpdate,
}: AiWorkspacePageProps) {
  const { apiFetch } = useAuth();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [activeTask, setActiveTask] = useState<AgentTaskResult | null>(null);
  const [expandedSqlIds, setExpandedSqlIds] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (restoredTask) {
      setTurns([
        {
          id: restoredTask.taskId,
          question: restoredTask.question,
          task: restoredTask,
        },
      ]);
      setActiveTask(restoredTask);
      onConsumeRestoredTask?.();
    }
  }, [restoredTask, onConsumeRestoredTask]);

  const submitQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || running) return;

    setInput('');
    setRunning(true);

    const taskId = crypto.randomUUID();
    const turnId = taskId;

    const history = turns
      .filter((t) => t.task && t.task.status === 'completed')
      .map((t) => ({
        question: t.question,
        sql: t.task?.sql ?? null,
        answerSummary: t.task?.answerMarkdown?.slice(0, 260) ?? '',
      }));

    setTurns((prev) => [...prev, { id: turnId, question, task: null }]);

    const abortController = new AbortController();

    // Open SSE stream for real-time 10-stage backend execution updates
    const streamPromise = (async () => {
      try {
        const streamRes = await apiFetch(`/api/agent/activity/${taskId}?stream=true`, {
          headers: { Accept: 'text/event-stream' },
          signal: abortController.signal,
        });
        if (!streamRes.ok || !streamRes.body) return;

        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const snapshot = JSON.parse(line.slice(6)) as AgentTaskResult;
              setActiveTask(snapshot);
              onLatestTaskUpdate?.(snapshot);
            } catch {
              // ignore malformed partial frame
            }
          }
        }
      } catch {
        // Stream closed or aborted
      }
    })();

    try {
      const endpoint = history.length > 0 ? '/api/agent/follow-up' : '/api/agent/query';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history, taskId }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.detail || 'Agent execution failed.');
      }

      const finalTask = data as AgentTaskResult;
      setActiveTask(finalTask);
      onLatestTaskUpdate?.(finalTask);
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, task: finalTask } : t))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete query.';
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t))
      );
    } finally {
      abortController.abort();
      await streamPromise;
      setRunning(false);
    }
  };

  useEffect(() => {
    if (initialPrompt && !running) {
      const promptToRun = initialPrompt;
      onConsumeInitialPrompt?.();
      submitQuestion(promptToRun);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, running]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuestion(input);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Main conversation workspace */}
      <div className="flex min-h-[calc(100vh-8.5rem)] flex-col rounded-xl border border-[#d2d6de] bg-white lg:col-span-8 dark:border-slate-800 dark:bg-[#161e26]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-white">
              Autonomous Query Workspace
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Natural language investigation with live SQL generation and follow-up context
            </p>
          </div>
          {turns.length > 0 && (
            <button
              type="button"
              disabled={running}
              onClick={() => {
                setTurns([]);
                setActiveTask(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Conversation
            </button>
          )}
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {turns.length === 0 ? (
            <div className="mx-auto max-w-2xl py-8">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Ask anything about Alliance University data
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                The agent inspects the live SQLite schema, plans multi-table joins, validates read-only
                SQL, and analyzes returned records.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((prompt, idx) => (
                  <motion.button
                    key={prompt}
                    type="button"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: idx * 0.04 }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() => submitQuestion(prompt)}
                    className="rounded-lg border border-[#d2d6de] bg-[#f8fafc] p-3.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-[#3c8dbc]/60 hover:bg-[#3c8dbc]/5 dark:border-slate-800 dark:bg-[#0f1419] dark:text-slate-200 dark:hover:bg-[#3c8dbc]/10"
                  >
                    {prompt}
                  </motion.button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((turn) => {
              const sqlExpanded = Boolean(expandedSqlIds[turn.id]);
              return (
                <motion.div
                  key={turn.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-4"
                >
                  {/* User question bubble */}
                  <div className="flex justify-end">
                    <div className="max-w-2xl rounded-xl bg-[#3c8dbc] px-4 py-2.5 text-sm font-medium text-white">
                      {turn.question}
                    </div>
                  </div>

                  {/* Agent response */}
                  {!turn.task && !turn.error && (
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#d2d6de] bg-[#f8fafc] p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0f1419] dark:text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin text-[#3c8dbc]" />
                      <span>Agent is investigating schema, generating SQL, and analyzing records...</span>
                    </div>
                  )}

                  {turn.error && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
                      {turn.error}
                    </div>
                  )}

                  {turn.task && (
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-900/40">
                      {turn.task.resolvedQuestion &&
                        turn.task.resolvedQuestion.toLowerCase() !== turn.question.toLowerCase() && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Context resolved: <span className="font-medium">{turn.task.resolvedQuestion}</span>
                          </div>
                        )}

                      <MarkdownView content={turn.task.answerMarkdown} />

                      {turn.task.keyMetrics.length > 0 && (
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {turn.task.keyMetrics.map((km, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-[#d2d6de] bg-white p-3 dark:border-slate-800 dark:bg-[#161e26]"
                            >
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {km.label}
                              </div>
                              <div className="mt-1 text-base font-bold text-slate-900 tabular-nums dark:text-white">
                                {km.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {turn.task.chart && (
                        <div className="rounded-lg border border-[#d2d6de] bg-white p-4 dark:border-slate-800 dark:bg-[#161e26]">
                          <div className="mb-3 text-xs font-semibold text-slate-900 dark:text-white">
                            {turn.task.chart.title}
                          </div>
                          <DynamicChart
                            chartType={turn.task.chart.type}
                            data={turn.task.chart.data}
                            xKey={turn.task.chart.xKey}
                            yKeys={turn.task.chart.yKeys}
                            height={240}
                          />
                        </div>
                      )}

                      {turn.task.execution && turn.task.execution.rows.length > 0 && (
                        <div className="rounded-lg border border-[#d2d6de] bg-white p-4 dark:border-slate-800 dark:bg-[#161e26]">
                          <div className="mb-3 flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              Retrieved Records
                            </span>
                            <span className="text-slate-500 tabular-nums dark:text-slate-400">
                              {turn.task.execution.rowCount} rows · {turn.task.execution.executionTimeMs}ms
                            </span>
                          </div>
                          <DataTable
                            columns={turn.task.execution.columns}
                            rows={turn.task.execution.rows}
                            pageSize={8}
                          />
                        </div>
                      )}

                      {turn.task.sql && (
                        <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSqlIds((prev) => ({ ...prev, [turn.id]: !sqlExpanded }))
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                            >
                              {sqlExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                              {sqlExpanded ? 'Hide Executed SQL' : 'Inspect Executed SQL'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onInspectSql(turn.task!.sql!)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#3c8dbc] hover:text-[#367fa9] dark:text-[#6cb6e3]"
                            >
                              <Code2 className="h-3.5 w-3.5" />
                              Open in SQL Explorer
                            </button>
                          </div>
                          {sqlExpanded && (
                            <div className="mt-3">
                              <SqlHighlight sql={turn.task.sql} title="Executed Read-Only SQL" />
                            </div>
                          )}
                        </div>
                      )}

                      {turn.task.followUpSuggestions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Follow-up:
                          </span>
                          {turn.task.followUpSuggestions.map((s) => (
                            <button
                              key={s}
                              type="button"
                              disabled={running}
                              onClick={() => submitQuestion(s)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 transition-colors hover:border-[#3c8dbc]/60 hover:text-[#3c8dbc] disabled:opacity-40 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-300 dark:hover:text-[#6cb6e3]"
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Bottom input bar */}
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="flex items-end gap-2.5">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={running}
              placeholder={
                turns.length > 0
                  ? 'Ask a follow-up question (e.g. "Show only BCA students") — Press Enter to send'
                  : 'Ask a natural language question about students, courses, attendance, marks, or fees...'
              }
              className="flex-1 resize-none rounded-lg border border-[#d2d6de] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
            />
            <button
              type="button"
              disabled={running || !input.trim()}
              onClick={() => submitQuestion(input)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#3c8dbc] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#367fa9] disabled:opacity-40"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send
            </button>
          </div>
        </div>
      </div>

      {/* Right-hand live agent activity rail */}
      <div className="rounded-xl border border-[#d2d6de] bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-[#161e26]">
        <AgentTimeline task={activeTask} compact />
      </div>
    </div>
  );
}
