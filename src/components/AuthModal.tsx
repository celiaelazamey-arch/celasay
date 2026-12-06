'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, LogIn, LogOut, Mail, Lock, Loader2, ShieldCheck, Globe } from 'lucide-react';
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

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isPage ? 'bg-zinc-50 dark:bg-[#0c0e13]' : 'bg-black/60 backdrop-blur-sm'
      }`}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isPage ? (lang === 'ar' ? 'تسجيل الدخول مطلوب' : 'Sign in required') : lang === 'ar' ? 'الحساب' : 'Account'}
        tabIndex={-1}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#141720] shadow-2xl focus:outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900 dark:text-zinc-100">
            <ShieldCheck className="w-4 h-4 text-indigo-500" />
            <span>
              {isPage
                ? 'celasay.pro · Arena'
                : lang === 'ar'
                ? 'حساب Supabase'
                : 'Supabase Account'}
            </span>
          </div>
          {isPage ? (
            onToggleLang && (
              <button
                type="button"
                onClick={onToggleLang}
                className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-500" />
                <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
              </button>
            )
          ) : (
            <button
              onClick={onClose}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {isPage && (
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {lang === 'ar'
                ? 'هذا التطبيق خاص. سجّل الدخول للمتابعة.'
                : 'This app is private. Sign in to continue.'}
            </p>
          )}
          {!configured && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-600 dark:text-amber-400">
              {lang === 'ar'
                ? 'مفتاح العميل العام NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (أو NEXT_PUBLIC_SUPABASE_ANON_KEY) غير مضبوط في البيئة.'
                : 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured in this environment.'}
            </div>
          )}

          {user ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3.5 text-xs space-y-1">
                <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {lang === 'ar' ? 'مسجّل الدخول' : 'Signed in'}
                </div>
                <div className="font-mono text-zinc-700 dark:text-zinc-300">
                  {user.email || user.id}
                </div>
              </div>
              <button
                onClick={handleSignOut}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} hidden={unavailable} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-zinc-400 absolute start-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full ps-9 pe-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="you@example.com"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-400 absolute start-3 top-2.5" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full ps-9 pe-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                {visibleError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-500"
                  >
                    <p>{visibleError}</p>
                    {unavailable && !notConfigured && (
                      <button
                        type="button"
                        onClick={retrySignInAvailability}
                        className="mt-2 underline underline-offset-2 font-semibold hover:text-red-400"
                      >
                        {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                      </button>
                    )}
                  </div>
                )}
                {notice && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-xs text-emerald-500">
                    {notice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !configured}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>
                    {mode === 'signin'
                      ? lang === 'ar'
                        ? 'تسجيل الدخول'
                        : 'Sign In'
                      : lang === 'ar'
                      ? 'إنشاء حساب'
                      : 'Sign Up'}
                  </span>
                </button>
              </form>

              {/* OAuth also depends on the same unavailable service, so it is
                  hidden too: a provider button that cannot complete is a door
                  that looks open and is not. */}
              {!unavailable && oauthProviders.length > 0 && (
                <div
                  className={`grid gap-2 pt-1 ${
                    oauthProviders.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {oauthProviders.map((provider) => (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => handleOAuth(provider)}
                      className="px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition"
                    >
                      {provider === 'github' ? 'GitHub OAuth' : 'Google OAuth'}
                    </button>
                  ))}
                </div>
              )}

              <div className="text-center pt-1">
                {signupDisabled && mode === 'signin' ? (
                  // Declared, not guessed: the server says signups are closed, so
                  // offer the fact instead of a tab that would fail with
                  // 'signups not allowed'. Signing in stays fully available.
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
                    className="text-xs text-indigo-500 hover:underline"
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
