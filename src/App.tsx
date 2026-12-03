/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './layouts/AppShell';
import { AgentActivityPage } from './pages/AgentActivityPage';
import { AiWorkspacePage } from './pages/AiWorkspacePage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { QueryHistoryPage } from './pages/QueryHistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { SqlExplorerPage } from './pages/SqlExplorerPage';
import type { AgentTaskResult, NavPage } from './types/api';

function MainRouter() {
  const { user, loading } = useAuth();
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [pendingSql, setPendingSql] = useState<string | null>(null);
  const [restoredTask, setRestoredTask] = useState<AgentTaskResult | null>(null);
  const [latestTask, setLatestTask] = useState<AgentTaskResult | null>(null);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#ecf0f5] text-slate-600 dark:bg-[#0f1419] dark:text-slate-300">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-[#3c8dbc]" />
          <span>Loading UNIVERSITY INTELLIGENCE AI...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const handleLaunchPrompt = (prompt: string) => {
    setPendingPrompt(prompt);
    setActivePage('workspace');
  };

  const handleInspectSql = (sql: string) => {
    setPendingSql(sql);
    setActivePage('sql');
  };

  const handleOpenTask = (task: AgentTaskResult) => {
    setRestoredTask(task);
    setLatestTask(task);
    setActivePage('workspace');
  };

  return (
    <AppShell activePage={activePage} onNavigate={setActivePage}>
      <AnimatePresence mode="wait">
        <motion.div
          key={activePage}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          {activePage === 'dashboard' && (
            <DashboardPage
              onNavigate={setActivePage}
              onLaunchPrompt={handleLaunchPrompt}
              onInspectSql={handleInspectSql}
            />
          )}
          {activePage === 'workspace' && (
            <AiWorkspacePage
              initialPrompt={pendingPrompt}
              onConsumeInitialPrompt={() => setPendingPrompt(null)}
              restoredTask={restoredTask}
              onConsumeRestoredTask={() => setRestoredTask(null)}
              onInspectSql={handleInspectSql}
              onLatestTaskUpdate={setLatestTask}
            />
          )}
          {activePage === 'analytics' && (
            <AnalyticsPage onNavigate={setActivePage} onInspectSql={handleInspectSql} />
          )}
          {activePage === 'activity' && <AgentActivityPage latestTask={latestTask} />}
          {activePage === 'sql' && (
            <SqlExplorerPage
              initialSql={pendingSql}
              onConsumeInitialSql={() => setPendingSql(null)}
              onNavigate={setActivePage}
            />
          )}
          {activePage === 'history' && (
            <QueryHistoryPage onOpenTask={handleOpenTask} onInspectSql={handleInspectSql} />
          )}
          {activePage === 'settings' && <SettingsPage />}
        </motion.div>
      </AnimatePresence>
    </AppShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}
