/**
 * Single source of truth for the live Supabase project.
 *
 * `NEXT_PUBLIC_SUPABASE_URL` is MANDATORY: there is no built-in default URL
 * (the embedded fallback was removed 2026-12-15 — see docs/ENV-MATRIX.md
 * §12-ب for why the production project must be read from the environment).
 * Consumers fail closed when it is absent: API routes answer an explicit
 * `supabase-url-not-configured` error, trust checks report `mismatch`, and
 * the browser config reports `configured: false`.
 */
export const SUPABASE_TABLES = [
  'agent_sessions',
  'agent_messages',
  'workspace_files',
] as const;

const SUPABASE_HOST = /^https:\/\/([a-z0-9-]+)\.supabase\.(?:co|in|red)\/?$/i;

/** Non-throwing ref extraction: `null` when the URL is missing or malformed. */
export function safeProjectRef(url?: string): string | null {
  const raw = (url ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  const match = raw.match(SUPABASE_HOST);
  return match ? match[1]!.toLowerCase() : null;
}

/** Throwing accessor for code that cannot proceed without a project ref. */
export function getSupabaseProjectRef(url?: string): string {
  const ref = safeProjectRef(url);
  if (ref) return ref;
  const raw = (url ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim();
  if (!raw) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL is required — no built-in default (docs/ENV-MATRIX.md §12-ب).'
    );
  }
  throw new Error(
    'NEXT_PUBLIC_SUPABASE_URL must be an https URL of the Supabase project (docs/ENV-MATRIX.md §12-ب).'
  );
}
