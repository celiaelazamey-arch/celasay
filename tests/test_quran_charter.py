"""Guard the human-reviewed references and application boundaries, not a tafsir."""
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class QuranCharterTests(unittest.TestCase):
    def test_reference_pairs_and_instructions(self):
        expected = {
            'trust': ('النساء', '4:58'), 'justice': ('المائدة', '5:8'),
            'verification': ('الحجرات', '49:6'), 'privacy': ('الحجرات', '49:12'),
            'consultation': ('الشورى', '42:38'), 'knowledge': ('الإسراء', '17:36'),
            'honesty': ('الأحزاب', '33:70'), 'resources': ('الإسراء', '17:26'),
            # المبادئ الثلاثة المضافة 2026-12-13 من مصادر surahquran.com:
            # التدبّر (ص:29 كما في ذيل فهرس المصدر)، والتيسير (القمر:17)،
            # واحترام الروايات الثماني (الزمر:18) — تطبيقات اجتهادية لا فتاوى.
            'tadabbur': ('ص', '38:29'), 'taysir': ('القمر', '54:17'),
            'riwayah': ('الزمر', '39:18'),
        }
        rules = json.loads((ROOT / 'src/data/quranCharter.json').read_text(encoding='utf-8'))
        self.assertEqual({k: (v['source'], v['verse']) for k, v in rules.items()}, expected)
        for rule in rules.values():
            for field in ('title', 'rule', 'instruction'):
                self.assertTrue(rule[field].strip())

    def test_dispatch_order(self):
        # Structural tripwire; runtime tests separately verify zero provider calls.
        for path, gate, downstream in [
            ('app/api/agent/route.ts', 'checkTurn(rawPrompt', ['await runCouncil(', 'await lookupCachedResponse(', 'runBuiltinAgent(prompt']),
            ('lib/offlineQueue.ts', 'checkTurn(job.payload.prompt', ['await options.run(job)']),
            ('app/api/supabase/route.ts', 'checkTransfer(files)', ['/rpc/sync_owned_session`']),
        ]:
            text = (ROOT / 'src' / path).read_text(encoding='utf-8')
            for marker in downstream:
                with self.subTest(path=path, marker=marker):
                    self.assertLess(text.index(gate), text.index(marker))


class SunnahTests(unittest.TestCase):
    def test_pinned_register(self):
        import hashlib
        from tools.verify_sunnah import REVISION
        raw = (ROOT / 'src/data/sunnah.json').read_bytes()
        # After editing, compare to the pinned edition before updating this digest.
        self.assertEqual(hashlib.sha256(raw).hexdigest(),
                         'b89deff411d2cfc3e6a960733dea7693aefd11d3415a3bbf24793672e94a7661')
        self.assertIn(REVISION, (ROOT / 'src/lib/sunnah.ts').read_text(encoding='utf-8'))
        entries = json.loads(raw)
        self.assertEqual(len(entries), len({(e['book'], e['number']) for e in entries}))

    def test_mismatch_rejected(self):
        from tools.verify_sunnah import verify
        entry = {'book': 'muslim', 'number': 55, 'sourceId': 196, 'excerpt': 'example'}
        doc = {'metadata': {'name': 'Sahih Muslim'}, 'hadiths': [
            {'hadithnumber': 196, 'arabicnumber': '55.01', 'text': 'an example'}]}
        verify(entry, doc)
        for wrong in [{'book': 'bukhari'}, {'number': 196}, {'sourceId': 55}, {'excerpt': 'changed'}]:
            with self.assertRaises(ValueError):
                verify({**entry, **wrong}, doc)
