// Explicit opt-in integration test. Always starts a new local-only, disposable
// cluster; no external URL, credentials, or production database is accepted.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const bin = process.env.POSTGRES_BIN;
if (!bin) {
  // اختياري صراحةً، فغيابه ليس فشلاً — لكنه ليس نجاحاً أيضاً.
  //
  // كان هذا السطر `throw`، فالاختياري ينفجر بـStack Trace ورمز 1: قارئه لا
  // يستطيع التمييز بين «لم يُقس» و«قاس وفشل». والتمييز بين الاثنين هو عقد
  // المستودع نفسه: 2 = لم يُقس، 1 = فشل تحقّق.
  //
  // ولا يُصدَّق `POSTGRES_BIN` وحده: متغير يشير إلى مسار غير موجود يعطي
  // `ENOENT` غامضاً بعد إعداد بيانات مؤقتة. فنتحقق من `pg_ctl` قبل أي عمل.
  console.log(
    'SKIPPED (exit 2): POSTGRES_BIN is not set - no local PostgreSQL bin directory.\n' +
      '  This is an opt-in integration test; it is NOT a pass and NOT a failure.\n' +
      '  To run it: POSTGRES_BIN=/path/to/postgresql/bin npm run test:postgres'
  );
  process.exit(2);
}
// مسار مضبوط لكن لا `pg_ctl` فيه: خطأ تشخيصي، لا سقوط غامض.
if (!existsSync(join(bin, 'pg_ctl'))) {
  console.error(
    `FAILED (exit 1): POSTGRES_BIN="${bin}" has no pg_ctl.\n` +
      '  Point it at the bin/ directory of a local PostgreSQL install (not the server URL).'
  );
  process.exit(1);
}
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const tmp = mkdtempSync(join(tmpdir(), 'celasay-security-01-'));
const data = join(tmp, 'data');
const port = 20000 + Math.floor(Math.random() * 30000);
const pgctl = join(bin, 'pg_ctl');
let started = false;
const clients = [];
const run = (executable, args) => execFileSync(executable, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const connect = async () => {
  const c = new pg.Client({ host: tmp, port, user: 'postgres', database: 'postgres', connectionTimeoutMillis: 5000 });
  await c.connect();
  clients.push(c);
  await c.query("set statement_timeout = '8s'");
  return c;
};
const ownerA = 'owner-token-A-123456';
const ownerB = 'owner-token-B-123456';
const userA = '00000000-0000-4000-8000-000000000001';
const userB = '00000000-0000-4000-8000-000000000002';
const session = id => ({ id, title: 'original', mode: 'agent', model_id: 'm', repo: 'r', branch: 'b' });
const sql = 'select public.sync_owned_session($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8) as result';
const invoke = (c, { id, owner = ownerA, user = null, action = 'sync', key = null, files = [], messages = [], title = 'original' }) =>
  c.query(sql, [action, user, owner, JSON.stringify({ ...session(id), title }), JSON.stringify(files), JSON.stringify(messages), false, key]).then(r => r.rows[0].result);
const delay = ms => new Promise(r => setTimeout(r, ms));
const waitForLock = async (observer, pid) => {
  for (let i = 0; i < 100; i++) {
    const r = await observer.query('select wait_event_type from pg_stat_activity where pid = $1', [pid]);
    if (r.rows[0]?.wait_event_type === 'Lock') return;
    await delay(25);
  }
  throw new Error(`Backend ${pid} did not block on a PostgreSQL lock`);
};

try {
  run(join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=reject', '--no-instructions']);
  run(pgctl, ['-D', data, '-l', join(tmp, 'server.log'), '-o', `-c listen_addresses='' -c unix_socket_directories=${tmp} -p ${port}`, '-w', 'start']);
  started = true;
  const admin = await connect();
  await admin.query(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
    insert into auth.users values ('${userA}'), ('${userB}');
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to service_role, anon, authenticated;
    alter default privileges in schema public grant all on sequences to service_role, anon, authenticated;
    alter default privileges in schema public grant execute on functions to service_role, anon, authenticated;`);

  // Rehearse an upgrade from the original three-table database, not just a
  // clean install. Even the first pass runs only in this disposable cluster.
  const dir = join(root, 'supabase/migrations');
  const migrations = readdirSync(dir).filter(name => name.endsWith('.sql')).sort();
  const apply = async files => {
    for (const file of files) await admin.query(readFileSync(join(dir, file), 'utf8'));
  };
  await apply(migrations.slice(0, 3));
  const accounts = async () => (await admin.query('select id from auth.users order by id')).rows;
  const before = await accounts();
  const vector = (await admin.query("select name from pg_available_extensions where name='vector'")).rowCount === 1;
  if (process.env.REQUIRE_PGVECTOR === '1') assert.ok(vector, 'pgvector required but unavailable');
  const tables = ['agent_messages', 'agent_sessions', 'workspace_files', 'user_connectors',
    'offline_agent_queue', 'session_op_idempotency', 'semantic_probe_samples'];
  tables.push('account_entitlements', 'workspace_quotas', 'workspace_quota_reservations', 'purge_tombstones');
  const functions = ['sync_owned_session', 'ensure_personal_workspace', 'preview_user_data',
    'execute_previewed_purge', 'purge_user_data', 'purge_owner_data', 'purge_expired_data',
    'claim_offline_jobs', 'requeue_stale_offline_jobs', 'semantic_probe_rows_today', 'purge_semantic_probe_samples',
    'admin_set_account_entitlement', 'consume_workspace_quota'];
  if (vector) {
    tables.push('response_cache', 'drive_file_index');
    functions.push('match_response_cache', 'match_drive_files');
  }
  for (const finish of ['rollback', 'commit']) {
    await admin.query('begin');
    await apply(migrations.slice(3));
    const protectedTables = await admin.query(`select relname from pg_class
      where relnamespace='public'::regnamespace and relname=any($1) and relrowsecurity
        and not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
        and not has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE')`, [tables]);
    assert.equal(protectedTables.rowCount, tables.length);
    const rpc = await admin.query(`select proname, not prosecdef
      and has_function_privilege('service_role',oid,'EXECUTE')
      and not has_function_privilege('anon',oid,'EXECUTE')
      and not has_function_privilege('authenticated',oid,'EXECUTE') as safe
      from pg_proc where pronamespace='public'::regnamespace and proname=any($1)`, [functions]);
    assert.deepEqual(rpc.rows.map(r => r.proname).sort(), [...functions].sort());
    assert.ok(rpc.rows.every(r => r.safe));
    await admin.query(finish);
    assert.deepEqual(await accounts(), before);
    if (finish === 'rollback') {
      const baseline = await admin.query(`select relname from pg_class
        where relnamespace='public'::regnamespace and relname=any($1)`, [tables]);
      assert.deepEqual(baseline.rows.map(r => r.relname).sort(), tables.slice(0, 3));
      assert.equal((await admin.query(`select 1 from pg_proc where pronamespace='public'::regnamespace
        and proname=any($1)`, [functions])).rowCount, 0);
    }
  }
  console.log(`PASS upgrade rollback + commit: ${tables.length} tables, ${functions.length} RPCs; vector=${vector}`);
  const [a, b] = await Promise.all([connect(), connect()]);
  await Promise.all([a.query('set role service_role'), b.query('set role service_role')]);
  assert.notEqual(a.processID, b.processID);
  assert.equal((await a.query('show transaction_isolation')).rows[0].transaction_isolation, 'read committed');
  assert.equal((await b.query('show transaction_isolation')).rows[0].transaction_isolation, 'read committed');
  console.log(`PostgreSQL ${((await admin.query('show server_version')).rows[0]).server_version}: distinct backend connections confirmed`);

  if (vector) {
    const embedding = JSON.stringify(Array(128).fill(0.1));
    await a.query(`insert into public.response_cache
      (user_id, prompt_hash, embedding, prompt_text, response_text, model)
      values ($1, repeat('a',64), $2, 'synthetic', 'sample', 'local')`, [userA, embedding]);
    const match = 'select id from public.match_response_cache($1,$2)';
    assert.equal((await a.query(match, [userA, embedding])).rowCount, 1);
    assert.equal((await b.query(match, [userB, embedding])).rowCount, 0);
    console.log('PASS vector: identical embedding returned only to the owning account');
  }

  if (vector) {
    // فهرس Drive: العزل عند حدّ الاستعلام نفسه — ملف B أطابق دلاليًا
    // للاستعلام من ملف A، لكن `p_user_id` وحده يحدّد ما يظهر لكل مستأجر.
    const userC = '00000000-0000-4000-8000-000000000003';
    await admin.query(`insert into auth.users values ('${userC}') on conflict do nothing`);
    const q = Array(128).fill(0.1);
    const nearA = q.slice();
    nearA[0] = 0.1001;
    const vec = arr => JSON.stringify(arr);
    const insertIndexRow = (client, userId, fileId, embedding, excerpt) => client.query(
      `insert into public.drive_file_index (user_id, drive_file_id, name, mime_type, web_view_link, excerpt, embedding, source, content_hash)
       values ($1, $2, $3, 'text/plain', null, $4, $5, 'workspace-sync', repeat('c', 64))`,
      [userId, fileId, `${fileId}.txt`, excerpt, vec(embedding)]);
    await insertIndexRow(a, userA, 'a-budget', nearA, 'A excerpt');
    await insertIndexRow(a, userB, 'b-budget', q, 'B excerpt');
    const matchDrive = (client, userId, embedding, threshold = 0.35, count = 8) =>
      client.query('select drive_file_id, similarity from public.match_drive_files($1, $2, $3, $4)',
        [userId, vec(embedding), threshold, count]);
    const aRows = await matchDrive(a, userA, q);
    assert.equal(aRows.rowCount, 1);
    assert.equal(aRows.rows[0].drive_file_id, 'a-budget');
    const bRows = await matchDrive(b, userB, q);
    assert.equal(bRows.rowCount, 1);
    assert.equal(bRows.rows[0].drive_file_id, 'b-budget');
    // مستخدم غير موجود: صفر صفوف بلا خطأ.
    assert.equal((await matchDrive(a, '00000000-0000-4000-8000-000000000099', q)).rowCount, 0);
    // مستخدم بلا ملفات: صفر صفوف (no-matches لا unavailable).
    assert.equal((await matchDrive(a, userC, q)).rowCount, 0);
    // إعادة الفهرسة (upsert) لا تكبّر الصفوف وتحدّث المقتطف.
    await a.query(
      `insert into public.drive_file_index (user_id, drive_file_id, name, mime_type, web_view_link, excerpt, embedding, source, content_hash)
       values ($1, $2, $3, 'text/plain', null, $4, $5, 'workspace-sync', repeat('c', 64))
       on conflict (user_id, drive_file_id) do update set excerpt = excluded.excerpt`,
      [userA, 'a-budget', 'a-budget.txt', 'A excerpt updated', vec(nearA)]);
    const aAfter = await a.query('select count(*)::int as n from public.drive_file_index where user_id = $1', [userA]);
    assert.equal(aAfter.rows[0].n, 1);
    const aExcerpt = await a.query('select excerpt from public.drive_file_index where user_id = $1', [userA]);
    assert.equal(aExcerpt.rows[0].excerpt, 'A excerpt updated');
    // الأدوار العميلة لا تصل للجدول ولا للدالة.
    for (const role of ['anon', 'authenticated']) {
      const roleClient = await connect();
      await roleClient.query(`set role ${role}`);
      await assert.rejects(roleClient.query('select * from public.drive_file_index'), /permission denied/);
      await assert.rejects(matchDrive(roleClient, userA, q), /permission denied/);
    }
    // purge يحذف صفوف A فقط ويبقي B.
    await a.query('select public.purge_user_data($1)', [userA]);
    assert.equal((await a.query('select count(*)::int as n from public.drive_file_index where user_id = $1', [userA])).rows[0].n, 0);
    assert.equal((await a.query('select count(*)::int as n from public.drive_file_index where user_id = $1', [userB])).rows[0].n, 1);
    console.log('PASS drive_file_index: tenant isolation, upsert, RLS denial, purge');
  }

  // Two devices sign in before either has finished onboarding.
  const provision = async client => (await client.query(
    "select public.ensure_personal_workspace($1, 'ar') as workspace", [userA])).rows[0].workspace;
  await a.query('begin');
  const initial = await provision(a);
  assert.equal(initial.created, true);
  const retry = provision(b);
  await waitForLock(admin, b.processID);
  await a.query('commit');
  assert.deepEqual(await retry, { ...initial, created: false });
  await admin.query('delete from public.agent_sessions where id=$1', [initial.id]);
  console.log('PASS simultaneous first-login provisioning returned one workspace');

  // New-session creation race: B must wait on A's uncommitted INSERT, then
  // recheck ownership against the committed row rather than overwrite it.
  await a.query('begin');
  assert.equal((await invoke(a, { id: 'creation-race' })).ok, true);
  const blockedCreate = invoke(b, { id: 'creation-race', owner: ownerB, title: 'hostile' });
  await waitForLock(admin, b.processID);
  await a.query('commit');
  assert.equal((await blockedCreate).error, 'forbidden');
  assert.deepEqual((await admin.query("select owner_token, title from public.agent_sessions where id='creation-race'")).rows[0], { owner_token: ownerA, title: 'original' });
  console.log('PASS: uncommitted session creation race: lock observed, losing writer rejected');

  // Claim holds a row lock. An in-flight anonymous write must re-evaluate
  // ownership after the claim commits and must not update the claimed session.
  assert.equal((await invoke(a, { id: 'claim-race' })).ok, true);
  await a.query('begin');
  assert.equal((await invoke(a, { id: 'claim-race', action: 'claim', user: userA })).ok, true);
  const blockedSync = invoke(b, { id: 'claim-race', title: 'late overwrite' });
  await waitForLock(admin, b.processID);
  await a.query('commit');
  assert.equal((await blockedSync).error, 'forbidden');
  const claim = (await admin.query("select user_id::text, title from public.agent_sessions where id='claim-race'")).rows[0];
  assert.deepEqual(claim, { user_id: userA, title: 'original' });
  console.log('PASS: claim/write TOCTOU race: lock observed and stale owner rejected');

  // PR4: a sync that starts while purge holds the shared locks must re-check
  // the tombstone after waiting; it must not recreate the deleted session.
  const purgeRaceUser = '00000000-0000-4000-8000-000000000004';
  await admin.query('insert into auth.users(id) values ($1)', [purgeRaceUser]);
  assert.equal((await invoke(a, { id: 'purge-race', user: purgeRaceUser, owner: ownerA })).ok, true);
  await a.query('begin');
  await a.query('select public.purge_user_data($1::uuid)', [purgeRaceUser]);
  const blockedPurgeSync = invoke(b, {
    id: 'purge-race', user: purgeRaceUser, owner: ownerA, title: 'resurrected',
  });
  const blockedPurgeOutcome = blockedPurgeSync.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
  await waitForLock(admin, b.processID);
  await a.query('commit');
  const purgeSyncOutcome = await blockedPurgeOutcome;
  assert.equal(purgeSyncOutcome.error, undefined);
  assert.equal(purgeSyncOutcome.value.error, 'purged');
  assert.equal((await admin.query("select count(*)::int as n from public.agent_sessions where id='purge-race'")).rows[0].n, 0);
  assert.equal((await admin.query("select count(*)::int as n from public.purge_tombstones where user_id=$1 and session_id='purge-race'", [purgeRaceUser])).rows[0].n, 1);
  console.log('PASS PR4 purge/sync race: waiting writer observes tombstone and cannot resurrect');

  // Signed-in users cannot overwrite each other's session even if given its ID.
  assert.equal((await invoke(a, { id: 'private', user: userA })).ok, true);
  assert.equal((await invoke(b, { id: 'private', user: userB, owner: ownerB, title: 'attack' })).error, 'forbidden');
  assert.deepEqual((await admin.query('select id from public.agent_sessions where id=$1 and user_id=$2', ['private', userB])).rows, []);
  assert.equal((await invoke(b, { id: 'missing', user: userB, owner: ownerB, action: 'claim' })).error, 'not-found');
  console.log('PASS: cross-user write, scoped read, and missing claim');

  // Global message-ID collision causes the entire RPC to roll back, including
  // a parent session and file already inserted earlier in the same call.
  const message = { id: 'global-message', role: 'user', content: 'original', tool_calls: [] };
  await invoke(a, { id: 'message-owner', messages: [message] });
  await assert.rejects(invoke(b, { id: 'attacker', owner: ownerB, files: [{ path: 'x', language: 'text', content: 'x' }], messages: [{ ...message, content: 'attack' }] }), /message conflict/);
  assert.equal((await admin.query("select count(*)::int as n from public.agent_sessions where id='attacker'")).rows[0].n, 0);
  assert.equal((await admin.query("select count(*)::int as n from public.workspace_files where session_id='attacker'")).rows[0].n, 0);
  assert.deepEqual((await admin.query("select session_id, content from public.agent_messages where id='global-message'")).rows[0], { session_id: 'message-owner', content: 'original' });
  console.log('PASS: cross-session message collision rolls back session and file writes');

  // Concurrent collision: B must wait for A's uncommitted message, then roll
  // back its own parent/session writes rather than steal the message ID.
  await a.query('begin');
  await invoke(a, { id: 'message-race-owner', messages: [{ ...message, id: 'message-race' }] });
  const blockedMessage = invoke(b, { id: 'message-race-attacker', owner: ownerB, messages: [{ ...message, id: 'message-race', content: 'attack' }] });
  // Attach rejection handling immediately to avoid an unhandled rejection.
  const blockedOutcome = blockedMessage.then(value => ({ value }), error => ({ error }));
  await waitForLock(admin, b.processID);
  await a.query('commit');
  const outcome = await blockedOutcome;
  assert.match(String(outcome.error), /message conflict/);
  assert.equal((await admin.query("select count(*)::int as n from public.agent_sessions where id='message-race-attacker'")).rows[0].n, 0);
  assert.deepEqual((await admin.query("select session_id, content from public.agent_messages where id='message-race'")).rows[0], { session_id: 'message-race-owner', content: 'original' });
  console.log('PASS: concurrent cross-session message collision blocks and rolls back');

  for (const role of ['anon', 'authenticated']) {
    const roleClient = await connect();
    await roleClient.query(`set role ${role}`);
    for (const table of tables) {
      await assert.rejects(roleClient.query(`select * from public.${table}`), /permission denied/);
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const privilegeResult = await admin.query('select has_table_privilege($1, $2, $3) as allowed', [role, `public.${table}`, privilege]);
        assert.equal(privilegeResult.rows[0].allowed, false);
      }
    }
    await assert.rejects(invoke(roleClient, { id: 'forbidden-rpc' }), /permission denied/);
  }
  const rls = await admin.query("select relname, relrowsecurity from pg_class where oid in ('public.agent_sessions'::regclass, 'public.agent_messages'::regclass, 'public.workspace_files'::regclass)");
  assert.equal(rls.rows.length, 3);
  assert.ok(rls.rows.every(row => row.relrowsecurity));
  assert.equal((await admin.query("select count(*)::int as n from pg_policies where schemaname='public' and tablename in ('agent_sessions','agent_messages','workspace_files')")).rows[0].n, 0);
  const functionMetadata = await admin.query(`select p.prosecdef, p.proconfig,
    has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
    has_function_privilege('service_role', p.oid, 'EXECUTE') as service,
    exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_execute
    from pg_proc p where p.oid = 'public.sync_owned_session(text,uuid,text,jsonb,jsonb,jsonb,boolean,text)'::regprocedure`);
  assert.deepEqual(functionMetadata.rows[0], { prosecdef: false, proconfig: ['search_path=pg_catalog, public'], anon: false, authenticated: false, service: true, public_execute: false });
  console.log('PASS: fresh-schema RLS, table privileges, RPC permissions and function settings');

  // Only retries with the same key can recover a lost claim response.
  await invoke(a, { id: 'claim-retry' });
  const keyedClaim = { id: 'claim-retry', action: 'claim', user: userA, key: 'same-claim-retry' };
  const committed = await invoke(a, keyedClaim);
  assert.equal(committed.ok, true);
  assert.deepEqual(await invoke(b, keyedClaim), committed);
  assert.equal((await invoke(a, { ...keyedClaim, key: null })).error, 'forbidden');
  console.log('PASS keyed claim replay across connections; unkeyed replay rejected.');
} finally {
  await Promise.allSettled(clients.map(c => c.end()));
  if (started) run(pgctl, ['-D', data, '-m', 'immediate', '-w', 'stop']);
  rmSync(tmp, { recursive: true, force: true });
}
