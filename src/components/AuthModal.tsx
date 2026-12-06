'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  LogIn,
  LogOut,
  Mail,
  Lock,
  Loader2,
  ShieldCheck,
  Globe,
  Sparkles,
} from 'lucide-react';
import type { Language } from '@/types/arena';
import {
  type BrowserAuthUser,
  OAUTH_PROVIDERS,
  fetchAuthAvailability,
  getOAuthCookieUrl,
  type OAuthProvider,
  getPublicSupabaseConfig,
  signInWithEmailCookie,
  signOutCookieSession,
  signUpWithEmailCookie,
} from '@/lib/supabaseBrowserAuth';
import { trapDialogFocus } from '@/lib/focusTrap';
import { authErrorMessage, classifyAuthError, isTrustedAuthErrorCode } from '@/lib/authMessages';

interface AuthModalProps {
  open: boolean;
  lang: Language;
  user: BrowserAuthUser | null;
  /** Error raised outside the form, e.g. a failed OAuth redirect. */
  externalError?: string | null;
  /** True when /api/auth/session answered 503: sign-in itself is down. */
  unavailable?: boolean;
  /** True when the 503 says the server has no auth configuration at all. */
  notConfigured?: boolean;
  /**
   * 'modal' (default): dismissible dialog over the app.
   * 'page': the mandatory sign-in screen; opaque, cannot be closed.
   */
  variant?: 'modal' | 'page';
  onToggleLang?: () => void;
  onClose: () => void;
  onAuthChange: (user: BrowserAuthUser | null) => void;
}

function GoogleMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3a7.17 7.17 0 0 1-10.67-3.76H1.4v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.39 14.34a7.21 7.21 0 0 1 0-4.68v-3.1H1.4a12 12 0 0 0 0 10.88l3.99-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.18 15.24 0 12 0A12 12 0 0 0 1.4 6.56l3.99 3.1A7.16 7.16 0 0 1 12 4.75Z"
      />
    </svg>
  );
}

function GitHubMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .3a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61a3.18 3.18 0 0 0-1.34-1.76c-1.09-.75.08-.73.08-.73a2.52 2.52 0 0 1 1.84 1.24 2.55 2.55 0 0 0 3.49 1 2.56 2.56 0 0 1 .76-1.6c-2.67-.3-5.47-1.33-5.47-5.93a4.64 4.64 0 0 1 1.24-3.22 4.3 4.3 0 0 1 .12-3.18s1.01-.32 3.3 1.23a11.38 11.38 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23a4.3 4.3 0 0 1 .12 3.18 4.64 4.64 0 0 1 1.24 3.22c0 4.61-2.81 5.62-5.49 5.92a2.86 2.86 0 0 1 .82 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 .3Z" />
    </svg>
  );
}

