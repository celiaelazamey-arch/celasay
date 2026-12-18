import {
  GOOGLE_DRIVE_OAUTH_SCOPES, GOOGLE_WORKSPACE_OAUTH_SCOPES,
  GOOGLE_DRIVE_SCOPE, GOOGLE_USERINFO_EMAIL_SCOPE, GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE, GOOGLE_CALENDAR_READONLY_SCOPE, GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE, GOOGLE_SLIDES_READONLY_SCOPE,
} from '@/lib/googleOAuthScopes';

const descriptions: Record<string, { kind: 'readWrite' | 'readOnly'; label: string }> = {
  [GOOGLE_DRIVE_SCOPE]: { kind: 'readWrite', label: 'Drive files created or selected with this app' },
  [GOOGLE_USERINFO_EMAIL_SCOPE]: { kind: 'readOnly', label: 'Account email address' },
  [GOOGLE_GMAIL_READONLY_SCOPE]: { kind: 'readOnly', label: 'Gmail messages' },
  [GOOGLE_GMAIL_COMPOSE_SCOPE]: { kind: 'readWrite', label: 'Compose and send email (Google scope; this app does not offer sending)' },
  [GOOGLE_CALENDAR_READONLY_SCOPE]: { kind: 'readOnly', label: 'Calendar events' },
  [GOOGLE_DOCS_READONLY_SCOPE]: { kind: 'readOnly', label: 'Google Docs' },
  [GOOGLE_SHEETS_READONLY_SCOPE]: { kind: 'readOnly', label: 'Google Sheets' },
  [GOOGLE_SLIDES_READONLY_SCOPE]: { kind: 'readOnly', label: 'Google Slides' },
};

/** Uses precisely the scope string passed to the corresponding OAuth request. */
export function googleConsentScopes(grant: 'drive' | 'workspace') {
  const scopes = (grant === 'workspace' ? GOOGLE_WORKSPACE_OAUTH_SCOPES : GOOGLE_DRIVE_OAUTH_SCOPES).split(/\s+/).filter(Boolean);
  return scopes.map(scope => ({ scope, ...(descriptions[scope] ?? { kind: 'unknown' as const, label: scope }) }));
}
