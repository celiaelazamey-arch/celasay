# تقرير التحقق الحي — 15 ديسمبر 2026 (البند [3])

- **الفرع:** `arena/b81845cb-celasay` (من `48d8b500`)
- **نوع المستند:** سجل محاولات حيّة صريحة + وسم `untested-live` — لا يُكتب «تم» على ما لم يُقَس.
- **البيئة:** رملية Arena — المصرَّح بشبكتها outbound: `github.com` · `codeload.github.com` · `api.github.com` · `registry.npmjs.org` · `pypi.org` · `files.pythonhosted.org` **فقط**.

---

## 1) المحاولات الحيّة الثلاث — كلها `untested-live` (حُجبت لا فُنِّدت)

| # | المحاولة | الأمر | النتيجة الحرفية | الحكم |
|---|---|---|---|---|
| 1 | تحديث فهرس القرآن من المصدر الحي | `python3 tools/surahquran_engine.py --update` | `update failed: <urlopen error TLS/SSL connection has been closed (EOF)>` + ملاحظة الأداة نفسها: «--update needs direct network access to surahquran.com» | **`untested-live`** — النطاق `surahquran.com` خارج المصرَّح به |
| 2 | تحديث مرآة الأسطورة من المصدر الحي | `python3 tools/legends_mirror.py --update` | `update failed: <urlopen error TLS/SSL connection has been closed (EOF)>` + «--update needs direct network access to codingmirror.com» | **`untested-live`** — النطاق `codingmirror.com` خارج المصرَّح به |
| 3 | قياس `/api/health` الحي ومسار purge عليه | `curl -sS https://celasay.vercel.app/api/health` | `curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL` · HTTP `000` | **`untested-live`** — `celasay.vercel.app` خارج المصرَّح به؛ **لا يُexecute أي purge من هذه البيئة** |

**الحصيلة:** صفر نجاحات حيّة مدّعاة، وثلاثة أسماء مُصنَّفة `untested-live` بدليل محفوظ (أعلاه). لا يُنفَّذ `purge` أبداً من البيئة الحالية — والمسار الحيّ للتجربة موصوف في §4.

## 2) ما أُنفَّذ فعلياً Offline (أُخضر — نُفِّذ الآن)

| الفحص | الأمر | النتيجة |
|---|---|---|
| بناء فهرس القرآن بايتًا ببايت | `python3 tools/surahquran_engine.py --check` | `OK` · 114 سورة · 6236 آية · digest `9a40f7bb…97a5af` · exit 0 |
| بناء مرآة الأسطورة بايتًا ببايت | `python3 tools/legends_mirror.py --check` | `OK` · 12 أسطورة · كل درس مربوط بمرساة · digest `2d383cb5…7a94e` · exit 0 |
| اختبارات المحركين (بايثون) | `python3 -m unittest tests.test_surahquran_engine tests.test_legends_mirror` | `Ran 23 tests … OK` |
| بوابات المسار والمعاينة والتوكن (Vitest) | `npx vitest run tests/purge{Route,PreviewSql,UserData,Token,Control,Generation}.test.ts tests/{surahquran,legendsMirror}.test.ts` | `8 files · 101 passed` |

**ما تثبته هذه الفحوصات:** أن ما يُبنى من اللقطات المخزَّنة صحيح ومتطابق ومسارات purge ومعاينتها (`preview_user_data` · hash الهدف · توكن التأكيد · `execute_previewed_purge`) مغطّاة تشغيلياً. **ما لا تثبته:** أي اتصال حيّ — وهذا موصوف بـ`untested-live` أعلاه بلا استثناء.

## 3) وسم `untested-live` الصريح (الموجود في الشجرة بعد هذا التقرير)

| الادّعاء | الوسم | أين |
|---|---|---|
| `--update` الحي لـ`surahquran_engine` | `untested-live` | هذا التقرير §1 · `README.md` صف «surahquran.com snapshot» («the live --update path … unexercised») |
| `--update` الحي لـ`legends_mirror` | `untested-live` | هذا التقرير §1 · `README.md` صف «Legends mirror» |
| تنفيذ purge الحي على قاعدة إنتاجية (`purge_preview` ثم execute) | `untested-live` | هذا التقرير §1 · `docs/PURGE-CONTROLLED-OPS-AR.md` |
| قياس `/api/health` الحي من هذه البيئة | `untested-live` | هذا التقرير §1 (بوابة `postDeployVerify` تقيسه من CI عند كل نشر — هي المُقِيس المعتمَد) |

## 4) مسار تحويل `untested-live` → مُتحقَّق (للمالك، من جهاز بشبكة)

```bash
# 1) تحديث الفهارس من مصادرها الحيّة (يغيّر الملفات ثم أعد البناء):
python3 tools/surahquran_engine.py --update && python3 tools/surahquran_engine.py --check
python3 tools/legends_mirror.py --update    && python3 tools/legends_mirror.py --check

# 2) قياس الإنتاج الحي (قراءة فقط):
curl -sS https://celasay.vercel.app/api/health | jq '{sha:.commitSha, signup:.checks.signupOpen, project:.checks.supabaseProject}'

# 3) تجربة purge الحقيقية — بحساب تجريبي مُستَهلك فقط، وعلم مؤقت:
#    في Vercel: PURGE_OPS_ENABLED=true (Preview فقط إن أردت أولاً)
#    POST /api/supabase/purge  (preview) → تحقق من الأهداف → POST بالتأكيد
#    ثم أعد PURGE_OPS_ENABLED=false فوراً. لا تجربة على حساب المالك.
```

بعد نجاح أيٍّ منها: انقل السطر من `untested-live` إلى «مُتحقَّق — بتاريخ…» في هذا الملف وفي الجدول أعلاه، وأضف النتيجة إلى `docs/PRODUCTION-ITEMS-TRACKER-AR.md` صف [3].
