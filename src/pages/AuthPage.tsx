import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const ALLIANCE_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@alliance\.edu\.in$/i;

function computePasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: 'Enter password', color: 'bg-slate-200 dark:bg-slate-800' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 2) return { score, label: 'Weak', color: 'bg-[#a61c24]' };
  if (score === 3) return { score, label: 'Moderate', color: 'bg-amber-500' };
  if (score === 4) return { score, label: 'Strong', color: 'bg-emerald-600' };
  return { score, label: 'Very Strong', color: 'bg-[#3c8dbc]' };
}

export function AuthPage() {
  const { login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'signup'>('login');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const strength = useMemo(() => computePasswordStrength(password), [password]);
  const isAllianceEmail = useMemo(() => ALLIANCE_EMAIL_REGEX.test(email.trim()), [email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid institutional email address.');
      return;
    }

    if (mode === 'login') {
      if (!password) {
        setError('Please enter your password.');
        return;
      }
      setSubmitting(true);
      try {
        await login(email.trim(), password, rememberMe);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Strict @alliance.edu.in domain validation for Sign-Up
    if (!ALLIANCE_EMAIL_REGEX.test(email.trim())) {
      setError('Sign-up is restricted to official @alliance.edu.in email addresses only.');
      return;
    }

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (
      password.length < 8 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      setError('Password must be 8+ characters with uppercase, lowercase, and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await register(fullName.trim(), email.trim(), password);
      setSuccessMsg('Alliance account verified and created. Entering workspace...');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#ecf0f5] text-slate-900 dark:bg-[#0f1419] dark:text-slate-100">
      <div className="grid min-h-screen lg:grid-cols-12 lg:items-stretch">
        {/* Left institutional campus showcase column */}
        <div className="relative hidden overflow-hidden bg-[#222d32] lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
          <img
            src="/assets/alliance_central_campus.png"
            alt="Alliance University Central Campus, Bengaluru"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151c20]/95 via-[#1c262b]/35 via-45% to-transparent" />

          <div className="relative z-10 flex items-center justify-between bg-transparent px-10 py-6">
            <div className="text-xs font-bold tracking-wider text-[#162026] uppercase drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)]">
              Alliance University · YANTRIX 2026
            </div>
            <div className="text-[11px] font-bold tracking-wide text-[#991b1b] uppercase drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)]">
              NAAC A+ Accredited
            </div>
          </div>

          <div className="relative z-10 max-w-xl p-10">
            <div className="mb-3 h-1 w-14 rounded-full bg-[#a61c24]" />
            <motion.h1
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="text-3xl font-bold tracking-tight text-white [text-wrap:balance]"
            >
              UNIVERSITY INTELLIGENCE AI
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.06 }}
              className="mt-2 text-base font-medium text-[#b8d8eb]"
            >
              Ask. Investigate. Understand. Decide.
            </motion.p>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.12 }}
              className="mt-3 text-sm leading-relaxed text-slate-200"
            >
              Autonomous relational investigation across student enrollments, attendance,
              assessments, and fee ledgers with strictly validated read-only SQL execution.
            </motion.p>
            <div className="mt-7 grid grid-cols-3 gap-4 border-t border-white/20 pt-5 text-xs text-slate-200">
              <div>
                <div className="font-semibold text-white">6 Core Tables</div>
                <div className="mt-0.5 text-slate-300">Dynamic schema discovery</div>
              </div>
              <div>
                <div className="font-semibold text-white">10-Stage Agent</div>
                <div className="mt-0.5 text-slate-300">Transparent live trace</div>
              </div>
              <div>
                <div className="font-semibold text-white">Read-Only SQL</div>
                <div className="mt-0.5 text-slate-300">Zero database mutation</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right authentication form column */}
        <div className="flex flex-col justify-between bg-[#ecf0f5] px-6 py-8 sm:px-12 lg:col-span-6 lg:px-16 dark:bg-[#0f1419]">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold tracking-tight text-[#222d32] lg:hidden dark:text-white">
              UNIVERSITY INTELLIGENCE AI
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              className="ml-auto rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
            </button>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28 }}
            className="mx-auto my-auto w-full max-w-md rounded-xl border border-[#d2d6de] bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-[#161e26]"
          >
            <div className="mb-6">
              <div className="mb-1 text-[11px] font-semibold tracking-wider text-[#a61c24] uppercase dark:text-[#e26d74]">
                Alliance University Portal
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-[#222d32] dark:text-white">
                {mode === 'login' ? 'Sign in to workspace' : 'Create Alliance account'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                {mode === 'login'
                  ? 'Access 3D analytics, autonomous agent queries, and SQL explorer.'
                  : 'Sign up requires an official @alliance.edu.in email address.'}
              </p>
            </div>

            <div className="relative mb-6 grid grid-cols-2 gap-1 rounded-lg bg-[#ecf0f5] p-1 dark:bg-[#0f1419]">
              {(['login', 'signup'] as const).map((tab) => {
                const active = mode === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setMode(tab);
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className={`relative z-10 rounded-md py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="authTabPill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-md bg-[#3c8dbc] shadow-sm"
                      />
                    )}
                    {tab === 'login' ? 'Sign In' : 'Create Account'}
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              {error && (
                <motion.div
                  key="auth-error"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </motion.div>
              )}

              {successMsg && (
                <motion.div
                  key="auth-success"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{successMsg}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <form onSubmit={handleSubmit} className="space-y-4">
              <AnimatePresence initial={false}>
                {mode === 'signup' && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Dr. Ananya Rao"
                        className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Institutional Email</span>
                  {mode === 'signup' && (
                    <span className="font-mono text-[11px] text-[#3c8dbc] dark:text-[#6cb6e3]">
                      @alliance.edu.in only
                    </span>
                  )}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      mode === 'signup' ? 'name@alliance.edu.in' : 'analyst@alliance.edu.in'
                    }
                    className={`w-full rounded-lg border bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-[#0f1419] dark:text-white ${
                      mode === 'signup' && email.trim().length > 0 && !isAllianceEmail
                        ? 'border-rose-500/70 focus:border-rose-500'
                        : 'border-slate-200 focus:border-[#3c8dbc] dark:border-slate-700'
                    }`}
                  />
                </div>
                {mode === 'signup' && email.trim().length > 0 && (
                  <p
                    className={`mt-1.5 text-[11px] ${
                      isAllianceEmail
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isAllianceEmail
                      ? 'Verified @alliance.edu.in institutional domain'
                      : 'Only @alliance.edu.in email addresses are permitted for registration'}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-10 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {mode === 'signup' && password.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((step) => (
                        <div
                          key={step}
                          className={`h-1 rounded-full transition-colors ${
                            step <= strength.score ? strength.color : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Strength: {strength.label}</span>
                      <span>8+ chars, A-Z, a-z, 0-9</span>
                    </div>
                  </div>
                )}
              </div>

              <AnimatePresence initial={false}>
                {mode === 'signup' && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-10 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((s) => !s)}
                        aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {mode === 'login' && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#3c8dbc]"
                  />
                  Remember me securely for 7 days
                </label>
              )}

              <motion.button
                type="submit"
                disabled={submitting}
                whileTap={{ scale: 0.99 }}
                className="w-full rounded-lg bg-[#3c8dbc] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#367fa9] disabled:opacity-50"
              >
                {submitting
                  ? mode === 'login'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Alliance Account'}
              </motion.button>
            </form>
          </motion.div>

          <div className="text-center text-xs text-slate-400">
            Alliance University · YANTRIX 2026 Autonomous University Intelligence System
          </div>
        </div>
      </div>
    </div>
  );
}
