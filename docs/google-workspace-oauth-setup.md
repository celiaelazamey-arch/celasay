# Google Workspace OAuth — code-ready setup (least privilege)

> This repository implements the connector, but does **not** create or modify any Google Cloud or Vercel setting automatically.

## Implemented services

The existing Google Drive OAuth client is reused through one encrypted per-user grant:

- Drive: `drive.file` — only files created/opened through the app.
- Gmail: `gmail.readonly` + `gmail.compose` — the UI can list messages and create a draft. There is **no send route or send button**. Google defines `gmail.compose` broadly enough to permit sending at the provider level; it is still the narrowest documented scope that can create drafts, so OAuth verification and operator review are required.
- Calendar: `calendar.events.readonly`.
- Docs: `documents.readonly`.
- Sheets: `spreadsheets.readonly`.
- Slides: `presentations.readonly`.
- Identity: `userinfo.email`.

Drive remains an independent narrow first grant. The user explicitly selects **Upgrade safe permissions** before the Workspace scopes are requested (`include_granted_scopes=true`, OAuth state sealed in an HttpOnly cookie, PKCE S256).

## Google Cloud Console checklist

1. Open the Google Cloud project that owns `GOOGLE_CLIENT_ID`.
2. Enable these APIs:
   - Google Drive API
   - Gmail API
   - Google Calendar API
   - Google Docs API
   - Google Sheets API
   - Google Slides API
3. Keep the callback URI exactly:
   - `https://celasay.vercel.app/api/connectors/google-drive/callback`
   - add the corresponding preview/local callback only for controlled test environments.

   The callback is built from the request origin (`${origin}/api/connectors/google-drive/callback`),
   so every origin you open the app from needs its own entry on **this** client — the one whose ID is
   in Vercel `GOOGLE_CLIENT_ID`, which may be a different Google client/project than the Supabase Auth
   Google provider client. If Google answers `redirect_uri_mismatch`, open its "error details" link:
   it prints the exact `redirect_uri` received — register that string verbatim on the
   `GOOGLE_CLIENT_ID` client (registering it on the Supabase Auth client does not fix this flow).
4. Add the scopes listed above to the OAuth consent configuration.
5. Complete Google verification for the restricted Gmail scopes before moving beyond test users.
6. Configure these server-only production variables without pasting them into issues, logs, or chat:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `TOKEN_ENCRYPTION_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`
7. Reconnect through **Google Workspace** so the stored encrypted grant receives the new scopes.

## Runtime contract

- Status: `GET /api/connectors/google-workspace?service=status`
- Gmail list: `GET ...?service=gmail`
- Gmail draft: `POST /api/connectors/google-workspace` with `action=create-gmail-draft`
- Calendar: `GET ...?service=calendar`
- Docs: `GET ...?service=docs&id=<document-id>`
- Sheets: `GET ...?service=sheets&id=<spreadsheet-id>&range=A1:Z100`
- Slides: `GET ...?service=slides&id=<presentation-id>`

Every route authenticates first, applies a user rate limit, sends no OAuth token to the browser, uses fixed Google API origins with redirects rejected, and returns `Cache-Control: private, no-store`.

## Verification after configuration

1. Sign in with an allowed account.
2. Open Cloud Integration Center → Google Workspace.
3. Grant the upgrade and confirm all five service badges turn green.
4. Read one mailbox page, upcoming events, one selected Doc, one bounded Sheet range, and one selected Slides deck.
5. Create a draft addressed to a controlled test mailbox; verify it exists under Gmail Drafts and was **not sent**.
6. Disconnect Google Drive/Workspace and verify the encrypted connector row is removed and the Google refresh token is revoked best-effort.
