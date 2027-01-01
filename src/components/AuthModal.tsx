'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import { X, LogIn, LogOut, Mail, Lock, Loader2, ShieldCheck, Globe } from 'lucide-react';
import MfaChallengeForm from '@/components/MfaChallengeForm';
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
import { resolveVisibleError, shouldShowSignupTab } from '@/lib/authMessages';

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
  /** Existing AAL1 cookie session awaiting the enrolled factor after an OAuth return. */
  mfaRequiredFactorId?: string | null;
  mfaPendingUser?: BrowserAuthUser | null;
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
  mfaRequiredFactorId = null,
  mfaPendingUser = null,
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
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(mfaRequiredFactorId);
  const [mfaUser, setMfaUser] = useState<BrowserAuthUser | null>(mfaPendingUser);
  // Tracks an external MFA requirement that the user has already resolved or
  // cancelled, so clearing it does not immediately re-trigger on the next render.
  const [dismissedExternalMfa, setDismissedExternalMfa] = useState<string | null>(null);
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

  // The pending-MFA props can arrive after mount (a focus/pageshow
  // revalidation that discovers an AAL1 session with an enrolled factor).
  // Derive the active challenge during render instead of syncing state in an
  // effect: inline email sign-in sets internal state with null props and is
  // unaffected. Dismissing a challenge suppresses only that external factor.
  const externalMfaFactorId =
    mfaRequiredFactorId && mfaRequiredFactorId !== dismissedExternalMfa
      ? mfaRequiredFactorId
      : null;
  const activeMfaFactorId = mfaFactorId ?? externalMfaFactorId;
  const activeMfaUser = mfaUser ?? (externalMfaFactorId ? mfaPendingUser : null);

  if (!open) return null;

  const { configured } = getPublicSupabaseConfig();

  // A 503 outranks any form-level error; a local error may echo the provider's
  // words; a URL error contributes only an allowlisted code. The precedence
  // lives in a pure function so it can be tested without a DOM.
  const visibleError = resolveVisibleError({
    unavailable,
    notConfigured,
    error,
    externalError,
    lang,
  });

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
        const result = await signInWithEmailCookie(email.trim(), password);
        if (result.mfaRequired) {
          if (!result.mfaFactorId) throw new Error('auth-unavailable');
          setMfaUser(result.user);
          setMfaFactorId(result.mfaFactorId);
        } else {
          onAuthChange(result.user);
          onClose();
        }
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

  const handleMfaVerified = () => {
    if (!activeMfaUser) return;
    const verifiedUser = activeMfaUser;
    setDismissedExternalMfa(externalMfaFactorId);
    setMfaFactorId(null);
    setMfaUser(null);
    onAuthChange(verifiedUser);
    onClose();
  };

  const cancelMfa = async () => {
    setLoading(true);
    await signOutCookieSession();
    setDismissedExternalMfa(externalMfaFactorId);
    setMfaFactorId(null);
    setMfaUser(null);
    setPassword('');
    setError(null);
    onAuthChange(null);
    setLoading(false);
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
        isPage
          ? 'celasay-auth-surface pt-14 pb-3 text-zinc-100'
          : 'bg-black/70'
      }`}
    >
      {isPage && (
        <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-5 py-4 sm:px-8">
          <span className="text-[11px] font-medium tracking-[0.18em] text-brand-silver-500">
            celasay.pro
          </span>
          {onToggleLang && (
            <button
              type="button"
              onClick={onToggleLang}
              className="celasay-secondary-action flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          )}
        </div>
      )}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isPage ? (lang === 'ar' ? 'تسجيل الدخول مطلوب' : 'Sign in required') : lang === 'ar' ? 'الحساب' : 'Account'}
        tabIndex={-1}
        className={
          isPage
            ? 'w-full max-w-[420px] max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-lg focus:outline-none'
            : 'w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg border border-zinc-200 dark:border-brand-silver-800 bg-white dark:bg-[#111114] shadow-2xl focus:outline-none'
        }
      >
        {!isPage && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900 dark:text-zinc-100">
              <ShieldCheck className="w-4 h-4 text-zinc-500" />
              <span>{lang === 'ar' ? 'حساب Supabase' : 'Supabase Account'}</span>
            </div>
            <button
              onClick={onClose}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className={isPage ? 'px-5 py-4 space-y-2.5 sm:px-7 sm:py-6 sm:space-y-4' : 'p-5 space-y-4'}>
          {isPage && (
            <div className="flex flex-col items-center text-center gap-1 sm:gap-2">
              <div className="brand-plate w-[min(31vw,18dvh)] p-1 sm:w-40">
                <div className="brand-plate-inner aspect-[3/2]">
                  <Image
                    src="/celasay-logo.webp"
                    alt="Celasay"
                    width={480}
                    height={320}
                    priority
                    className="h-full w-full object-contain"
                  />
                </div>
              </div>
              <h1 className="mt-1 text-lg font-semibold text-zinc-50">
                {lang === 'ar' ? 'تسجيل الدخول' : 'Sign in'}
              </h1>
            </div>
          )}
          {isPage && (
            <p className="text-xs leading-5 text-zinc-400 text-center">
              {lang === 'ar'
                ? 'سجّل الدخول لفتح محادثاتك ومشاريعك الخاصة.'
                : 'Sign in to open your private chats and projects.'}
            </p>
          )}
          {!configured && (
            <div className="rounded-md bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-600 dark:text-amber-400">
              {lang === 'ar'
                ? 'مفتاح العميل العام NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (أو NEXT_PUBLIC_SUPABASE_ANON_KEY) غير مضبوط في البيئة.'
                : 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not configured in this environment.'}
            </div>
          )}

          {user ? (
            <div className="space-y-4">
              <div className="rounded-md bg-emerald-500/10 border border-emerald-500/20 p-3.5 text-xs space-y-1">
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
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Server-enabled OAuth providers come before the form: a
                  one-click door beats a wall. When the service is down the
                  buttons are hidden entirely — a door that looks open and is
                  not is worse than no door. */}
              {!unavailable && oauthProviders.length > 0 && (
                <div
                  className={`grid gap-2 ${
                    oauthProviders.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {oauthProviders.map((provider) => (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => handleOAuth(provider)}
                      className={
                        isPage
                          ? 'celasay-secondary-action flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-medium'
                          : 'flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition'
                      }
                    >
                      {provider === 'github' ? (
                        <>
                          <GithubGlyph />
                          <span>{lang === 'ar' ? 'المتابعة عبر GitHub' : 'Continue with GitHub'}</span>
                        </>
                      ) : (
                        <>
                          <GoogleGlyph />
                          <span>{lang === 'ar' ? 'المتابعة عبر Google' : 'Continue with Google'}</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {!unavailable && oauthProviders.length > 0 && (
                <div className="flex items-center gap-3 py-1" aria-hidden="true">
                  <span className={isPage ? 'h-px flex-1 bg-brand-silver-800' : 'h-px flex-1 bg-zinc-200 dark:bg-white/10'} />
                  <span className="text-[10px] uppercase tracking-[0.2em] text-brand-silver-600">
                    {lang === 'ar' ? 'أو' : 'Or'}
                  </span>
                  <span className={isPage ? 'h-px flex-1 bg-brand-silver-800' : 'h-px flex-1 bg-zinc-200 dark:bg-white/10'} />
                </div>
              )}
              {activeMfaFactorId ? (
                <MfaChallengeForm
                  lang={lang}
                  factorId={activeMfaFactorId}
                  onVerified={handleMfaVerified}
                  onCancel={() => { void cancelMfa(); }}
                />
              ) : (
              <form onSubmit={handleSubmit} hidden={unavailable} className="space-y-3">
                <div>
                  <label htmlFor={emailId} className={isPage ? 'block text-xs font-medium text-brand-silver-400 mb-1' : 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1'}>
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-zinc-500 absolute start-3 top-2.5" strokeWidth={1.75} />
                    <input
                      id={emailId}
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={isPage
                        ? 'w-full ps-9 pe-3 py-2 rounded-md border border-brand-silver-800 bg-black/40 text-xs text-zinc-100 placeholder:text-brand-silver-600 focus:outline-none focus:ring-2 focus:ring-brand-red-500/60'
                        : 'w-full ps-9 pe-3 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-red-500/60'}
                      placeholder="you@example.com"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor={passwordId} className={isPage ? 'block text-xs font-medium text-brand-silver-400 mb-1' : 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1'}>
                    {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-500 absolute start-3 top-2.5" strokeWidth={1.75} />
                    <input
                      id={passwordId}
                      type="password"
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={isPage
                        ? 'w-full ps-9 pe-3 py-2 rounded-md border border-brand-silver-800 bg-black/40 text-xs text-zinc-100 placeholder:text-brand-silver-600 focus:outline-none focus:ring-2 focus:ring-brand-red-500/60'
                        : 'w-full ps-9 pe-3 py-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-red-500/60'}
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || !configured}
                  className="celasay-primary-action w-full flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed"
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
              )}

              {/* The outage alert must live outside the hidden form: when the
                  service answers 503 the form is collapsed, and an alert
                  inside it would announce nothing. Retry re-probes the
                  session instead of faking success in-place. */}
              {visibleError && (
                <div
                  role="alert"
                  className="rounded-md bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-500"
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
                <div className="rounded-md bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-xs text-emerald-500">
                  {notice}
                </div>
              )}

              {!activeMfaFactorId && <div className="text-center pt-1">
                {!shouldShowSignupTab({ signupDisabled, mode }) ? (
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
                    className="text-xs font-medium text-zinc-300 underline-offset-4 hover:text-white hover:underline dark:text-zinc-300"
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
              </div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a6.87 6.87 0 0 1-2.97 4.5v3h3.99c2.33-2.15 3.99-5.3 3.99-9.74z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.99-2.91l-3.99-3.1a7.1 7.1 0 0 1-10.66-3.72H.85v3.09A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.34 14.27a7.2 7.2 0 0 1 0-4.54V6.64H.85a12 12 0 0 0 0 10.72l4.49-3.09z" />
      <path fill="#EA4335" d="M12 4.7c1.77 0 3.33.6 4.58 1.8l3.42-3.42A11.98 11.98 0 0 0 .85 6.64l4.49 3.09C6.2 7.26 8.86 4.7 12 4.7z" />
    </svg>
  );
}

function GithubGlyph() {
  return (
    <svg viewBox="0 0 16 16" className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" focusable="false">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
