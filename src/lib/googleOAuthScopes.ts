export const GOOGLE_DRIVE_PROVIDER = 'google_drive';
/** Incremental Consent: app-created & user-selected files only (non-restricted). */
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_USERINFO_EMAIL_SCOPE = 'https://www.googleapis.com/auth/userinfo.email';
export const GOOGLE_DRIVE_OAUTH_SCOPES = `${GOOGLE_DRIVE_SCOPE} ${GOOGLE_USERINFO_EMAIL_SCOPE}`;

/**
 * Optional Google Workspace upgrade. The Drive-only grant remains the default;
 * users explicitly choose this larger least-privilege grant from the Workspace
 * card. Gmail can read mail and create drafts, and Celasay deliberately has no
 * send API/action. Google defines the minimum draft-capable `gmail.compose`
 * scope broadly enough to send too; this provider-level limit is documented.
 * Calendar, Docs, Sheets, and Slides are read-only.
 */
export const GOOGLE_GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GOOGLE_CALENDAR_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.readonly';
export const GOOGLE_DOCS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/documents.readonly';
export const GOOGLE_SHEETS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/spreadsheets.readonly';
export const GOOGLE_SLIDES_READONLY_SCOPE =
  'https://www.googleapis.com/auth/presentations.readonly';
export const GOOGLE_WORKSPACE_SCOPES = [
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE,
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE,
  GOOGLE_SLIDES_READONLY_SCOPE,
] as const;
export const GOOGLE_WORKSPACE_OAUTH_SCOPES = [
  GOOGLE_DRIVE_SCOPE,
  GOOGLE_USERINFO_EMAIL_SCOPE,
  ...GOOGLE_WORKSPACE_SCOPES,
].join(' ');
