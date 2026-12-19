// Optional integration: POSTGRES_BIN=<bin> and LD_LIBRARY_PATH=<lib> vitest run this file.
// Real PostgreSQL connections; the PostgREST transport and Google are simulated.
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { resolveValidDriveAccessToken } from '../src/lib/googleDriveConnector';
import { executeListDriveWorkspaceFilesForAgent } from '../src/lib/agentConnectorExecutor';
import { decryptSecret, encryptSecret } from '../src/lib/tokenEncryption';

const bin = process.env.POSTGRES_BIN;
const suite = bin ? describe : describe.skip;
const user = '11111111-1111-4111-8111-111111111111';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
suite('Drive refresh with independent PostgreSQL connections', () => {
  let dir, data, port, a, b, started = false, calls, resolveReady, ready, expected;
  const context = new AsyncLocalStorage();
  const run = (name, args) => execFileSync(join(bin, name), args, { stdio: 'pipe' });
  const inClient = (client, fn) => context.run(client, fn);
  const waitForGoogle = n => { expected = n; ready = new Promise(resolve => { resolveReady = resolve; }); };
  const reply = value => Response.json({ access_token: value, expires_in: 3600 });
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'celasay-drive-pg-')); data = join(dir, 'data'); port = 20000 + Math.floor(Math.random() * 30000);
    run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=reject', '--no-instructions']);
    run('pg_ctl', ['-D', data, '-l', join(dir, 'server.log'), '-o', `-c listen_addresses='' -c unix_socket_directories=${dir} -p ${port}`, '-w', 'start']); started = true;
    const connect = async () => { const c = new pg.Client({ host: dir, port, user: 'postgres', database: 'postgres' }); await c.connect(); return c; };
    a = await connect(); b = await connect();
    expect((await a.query('select pg_backend_pid() id')).rows[0].id).not.toBe((await b.query('select pg_backend_pid() id')).rows[0].id);
    await a.query(`create table user_connectors (user_id uuid not null, provider text not null, account_email text, scope text not null,
      encrypted_refresh_token text not null, encrypted_access_token text, access_token_expires_at timestamptz,
      drive_folder_id text, updated_at timestamptz not null, primary key(user_id, provider));
      create table tasks(id uuid primary key, user_id uuid not null, status text not null);
      create table connector_tool_permissions(user_id uuid not null, provider text not null, task_id uuid, permission_level text not null);`);
    const migration = readFileSync('supabase/migrations/20261217000000_owned_tasks.sql', 'utf8');
    const policy = migration.match(/create function public\.can_run_google_drive_agent_tool[\s\S]*?\$\$;/);
    if (!policy) throw new Error('policy function not found');
    await a.query(policy[0]);
  }, 60000);
  afterAll(async () => {
    if (a) await a.end(); if (b) await b.end();
    if (started) run('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'secret'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'client'); vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
    await a.query('truncate user_connectors, tasks, connector_tool_permissions');
    await a.query(`insert into user_connectors values ($1,'google_drive','a@example.com','original',$2,$3,'2000-01-01','folder','2020-01-01')`, [user, encryptSecret('refresh'), encryptSecret('expired')]);
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === 'oauth2.googleapis.com') return new Promise(resolve => { calls.push(resolve); if (calls.length === expected) resolveReady(); });
      const client = context.getStore(); if (!client) throw new Error('missing connection context');
      if (url.pathname.endsWith('/rpc/can_run_google_drive_agent_tool')) {
        const p = JSON.parse(init.body); const r = await client.query('select public.can_run_google_drive_agent_tool($1,$2) allowed', [p.p_user_id, p.p_task_id]);
        return Response.json(r.rows[0].allowed);
      }
      if (url.pathname !== '/rest/v1/user_connectors') throw new Error('unexpected request');
      const p = url.searchParams, eq = key => p.get(key)?.slice(3);
      if (!init?.method || init.method === 'GET') {
        const r = await client.query('select * from user_connectors where user_id=$1 and provider=$2', [eq('user_id'), eq('provider')]);
        return Response.json(r.rows);
      }
      if (init.method !== 'PATCH') throw new Error('unexpected write method');
      const body = JSON.parse(init.body);
      const access = p.get('encrypted_access_token') === 'is.null' ? null : eq('encrypted_access_token');
      const r = await client.query(`update user_connectors set encrypted_refresh_token=$1, encrypted_access_token=$2,
        access_token_expires_at=$3, updated_at=$4 where user_id=$5 and provider=$6 and updated_at=$7
        and encrypted_refresh_token=$8 and encrypted_access_token is not distinct from $9 returning *`,
      [body.encrypted_refresh_token, body.encrypted_access_token, body.access_token_expires_at, body.updated_at,
        eq('user_id'), eq('provider'), eq('updated_at'), eq('encrypted_refresh_token'), access]);
      return Response.json(r.rows);
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it('does not resurrect a disconnected connector', async () => {
    waitForGoogle(1); const work = inClient(a, () => resolveValidDriveAccessToken(user)); await ready;
    await b.query('begin'); await b.query('delete from user_connectors where user_id=$1', [user]); await b.query('commit');
    calls[0](reply('new')); await expect(work).rejects.toThrow('CONNECTOR_DISCONNECTED');
    expect((await b.query('select * from user_connectors')).rowCount).toBe(0);
  });
  it('keeps winner and independently changed metadata when the slower exchange succeeds', async () => {
    waitForGoogle(2); const first = inClient(a, () => resolveValidDriveAccessToken(user)); const second = inClient(b, () => resolveValidDriveAccessToken(user)); await ready;
    calls[0](reply('winner')); await first;
    await a.query("update user_connectors set drive_folder_id='new-folder',scope='new-scope' where user_id=$1", [user]);
    calls[1](reply('loser')); const result = await second;
    expect(result.accessToken).toBe('winner'); expect(result.record.drive_folder_id).toBe('new-folder');
    const current = (await a.query('select * from user_connectors')).rows[0];
    expect(current.scope).toBe('new-scope'); expect(decryptSecret(current.encrypted_access_token)).toBe('winner');
  });
  it('rereads the committed winner when the second exchange fails', async () => {
    waitForGoogle(2); const first = inClient(a, () => resolveValidDriveAccessToken(user)); const second = inClient(b, () => resolveValidDriveAccessToken(user)); await ready;
    calls[0](reply('winner')); await first; calls[1](Response.json({ error: 'invalid_grant' }, { status: 400 }));
    expect((await second).accessToken).toBe('winner');
  });
  it('rejects a new agent check after revocation commits without contacting the connector', async () => {
    await a.query("insert into tasks values ($1,$2,'active')", [task, user]);
    await a.query("insert into connector_tool_permissions values ($1,'google_drive',null,'always_allow')", [user]);
    const before = await a.query('select public.can_run_google_drive_agent_tool($1,$2) allowed', [user, task]); expect(before.rows[0].allowed).toBe(true);
    await b.query('begin'); await b.query('delete from connector_tool_permissions where user_id=$1', [user]); await b.query('commit');
    const result = await inClient(a, () => executeListDriveWorkspaceFilesForAgent(user, task));
    expect(result.code).toBe('PERMISSION_REQUIRED');
    expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
  });
});
