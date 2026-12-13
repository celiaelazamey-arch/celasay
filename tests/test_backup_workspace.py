"""Offline tests for the guarded logical export. No optional dependencies."""
import unittest

from tools.backup_workspace import REQUIRED, check_inventory, source_args


class BackupTests(unittest.TestCase):
    def test_direct_source_must_match(self):
        ref = 'a' * 20
        host = f'db.{ref}.supabase.co'
        args = source_args(ref, host)
        self.assertIn('--password', args)
        for bad in [host + '.invalid', host + ':5432', 'db.' + 'b' * 20 + '.supabase.co',
                    'localhost', '/tmp', 'postgres@' + host, host + '?sslmode=disable']:
            with self.assertRaises(ValueError):
                source_args(ref, bad)

    def test_pooler_scopes_login_to_confirmed_project(self):
        ref = 'a' * 20
        host = 'aws-0-eu-west-1.pooler.supabase.com'
        args = source_args(ref, host)
        self.assertIn(f'postgres.{ref}', args)
        self.assertIn('5432', args)
        with self.assertRaises(ValueError):
            source_args(ref + ' ', host)

    def test_archive_inventory(self):
        def toc(names):
            return '\n'.join(f'7; 0 11 TABLE DATA {name} postgres' for name in names)
        check_inventory(toc(REQUIRED))
        for name in REQUIRED:
            with self.assertRaises(ValueError):
                check_inventory(toc(REQUIRED - {name}))
        for name in ['auth.sessions', 'auth.refresh_tokens', 'auth.users_shadow']:
            with self.assertRaises(ValueError):
                check_inventory(toc(REQUIRED | {name.replace('.', ' ')}))
