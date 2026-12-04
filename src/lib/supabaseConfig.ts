/**
 * Single source of truth for the live Supabase project.
 *
 * The connected Supabase organization owns `yqzhgogmtscoqejuxplv` (Postgres 17,
 * RLS deny-by-default, migrations applied). `NEXT_PUBLIC_SUPABASE_URL` can
 * override the URL per environment, but the fallback must match the real
 * project rather than a stale ref.
 */
export const DEFAULT_SUPABASE_PROJECT_REF = 'yqzhgogmtscoqejuxplv';
export const DEFAULT_SUPABASE_URL = `https://${DEFAULT_SUPABASE_PROJECT_REF}.supabase.co`;
export const SUPABASE_TABLES = [
  'agent_sessions',
  'agent_messages',
  'workspace_files',
] as const;

export function getSupabaseProjectRef(url?: string): string {
  const effective = (url || process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  const match = effective.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.(co|in|red)\b/i);
  return match ? match[1] : DEFAULT_SUPABASE_PROJECT_REF;
}
