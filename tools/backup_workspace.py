"""Operator-only logical export. No production restore command or stored credentials.

PostgreSQL 17 clients + pyrage 1.4.0. For small workspaces only. This is NOT a
Supabase project backup: storage objects, provider configuration and roles are
outside the archive. See docs/TENANT-ROLLOUT-AR.md before use.
"""
import argparse
import getpass
import hashlib
import os
import resource
from pathlib import Path
import re
import subprocess
import sys
import warnings

MAX_BYTES = 64 * 1024 * 1024
REQUIRED = {'auth users', 'auth identities', 'public agent_sessions',
            'public agent_messages', 'public workspace_files'}


def source_args(ref, host):
    if not re.fullmatch('[a-z0-9]{20}', ref):
        raise ValueError('invalid project reference')
    if host == f'db.{ref}.supabase.co':
        user = 'postgres'
    elif re.fullmatch(r'aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com', host):
        user = f'postgres.{ref}'
    else:
        raise ValueError('expected direct or session pooler host only')
    return ['--host', host, '--port', '5432', '--username', user, '--dbname', 'postgres', '--password']


def auth_filters():
    # pg_dump patterns treat ? and * as globs. Exclude every auth name
    # diverging from the two allowed names, including longer suffixes.
    patterns = ['[^ui]*']
    for name in ('users', 'identities'):
        for i in range(1, len(name)):
            patterns.extend([name[:i], f'{name[:i]}[^{name[i]}]*'])
        patterns.append(name + '?*')
    return ['--exclude-table-data=auth.' + pattern for pattern in patterns]


def dump(connection, env):
    # One consistent snapshot. Only user/identity rows from auth, never session
    # or refresh-token table data. Include auth schema metadata for review.
    cmd = ['pg_dump', *connection, '--format=custom', '--compress=0', '--lock-wait-timeout=5s',
           '--schema=public', '--schema=auth', *auth_filters()]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, env=env) as proc:
        raw = proc.stdout.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            proc.kill()
            raise ValueError('export exceeds small-workspace limit')
        if proc.wait() or not raw.startswith(b'PGDMP'):
            raise ValueError('dump failed')
    return raw


def check_inventory(toc):
    names = set(re.findall(r'^\d+; \d+ \d+ TABLE DATA ((?:auth|public) \S+) ', toc, re.M))
    if not REQUIRED <= names or any(n.startswith('auth ') and n not in REQUIRED for n in names):
        raise ValueError('missing required tables or unexpected auth data')


def verify(raw):
    # Never connect to a database during verification, never print the TOC.
    for args in (['--list'], ['--file', os.devnull]):
        result = subprocess.run(['pg_restore', *args], input=raw, capture_output=True, check=True)
        if args == ['--list']:
            check_inventory(result.stdout.decode())


def seal(raw, phrase, target):
    from pyrage import passphrase
    verify(raw)
    encrypted = passphrase.encrypt(raw, phrase)
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(encrypted)
            stream.flush()
            os.fsync(stream.fileno())
        saved = target.read_bytes()
        if passphrase.decrypt(saved, phrase) != raw:
            raise ValueError('encrypted round trip failed')
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return hashlib.sha256(saved).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('project', help='confirmed project ref, not a connection string')
    parser.add_argument('host', help='hostname only, from Connect, port 5432')
    parser.add_argument('ca', type=Path, help='trusted PEM CA bundle for that endpoint')
    args = parser.parse_args()
    conn = source_args(args.project, args.host)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if not args.ca.is_file() or not sys.stdin.isatty() or not sys.stdout.isatty():
        raise ValueError('interactive terminal and CA file required')
    for tool in ['pg_dump', 'pg_restore']:
        if b'(PostgreSQL) 17.' not in subprocess.check_output([tool, '--version']):
            raise ValueError('PostgreSQL 17 client required')
    folder = Path.home().resolve() / 'celasay-private'
    if any((p / '.git').exists() for p in [folder, *folder.parents]) or folder.is_symlink():
        raise ValueError('refuse repository output')
    folder.mkdir(mode=0o700, exist_ok=True)
    if folder.stat().st_mode & 0o077 or folder.stat().st_uid != os.getuid():
        raise ValueError('private directory required')
    target = folder / f'{args.project}.dump.age'
    if target.exists():
        raise ValueError('move the previous encrypted export to safe storage first')
    if input('Retype the project ref from the production dashboard: ').strip() != args.project:
        raise ValueError('project mismatch')
    warnings.simplefilter('error', getpass.GetPassWarning)
    phrase = getpass.getpass('New independent archive passphrase (20+ characters): ')
    if len(phrase) < 20 or phrase != getpass.getpass('Confirm archive passphrase: '):
        raise ValueError('weak or mismatched passphrase')
    # No inherited libpq routing options, URLs, passfiles or service profiles.
    env = {'PATH': os.environ['PATH'], 'PGSSLMODE': 'verify-full', 'PGSSLROOTCERT': str(args.ca.resolve()),
           'PGCONNECT_TIMEOUT': '12', 'PGOPTIONS': '-c default_transaction_read_only=on',
           'PGGSSENCMODE': 'disable', 'PGPASSFILE': os.devnull}
    print('Enter the database password only at the pg_dump prompt.')
    digest = seal(dump(conn, env), phrase, target)
    print('Encrypted logical export:', target, '\nSHA256:', digest)
    print('Archive checked. Isolated restoration and project recovery NOT verified.')


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt):
        sys.exit('Export not confirmed. Check project, CA, PostgreSQL 17 tools, pyrage and private output directory. Do not share credentials.')
