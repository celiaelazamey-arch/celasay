"""حارس بصمة الترحيلات — مراجعة إنتاجية ميكانيكية لا نصّية.

لماذا هذا الاختبار: تكامل GitHub↔Supabase مفعّل على مشروع الإنتاج
(`Deploy to production` على فرع main)، فكل ملف في `supabase/migrations/`
يُنفَّذ **على قاعدة الإنتاج مباشرة** عند دمجه. القاعدة الذهبية الموثّقة في
docs/ENV-MATRIX.md تقول «مراجعة صريحة لكل ملف ترحيل»، والنيّات وحدها
تتآكل: هذا الملف يجعلها آلية.

- أي تغيير على `supabase/migrations/` (ملف جديد أو تعديل أو حذف) يُسقط
  الاختبارَ حتى تُحدَّث `MIGRATIONS_SHA256` هنا **في الـPR نفسه** — وهذا
  التحديث هو «المراجعة الصريحة»: لا يحدث إلا بيد من قرأ التغيير وعرف أنه
  سيصل للإنتاج.
- التحديث لا يُطلب أبدًا بلا تغيير: البصمة تحسب على (اسم الملف + محتواه)
  بالترتيب الأبجدي؛ أي حرف يتغيّر يغيّرها.
- نمط البصمة مطابق لـ `tests/test_quran_charter.py::test_pinned_register`.

الحساب (لإعادة الحساب يدويًا بعد مراجعة التغيير):

    python3 - <<'PY'
    import hashlib, pathlib
    h = hashlib.sha256()
    for f in sorted(pathlib.Path('supabase/migrations').glob('*.sql')):
        h.update(f.name.encode()); h.update(b'\\0'); h.update(f.read_bytes()); h.update(b'\\0')
    print(h.hexdigest())
    PY
"""

import hashlib
import pathlib
import unittest

MIGRATIONS_SHA256 = "07cc4c5e2d7d81fdb9cfed4cfb4e756956639f409e64976deec72dad3a3a2c85"
MIGRATIONS_DIR = pathlib.Path("supabase/migrations")


def _digest() -> str:
    h = hashlib.sha256()
    for f in sorted(MIGRATIONS_DIR.glob("*.sql")):
        h.update(f.name.encode())
        h.update(b"\0")
        h.update(f.read_bytes())
        h.update(b"\0")
    return h.hexdigest()


class MigrationsPinTest(unittest.TestCase):
    def test_pinned_migrations_digest(self) -> None:
        """بصمة المجلد مطابقة للبصمة المراجَعة — لا تغيير صامت على إنتاجنا."""
        self.assertEqual(
            _digest(),
            MIGRATIONS_SHA256,
            "supabase/migrations/ تغيّرت. كل ملف هنا يُنفَّذ على قاعدة الإنتاج "
            "عبر تكامل GitHub (Deploy to production). إن كان التغيير مقصودًا "
            "ومراجَعًا: حدّث MIGRATIONS_SHA256 في هذا الملف ضمن الـPR نفسه "
            "(طريقة الحساب في ترويسة الملف). وإن لم يكن: أوقف — ما تراه هو "
            "ما سيصل للإنتاج.",
        )

    def test_migrations_are_ordered_sql_files(self) -> None:
        """الترتيب الزمني شرط تطبيق الترحيلات — لا فراغات في الأسماء المكرّرة."""
        names = sorted(f.name for f in MIGRATIONS_DIR.glob("*.sql"))
        self.assertGreater(len(names), 0)
        self.assertEqual(names, sorted(set(names)), "أسماء مكرّرة في supabase/migrations/")
        for name in names:
            self.assertRegex(name, r"^\d{14}_[a-z0-9_]+\.sql$", f"اسم ترحيل غير منضبط: {name}")


if __name__ == "__main__":
    unittest.main()
