import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { NavPage } from '../types/api';

interface AppShellProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'workspace', label: 'AI Workspace', icon: MessageSquareText },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'activity', label: 'Agent Activity', icon: Activity },
  { id: 'sql', label: 'SQL Explorer', icon: Code2 },
  { id: 'history', label: 'Query History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({ activePage, onNavigate, children }: AppShellProps) {
  const { user, logout, dbStatus } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const activeLabel = NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';

  const alerts: Array<{ title: string; detail: string; actionPage: NavPage }> = [];
  if (dbStatus && !dbStatus.connected) {
    alerts.push({
      title: 'SQLite database disconnected',
      detail: dbStatus.error || 'Connect university_intelligence.db in Settings.',
      actionPage: 'settings',
    });
  } else if (dbStatus && dbStatus.missingTables.length > 0) {
    alerts.push({
      title: 'Missing expected schema tables',
      detail: `Missing: ${dbStatus.missingTables.join(', ')}`,
      actionPage: 'settings',
    });
  } else if (dbStatus?.connected) {
    alerts.push({
      title: 'Read-only SQLite connected',
      detail: `${dbStatus.tablesFound.length} tables · ${dbStatus.totalRecords.toLocaleString()} records verified`,
      actionPage: 'sql',
    });
  }

  return (
    <div className="flex min-h-screen bg-[#ecf0f5] text-slate-900 dark:bg-[#0f1419] dark:text-slate-100">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-[#222d32] text-[#b8c7ce] transition-all duration-200 lg:static ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${collapsed ? 'w-[68px]' : 'w-60'}`}
      >
        <div className="flex h-14 items-center justify-between border-b border-r border-[#eae4ff] bg-[#f8f6ff] px-3.5 text-[#222d32] dark:border-[#2e2845] dark:bg-[#1c1829] dark:text-slate-100">
          {!collapsed && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="truncate text-left text-xs font-bold tracking-tight text-[#222d32] dark:text-white"
            >
              UNIVERSITY INTELLIGENCE AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-md p-1.5 text-[#4a4166] hover:bg-[#ede7ff] hover:text-[#222d32] dark:text-white/85 dark:hover:bg-white/15 dark:hover:text-white lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-md p-1.5 text-[#4a4166] hover:bg-[#ede7ff] dark:text-white/85 dark:hover:bg-white/15 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 border-r border-[#1a2226] p-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  setMobileOpen(false);
                }}
                title={collapsed ? item.label : undefined}
                className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-[#b8c7ce] hover:bg-[#1e282c] hover:text-white'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavRail"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 -z-0 rounded-lg bg-[#3c8dbc]"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4 shrink-0" />
                {!collapsed && <span className="relative z-10">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-r border-[#2c3b41] p-3">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className={`flex w-full items-center gap-2.5 rounded-lg border border-[#2c3b41] bg-[#1a2226] px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#1e282c] ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <Database
              className={`h-4 w-4 shrink-0 ${
                dbStatus?.connected ? 'text-[#00a65a]' : 'text-[#f39c12]'
              }`}
            />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-white">
                  {dbStatus?.connected ? 'SQLite Read-Only' : 'DB Disconnected'}
                </div>
                <div className="truncate text-[11px] text-[#8aa4af] tabular-nums">
                  {dbStatus?.connected
                    ? `${dbStatus.tablesFound.length} tables · ${dbStatus.totalRecords.toLocaleString()} rows`
                    : 'Configure in Settings'}
                </div>
              </div>
            )}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#eae4ff] bg-[#f8f6ff] px-4 text-[#222d32] dark:border-[#2e2845] dark:bg-[#1c1829] dark:text-slate-100 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-1.5 text-[#3c3457] hover:bg-[#ede7ff] dark:text-white dark:hover:bg-white/15 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-xs text-[#5b527a] dark:text-slate-300">
              <span className="hidden font-semibold text-[#222d32] dark:text-white sm:inline">
                Alliance University
              </span>
              <span className="hidden text-[#a296c4] dark:text-slate-500 sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-medium text-[#3c3457] dark:text-slate-200">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="System notifications"
                className="relative rounded-lg border border-[#e3daff] bg-white/85 p-2 text-[#3c3457] transition-colors hover:bg-[#efeaff] dark:border-[#393254] dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
              >
                <Bell className="h-4 w-4" />
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[#d2d6de] bg-white p-3 text-slate-900 shadow-lg dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-100">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white">
                    <span>System Status</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      Close
                    </button>
                  </div>
                  <div className="space-y-2">
                    {alerts.map((a, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          onNavigate(a.actionPage);
                          setNotifOpen(false);
                        }}
                        className="block w-full rounded-lg border border-slate-200 p-2.5 text-left text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                      >
                        <div className="font-medium text-slate-900 dark:text-slate-100">{a.title}</div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400">{a.detail}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="rounded-lg border border-[#e3daff] bg-white/85 p-2 text-[#3c3457] transition-colors hover:bg-[#efeaff] dark:border-[#393254] dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="hidden h-5 w-px bg-[#dfd6fe] dark:bg-white/20 sm:block" />

            <div className="flex items-center gap-2.5">
              <div className="hidden text-right sm:block">
                <div className="text-xs font-semibold text-[#222d32] dark:text-white">
                  {user?.fullName}
                </div>
                <div className="text-[11px] text-[#5e547a] dark:text-slate-300">{user?.role}</div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e3daff] bg-white/85 px-3 py-1.5 text-xs font-medium text-[#2d2640] transition-colors hover:bg-[#efeaff] dark:border-[#393254] dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
