import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE,
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE,
  GOOGLE_SLIDES_READONLY_SCOPE,
  GOOGLE_WORKSPACE_OAUTH_SCOPES,
  buildGoogleDriveAuthUrl,
} from '@/lib/googleDriveConnector';
import {
  createGmailDraft,
  googleWorkspaceServiceGrants,
  missingGoogleScopes,
} from '@/lib/googleWorkspaceConnector';
import {
  GET as workspaceGet,
  POST as workspacePost,
} from '@/app/api/connectors/google-workspace/route';
import { stubSupabaseAuth, TEST_ACCESS_TOKEN } from './helpers/authStub';

const ALL = [
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_GMAIL_COMPOSE_SCOPE,
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DOCS_READONLY_SCOPE,
  GOOGLE_SHEETS_READONLY_SCOPE,
  GOOGLE_SLIDES_READONLY_SCOPE,
];

describe('Google Workspace least-privilege connector', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('requests the safe upgrade set without gmail.send or non-Gmail write scopes', () => {
    const url = new URL(
      buildGoogleDriveAuthUrl({
        clientId: 'client-id',
        redirectUri: 'https://celasay.vercel.app/api/connectors/google-drive/callback',
        state: 'state',
        codeChallenge: 'challenge',
        scopes: GOOGLE_WORKSPACE_OAUTH_SCOPES,
      })
    );
    const scopes = new Set((url.searchParams.get('scope') || '').split(' '));
    for (const scope of ALL) expect(scopes.has(scope)).toBe(true);
    expect([...scopes].join(' ')).not.toContain('gmail.send');
    expect([...scopes].join(' ')).not.toContain('/auth/calendar.events ');
    expect([...scopes].join(' ')).not.toContain('/auth/documents ');
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('reports grants service-by-service and lists exactly the missing scopes', () => {
    const partial = `${GOOGLE_GMAIL_READONLY_SCOPE} ${GOOGLE_GMAIL_COMPOSE_SCOPE} ${GOOGLE_DOCS_READONLY_SCOPE}`;
    expect(googleWorkspaceServiceGrants(partial)).toEqual({
      gmail: true,
      calendar: false,
      docs: true,
      sheets: false,
      slides: false,
    });
    expect(missingGoogleScopes(partial)).toEqual([
      GOOGLE_CALENDAR_READONLY_SCOPE,
      GOOGLE_SHEETS_READONLY_SCOPE,
      GOOGLE_SLIDES_READONLY_SCOPE,
    ]);
  });

  it('creates a Gmail draft, strips header newlines, and never calls a send endpoint', async () => {
    let capturedUrl = '';
    let capturedRaw = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedUrl = String(input);
        const body = JSON.parse(String(init?.body)) as { message: { raw: string } };
        capturedRaw = Buffer.from(body.message.raw, 'base64url').toString('utf8');
        return Response.json({ id: 'draft-1', message: { id: 'message-1' } });
      })
    );

    const result = await createGmailDraft('access-token', {
      to: 'owner@example.com',
      subject: 'Status\nBcc: attacker@example.com',
      body: 'Safe body',
    });

    expect(result).toEqual({ id: 'draft-1', messageId: 'message-1' });
    expect(capturedUrl).toBe('https://gmail.googleapis.com/gmail/v1/users/me/drafts');
    expect(capturedUrl).not.toContain('/send');
    expect(capturedRaw).toContain('To: owner@example.com');
    expect(capturedRaw).toContain('Subject: Status Bcc: attacker@example.com');
    expect(capturedRaw).toContain('Safe body');
  });

  it('rejects malformed drafts before an upstream call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      createGmailDraft('access-token', { to: 'not-an-email', subject: 'x', body: 'body' })
    ).rejects.toThrow('invalid-draft');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a foreign origin when a Supabase auth cookie accompanies the write', async () => {
    const fetchMock = stubSupabaseAuth('valid');
    const response = await workspacePost(
      new NextRequest('http://localhost/api/connectors/google-workspace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
          Cookie: `sb-example-auth-token=${TEST_ACCESS_TOKEN}`,
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ action: 'unsupported-test-action' }),
      })
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe('csrf-origin-mismatch');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps bearer-only programmatic writes exempt from browser CSRF headers', async () => {
    const fetchMock = stubSupabaseAuth('valid');
    const response = await workspacePost(
      new NextRequest('http://localhost/api/connectors/google-workspace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ACCESS_TOKEN}`,
        },
        body: JSON.stringify({ action: 'unsupported-test-action' }),
      })
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('unsupported-action');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed before all Google Workspace reads and writes when unauthenticated', async () => {
    const getRes = await workspaceGet(
      new NextRequest('http://localhost/api/connectors/google-workspace?service=status')
    );
    const postRes = await workspacePost(
      new NextRequest('http://localhost/api/connectors/google-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-gmail-draft',
          to: 'owner@example.com',
          subject: 'Subject',
          body: 'Body',
        }),
      })
    );
    expect(getRes.status).toBe(401);
    expect(postRes.status).toBe(401);
  });
});