export default function AuthModal({
  open,
  lang,
  user,
  externalError,
  unavailable = false,
  notConfigured = false,
  variant = 'modal',
  onToggleLang,
  onClose,
  onAuthChange,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Raw provider text is kept here; the visible string is derived below so the
  // interface language is never broken by an English provider message.
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // OAuth buttons to offer. Empty until the project's Auth settings answer,
  // so a provider that is switched off in Supabase is never clickable.
  const [oauthProviders, setOauthProviders] = useState<readonly OAuthProvider[]>([]);
  // `true` only when the server declares signups closed. `null` (unknown) keeps
  // the sign-up tab, because hiding a working path is worse than a dead tab.
  const [signupDisabled, setSignupDisabled] = useState<boolean>(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const emailId = useId();
  const passwordId = useId();
  const isPage = variant === 'page';

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    if (isPage) return; // mandatory sign-in gate: no Escape dismissal
    const onKey = (e: KeyboardEvent) =>
      trapDialogFocus(dialogRef.current, e, () => {
        if (user) onClose();
      });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [open, isPage, user, onClose]);

  const signedIn = Boolean(user);
  useEffect(() => {
    if (!open || signedIn) return;
    let cancelled = false;
    void fetchAuthAvailability().then(({ providers, signupDisabled: disabled }) => {
      if (cancelled) return;
      // Unknown (null): keep every button rather than hide a working one.
      setOauthProviders(providers ?? OAUTH_PROVIDERS);
      setSignupDisabled(disabled === true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, signedIn]);

  if (!open) return null;

  const { configured } = getPublicSupabaseConfig();

  // Order Google first when multiple real providers are enabled.
  const orderedProviders = [...oauthProviders].sort((a, b) =>
    a === 'google' ? -1 : b === 'google' ? 1 : 0
  );

  // A 503 means the service itself is down, which outranks any form-level error.
  // `error` comes from a caught exception in this component; `externalError`
  // comes from a URL. Only the local one may be echoed back: the URL value is
  // reduced to an allowlisted code upstream, and anything unrecognised here is
  // shown as fixed generic copy.
  const visibleError = unavailable
    ? authErrorMessage(notConfigured ? 'not-configured' : 'unavailable', lang)
    : error
      ? authErrorMessage(classifyAuthError(error), lang, error)
      : externalError
        ? authErrorMessage(
            isTrustedAuthErrorCode(externalError) ? classifyAuthError(externalError) : 'unknown',
            lang
          )
        : null;

  const retrySignInAvailability = () => {
    if (typeof window === 'undefined') return;
    // A full reload re-runs the session probe; cheaper and more honest than
    // faking a retry inside a dialog that cannot reach the server.
    window.location.reload();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'signin') {
        const nextUser = await signInWithEmailCookie(email.trim(), password);
        onAuthChange(nextUser);
        onClose();
      } else {
        const res = await signUpWithEmailCookie(email.trim(), password);
        if (res.user) {
          onAuthChange(res.user);
          onClose();
        } else if (res.confirmationRequired) {
          setNotice(
            lang === 'ar'
              ? 'تم إرسال رابط التأكيد إلى بريدك الإلكتروني.'
              : 'Confirmation link sent to your email.'
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    await signOutCookieSession();
    onAuthChange(null);
    setLoading(false);
    onClose();
  };

  const handleOAuth = (provider: OAuthProvider) => {
    if (typeof window === 'undefined') return;
    window.location.assign(getOAuthCookieUrl(provider));
  };

  const providerLabel = (provider: OAuthProvider) => {
    if (provider === 'google') {
      return lang === 'ar' ? 'المتابعة عبر Google' : 'Continue with Google';
    }
    return lang === 'ar' ? 'المتابعة عبر GitHub' : 'Continue with GitHub';
  };

  const pageHeading =
    mode === 'signup'
      ? lang === 'ar'
        ? 'إنشاء حساب'
        : 'Create your account'
      : signupDisabled
        ? lang === 'ar'
          ? 'تسجيل الدخول'
          : 'Sign in'
        : lang === 'ar'
          ? 'تسجيل الدخول أو إنشاء حساب'
          : 'Sign in or sign up';

  // Full-screen mandatory sign-in gate: calm dark dot-matrix surface.
  if (isPage) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto overflow-x-hidden auth-dot-surface text-zinc-100">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_center,transparent_38%,rgba(0,0,0,0.48)_100%)]"
        />

        {onToggleLang && (
          <header className="relative z-10 flex w-full items-center justify-end px-4 pt-4 sm:px-6 sm:pt-5">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-sm transition hover:border-white/20 hover:bg-white/[0.08] cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          </header>
        )}

        <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-6 sm:py-10">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'ar' ? 'تسجيل الدخول مطلوب' : 'Sign in required'}
            tabIndex={-1}
            className="w-full max-w-[400px] rounded-2xl border border-white/[0.08] bg-[#0e1015]/85 px-6 py-8 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-md focus:outline-none sm:px-8 sm:py-9"
          >
            <div className="flex flex-col items-center text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-indigo-500/20 via-violet-500/15 to-cyan-500/20 ring-1 ring-inset ring-white/10 shadow-[0_0_32px_rgba(99,102,241,0.18)]">
                <Sparkles className="h-5 w-5 text-white" aria-hidden="true" />
              </div>
              <span className="mb-1.5 text-xs font-medium tracking-wide text-zinc-400">
                celasay.pro
              </span>
              <h1 className="text-[22px] font-semibold tracking-tight text-white">
                {pageHeading}
              </h1>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
                {lang === 'ar'
                  ? 'هذا التطبيق خاص. سجّل الدخول للمتابعة.'
                  : 'This app is private. Sign in to continue.'}
              </p>
            </div>

            <div className="mt-6 space-y-4">
              {!configured && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-300">
                  {lang === 'ar'
                    ? 'مفتاح العميل العام NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (أو NEXT_PUBLIC_SUPABASE_ANON_KEY) غير مضبوط في البيئة.'
                    : 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured in this environment.'}
                </div>
              )}

              {/* Kept outside <form hidden={unavailable}> so 503 outage alerts
                  and the Retry action remain visible when sign-in is down. */}
              {visibleError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs leading-relaxed text-red-300"
                >
                  <p>{visibleError}</p>
                  {unavailable && !notConfigured && (
                    <button
                      type="button"
                      onClick={retrySignInAvailability}
                      className="mt-2 font-semibold text-red-200 underline underline-offset-4 transition hover:text-white cursor-pointer"
                    >
                      {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs leading-relaxed text-emerald-300"
                >
                  {notice}
                </div>
              )}

              {/* Only render OAuth providers that are genuinely active on the
                  server; no placeholder buttons for unsupported providers. */}
              {!unavailable && orderedProviders.length > 0 && (
                <>
                  <div className="grid grid-cols-1 gap-2.5">
                    {orderedProviders.map((provider) => (
                      <button
                        key={provider}
                        type="button"
                        onClick={() => handleOAuth(provider)}
                        disabled={loading}
                        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-white/[0.11] bg-white/[0.04] px-4 text-[13.5px] font-medium text-zinc-100 transition hover:border-white/20 hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                      >
                        {provider === 'google' ? (
                          <GoogleMark className="h-4 w-4 shrink-0" />
                        ) : (
                          <GitHubMark className="h-4 w-4 shrink-0 text-zinc-100" />
                        )}
                        <span>{providerLabel(provider)}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3" aria-hidden="true">
                    <span className="h-px flex-1 bg-white/[0.08]" />
                    <span className="text-xs font-medium text-zinc-500">
                      {lang === 'ar' ? 'أو' : 'Or'}
                    </span>
                    <span className="h-px flex-1 bg-white/[0.08]" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmit} hidden={unavailable} className="space-y-3.5">
                <div>
                  <label
                    htmlFor={emailId}
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                      aria-hidden="true"
                    />
                    <input
                      id={emailId}
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-11 w-full rounded-xl border border-white/[0.1] bg-[#12151c] pe-3.5 ps-10 text-sm text-zinc-100 placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
                      placeholder="you@example.com"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={passwordId}
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                      aria-hidden="true"
                    />
                    <input
                      id={passwordId}
                      type="password"
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-11 w-full rounded-xl border border-white/[0.1] bg-[#12151c] pe-3.5 ps-10 text-sm text-zinc-100 placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !configured}
                  className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 shadow-sm transition hover:bg-white active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {mode === 'signin'
                      ? lang === 'ar'
                        ? 'تسجيل الدخول'
                        : 'Sign in'
                      : lang === 'ar'
                        ? 'إنشاء حساب'
                        : 'Sign up'}
                  </span>
                </button>
              </form>

              {!unavailable && (
                <div className="border-t border-white/[0.06] pt-4 text-center">
                  {signupDisabled && mode === 'signin' ? (
                    // Declared, not guessed: the server says signups are closed, so
                    // offer the fact instead of a tab that would fail with
                    // 'signups not allowed'. Signing in stays fully available.
                    <p className="text-xs leading-relaxed text-zinc-500">
                      {lang === 'ar'
                        ? 'إنشاء الحسابات مغلق حاليًا. الدخول متاح للحسابات القائمة.'
                        : 'Sign-ups are currently closed. Existing accounts can still sign in.'}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMode(mode === 'signin' ? 'signup' : 'signin');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs font-medium text-zinc-400 transition hover:text-zinc-100 hover:underline underline-offset-4 cursor-pointer"
                    >
                      {mode === 'signin'
                        ? lang === 'ar'
                          ? 'ليس لديك حساب؟ أنشئ حساباً'
                          : 'Need an account? Sign up'
                        : lang === 'ar'
                          ? 'لديك حساب بالفعل؟ سجّل الدخول'
                          : 'Already have an account? Sign in'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Dismissible in-app account dialog (variant="modal").
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'ar' ? 'الحساب' : 'Account'}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-2xl focus:outline-none dark:border-zinc-800 dark:bg-[#12151c]"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-indigo-500" aria-hidden="true" />
            <span>{lang === 'ar' ? 'حساب celasay.pro' : 'celasay.pro Account'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {!configured && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
              {lang === 'ar'
                ? 'مفتاح العميل العام NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (أو NEXT_PUBLIC_SUPABASE_ANON_KEY) غير مضبوط في البيئة.'
                : 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured in this environment.'}
            </div>
          )}

          {user ? (
            <div className="space-y-4">
              <div className="space-y-1 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs">
                <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {lang === 'ar' ? 'مسجّل الدخول' : 'Signed in'}
                </div>
                <div className="font-mono text-zinc-700 dark:text-zinc-300">
                  {user.email || user.id}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
              </button>
            </div>
          ) : (
            <>
              {visibleError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-500"
                >
                  <p>{visibleError}</p>
                  {unavailable && !notConfigured && (
                    <button
                      type="button"
                      onClick={retrySignInAvailability}
                      className="mt-2 font-semibold underline underline-offset-2 hover:text-red-400 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                    </button>
                  )}
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-500"
                >
                  {notice}
                </div>
              )}

              {!unavailable && orderedProviders.length > 0 && (
                <>
                  <div className="grid grid-cols-1 gap-2">
                    {orderedProviders.map((provider) => (
                      <button
                        key={provider}
                        type="button"
                        onClick={() => handleOAuth(provider)}
                        disabled={loading}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {provider === 'google' ? (
                          <GoogleMark className="h-4 w-4 shrink-0" />
                        ) : (
                          <GitHubMark className="h-4 w-4 shrink-0" />
                        )}
                        <span>{providerLabel(provider)}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3" aria-hidden="true">
                    <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                    <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                      {lang === 'ar' ? 'أو' : 'Or'}
                    </span>
                    <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                  </div>
                </>
              )}

              <form onSubmit={handleSubmit} hidden={unavailable} className="space-y-3">
                <div>
                  <label
                    htmlFor={emailId}
                    className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id={emailId}
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-zinc-200 bg-zinc-50 pe-3 ps-9 py-2 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      placeholder="you@example.com"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={passwordId}
                    className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
                  >
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id={passwordId}
                      type="password"
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-zinc-200 bg-zinc-50 pe-3 ps-9 py-2 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !configured}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {mode === 'signin'
                      ? lang === 'ar'
                        ? 'تسجيل الدخول'
                        : 'Sign in'
                      : lang === 'ar'
                        ? 'إنشاء حساب'
                        : 'Sign up'}
                  </span>
                </button>
              </form>

              {!unavailable && (
                <div className="pt-1 text-center">
                  {signupDisabled && mode === 'signin' ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {lang === 'ar'
                        ? 'إنشاء الحسابات مغلق حاليًا. الدخول متاح للحسابات القائمة.'
                        : 'Sign-ups are currently closed. Existing accounts can still sign in.'}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMode(mode === 'signin' ? 'signup' : 'signin');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs text-indigo-500 hover:underline cursor-pointer"
                    >
                      {mode === 'signin'
                        ? lang === 'ar'
                          ? 'ليس لديك حساب؟ أنشئ حساباً'
                          : 'Need an account? Sign up'
                        : lang === 'ar'
                          ? 'لديك حساب بالفعل؟ سجّل الدخول'
                          : 'Already have an account? Sign in'}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
