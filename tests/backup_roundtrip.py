"""Opt-in integration check. Accepts no database URL, archive or password."""
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

from pyrage import passphrase

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from backup_workspace import dump, seal, verify  # noqa: E402


def run(*cmd, data=None):
    return subprocess.run(cmd, input=data, stdout=subprocess.PIPE, check=True).stdout


with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    data = base / 'db'
    for key in list(os.environ):
        if key.startswith('PG'):
            os.environ.pop(key)
    os.environ.update(PGHOST=tmp, PGUSER='postgres', PGPORT='5432', PGDATABASE='postgres')
    run('initdb', '-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=reject')
    run('pg_ctl', '-D', data, '-l', base / 'server.log', '-o',
        f"-c listen_addresses='' -c unix_socket_directories={tmp} -p 5432", '-w', 'start')
    try:
        run('node', '-e', """
        const { Client } = require('pg');
        const c = new Client();
        (async () => {
          await c.connect();
          await c.query(`create role anon; create role authenticated; create role service_role bypassrls;
            create schema auth; create table auth.users(id uuid primary key);
            create table auth.identities(user_id uuid references auth.users);
            create table auth.sessions(token text);
            create table auth.users_shadow(token text);
            create table auth.identity_tokens(token text);
            insert into auth.sessions values ('synthetic-session-only');
            insert into auth.users select gen_random_uuid() from generate_series(1,3);
            insert into auth.identities select id from auth.users;`);
          for (const file of require('fs').readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort().slice(0,3))
            await c.query(require('fs').readFileSync('supabase/migrations/'+file,'utf8'));
          await c.query(`insert into agent_sessions(id,title,user_id) select 'test','sample',id from auth.users limit 1;
            insert into agent_messages(id,session_id,role,content) values ('m','test','user','synthetic');
            insert into workspace_files(session_id,path,content) values ('test','example.txt','sample')`);
          await c.query('create database restored');
          await c.end();
          // Explicit --schema=public includes CREATE SCHEMA in the archive.
          const empty = new Client({database:'restored'});
          await empty.connect();
          await empty.query('drop schema public');
          await empty.end();
        })().catch(e=>{console.error(e); process.exit(1)});
        """)
        raw = dump(['--no-password'], os.environ.copy())
        phrase = secrets.token_urlsafe(32)
        path = base / 'synthetic.dump.age'
        seal(raw, phrase, path)
        encrypted = path.read_bytes()
        try:
            seal(raw, phrase, path)
        except FileExistsError:
            assert path.read_bytes() == encrypted
        else:
            raise AssertionError('existing archive overwritten')
        assert path.stat().st_mode & 0o777 == 0o600
        try:
            passphrase.decrypt(encrypted[:-1], phrase)
        except Exception:
            pass
        else:
            raise AssertionError('tampering went undetected')
        restored = passphrase.decrypt(encrypted, phrase)
        verify(restored)
        run('pg_restore', '--exit-on-error', '--single-transaction', '-d', 'restored', data=restored)
        run('node', '-e', """
        const {Client}=require('pg'); const assert=require('node:assert/strict');
        async function snapshot(database) {
          const c=new Client({database}); await c.connect();
          const result=await c.query(`select u.id, s.title, m.content, f.path, f.content as file_content
            from auth.users u join auth.identities i on i.user_id=u.id
            left join agent_sessions s on s.user_id=u.id left join agent_messages m on m.session_id=s.id
            left join workspace_files f on f.session_id=s.id order by u.id`);
          if(database==='restored') {
            assert.equal((await c.query('select * from auth.sessions')).rowCount,0);
            assert.equal((await c.query(`select relname from pg_class where relnamespace='public'::regnamespace
              and relrowsecurity and not has_table_privilege('anon',oid,'SELECT')`)).rowCount,3);
          }
          await c.end(); return result.rows;
        }
        Promise.all(['postgres','restored'].map(snapshot)).then(([a,b])=>{
          assert.equal(a.length,3); assert.deepEqual(a,b);
        }).catch(e=>{console.error(e);process.exit(1)});
        """)
        print('PASS encrypted backup, tamper rejection, restore, three synthetic identities, workspace, RLS, no session rows')
    finally:
        run('pg_ctl', '-D', data, '-m', 'immediate', '-w', 'stop')
