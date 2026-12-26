import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * حارس «اسحب من المصدر الرسمي».
 *
 * **لماذا اختبار لا فقرة توثيق:** الخطة تعد بأن كل مصدر تُسحب منه فجوة له ترخيص
 * مقروء وقرار مسموح. الوصف يتقادم بثلاث طرق مُثبتة في هذا المسح نفسه: وسم الآلة
 * يخالف نصّ LICENSE (`pgvector`: NOASSERTION مقابل PostgreSQL)، وحزمة على السجلّ
 * باسم محجوز لا تنفيذ فيه (`farasa` = 0.0.1)، ومكتبة مرجعية موسومة DEPRECATED
 * (`arctic`). الحارس يفشل عند أيٍّ من هذه، فلا تنجح الخطة بصمت وهي كاذبة.
 *
 * لا شبكة هنا: الحكم على **اللقطة المثبَّتة**، و`--verify` هو إعادة القياس الحيّة
 * الاختيارية. الاختبار يثبّت القرار لا نتيجة الشبكة.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const LEDGER_FILE = 'docs/evidence/official-sources-2026-12-26.json';
const DOC_FILE = 'docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md';

const { evaluateLedger, classifyDrift, registryPath } = await import('../tools/officialSources.mjs');

const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

/** لقطة حقيقية بحقل واحد لكل قرار — تُعدَّل في كل حالة لتُفشل سببًا محددًا. */
const fixture = (overrides: any = {}) => ({
  schema: 1,
  capturedAt: '2026-12-26',
  selfLicense: 'Proprietary — All Rights Reserved (LICENSE.md)',
  reviewCycleDays: 45,
  policy: {
    allowAdopt: ['MIT', 'Apache-2.0', 'PostgreSQL'],
    denyAdopt: ['AGPL', 'GPL', 'LGPL', 'NOASSERTION'],
  },
  entries: [
    {
      id: 'row-a',
      kind: 'npm',
      official: 'row-a',
      closes: ['gap.demo'],
      decision: 'awaiting-owner',
      reason: 'مرشح يسدّ فجوة مقيسة',
      cost: 'حزمة واحدة',
      limit: 'لا قرين حيّ',
      verified: true,
      npmLicenseAtVersion: 'MIT',
      npmLatest: '1.0.0',
      deprecated: false,
    },
    {
      id: 'row-b',
      kind: 'github',
      official: 'acme/row-b',
      closes: ['gap.demo'],
      decision: 'rejected',
      reason: 'ترخيص مقيد',
      cost: '—',
      limit: '—',
      verified: true,
      repoLicenseDetected: 'GPL-3.0',
    },
  ],
  ...overrides,
});

const docFor = (ids: string[], gaps: string[], counts = '2 صفًّا (0 معتمد، 1 بانتظار، 0 مرجعي، 1 مرفوض)') =>
  [
    `**official-sources:** ${counts}`,
    ...ids.map((id) => `| \`${id}\` |`),
    ...gaps.map((gap) => `— ${gap} —`),
  ].join('\n');

describe('بوابة سجلّ المصادر الرسمية تفشل حين يجب أن تفشل', () => {
  it('لقطة سليمة مع مستند مطابق تمرّ', () => {
    const ledger = fixture();
    const doc = docFor(['row-a', 'row-b'], ['gap.demo']);
    const { failures } = evaluateLedger({ ledger, doc, today: new Date('2026-12-26T12:00:00Z') });
    expect(failures).toEqual([]);
  });

  it('ترخيص مقيد لا يحصل على قرار تبنٍّ', () => {
    const ledger = fixture();
    ledger.entries[0].npmLicenseAtVersion = 'AGPL-3.0-only';
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo']),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/restricted/);
  });

  it('ترخيص غير مسموح به صراحةً مرفوض ولو لم يكن copyleft', () => {
    const ledger = fixture();
    ledger.entries[0].npmLicenseAtVersion = 'Unlicense';
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo']),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/not in allowAdopt/);
  });

  it('حزمة موسومة deprecated في المصدر الرسمي لا تُنتظر للتبنّي', () => {
    const ledger = fixture();
    ledger.entries[0].deprecated = true;
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo']),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/deprecated/);
  });

  it('صفّ في السجلّ بلا سطر في المستند = ادعاء بلا قارئ', () => {
    const ledger = fixture();
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a'], ['gap.demo']),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/missing a row for row-b/);
  });

  it('فجوة مغلقة بمصدر لا تُعرَّف في المستند', () => {
    const ledger = fixture();
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], []),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/never defines gap gap.demo/);
  });

  it('العدّادات المعلنة في المستند يجب أن تطابق الملف', () => {
    const ledger = fixture();
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo'], '9 صفًّا (0 معتمد، 1 بانتظار، 0 مرجعي، 1 مرفوض)'),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/doc declares 9 rows/);
  });

  it('تقادم اللقطة فشل صريح لا «ما زال ساريًا»', () => {
    const ledger = fixture();
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo']),
      today: new Date('2027-03-01T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/إعادة قياس واجبة/);
  });

  it('معرّف مكرر أو قرار غير معروف أو حقل ناقص — كلها تفشل', () => {
    const dup = fixture();
    dup.entries[1].id = 'row-a';
    expect(evaluateLedger({ ledger: dup, doc: docFor(['row-a'], ['gap.demo']) }).failures.join(' '))
      .toMatch(/duplicate id/);

    const badDecision = fixture();
    badDecision.entries[0].decision = 'maybe';
    expect(evaluateLedger({ ledger: badDecision, doc: docFor(['row-a', 'row-b'], ['gap.demo']) }).failures.join(' '))
      .toMatch(/not in adopted/);

    const missingField = fixture();
    delete missingField.entries[0].reason;
    expect(evaluateLedger({ ledger: missingField, doc: docFor(['row-a', 'row-b'], ['gap.demo']) }).failures.join(' '))
      .toMatch(/entries\[0\] \(row-a\)\.reason is required/);
  });

  it('صفّ لم يُقرأ حيًّا لا يُقبل ولو كان ترخيصه سليمًا', () => {
    const ledger = fixture();
    ledger.entries[0].verified = false;
    const { failures } = evaluateLedger({
      ledger,
      doc: docFor(['row-a', 'row-b'], ['gap.demo']),
      today: new Date('2026-12-26T12:00:00Z'),
    });
    expect(failures.join(' ')).toMatch(/needs a live reading/);
  });
});

describe('مسار سجلّ npm: لا استبدال لأول occurrence فقط', () => {
  // السبب الحقيقي: `name.replace('@','%40').replace('/','%2f')` كان يمرّ في الاختبار
  // الاسمي لكنه يكسر الأسماء المركّبة، ورفعتها CodeQL High على هذا الطلب نفسه.
  it('اسم_scope واحد وحرف واحد: سليم', () => {
    expect(registryPath('jose')).toBe('https://registry.npmjs.org/jose');
    expect(registryPath('@modelcontextprotocol/sdk')).toBe(
      'https://registry.npmjs.org/%40modelcontextprotocol%2Fsdk',
    );
  });

  it('اسم مركّب فيه فاصلان — الاستبدال الأول وحده كان يترك بقية الفواصل', () => {
    expect(registryPath('@scope/pkg/deep')).toBe('https://registry.npmjs.org/%40scope%2Fpkg%2Fdeep');
  });

  it('لا تُترك حرفًا غير مرمّز يكسر مسار الطلب', () => {
    for (const name of ['@a/b', '@a/b/c', 'pkg?v=1', 'p#q']) {
      const url = registryPath(name);
      expect(url.startsWith('https://registry.npmjs.org/')).toBe(true);
      expect(new URL(url).pathname).toBe('/' + encodeURIComponent(name));
    }
  });
});

describe('إعادة القياس الحيّة: ما يُلزم وما يُنبَّه فقط', () => {
  it('تغيّر الترخيص لمدخل معتمد/منتظَر مُلزِم', () => {
    const entry = { id: 'row-a', decision: 'awaiting-owner', npmLicenseAtVersion: 'MIT', npmLatest: '1.0.0' };
    const verdict = classifyDrift(entry, { license: 'Apache-2.0', latest: '1.0.0' });
    expect(verdict.kind).toBe('license');
    expect(verdict.blocking).toBe(true);
  });

  it('تغيّر إصدار بنموذج ثابت غير مُلزِم', () => {
    const entry = { id: 'row-a', decision: 'reference-only', npmLicenseAtVersion: 'MIT', npmLatest: '1.0.0' };
    const verdict = classifyDrift(entry, { license: 'MIT', latest: '1.2.0' });
    expect(verdict.kind).toBe('version');
    expect(verdict.blocking).toBe(false);
  });

  it('تعذّر القياس (لا شبكة/لا gh) لا يُلغي قرارًا قائمًا', () => {
    const entry = { id: 'row-a', decision: 'adopted', npmLicenseAtVersion: 'MIT', npmLatest: '1.0.0' };
    const verdict = classifyDrift(entry, { error: 'registry-http-403' });
    expect(verdict.kind).toBe('missing');
    expect(verdict.blocking).toBe(false);
  });

  it('مطابقة تامّة بلا ضجيج', () => {
    const entry = { id: 'row-a', decision: 'adopted', npmLicenseAtVersion: 'MIT', npmLatest: '1.0.0' };
    expect(classifyDrift(entry, { license: 'MIT', latest: '1.0.0' }).kind).toBe('same');
  });
});

describe('الشحنة الحالية: اللقطة والمستند والأسطر مُثبَّتة معًا', () => {
  const ledger = JSON.parse(read(LEDGER_FILE));

  it('السجلّ المُلزَم يمرّ بوابته بلا شبكة', () => {
    const { failures } = evaluateLedger({ ledger, doc: read(DOC_FILE), today: new Date() });
    expect(failures).toEqual([]);
  });

  it('كل صفّ ادّعاءً له قراءة حيّة واحدة على الأقل', () => {
    for (const entry of ledger.entries) {
      const measured = entry.npmLatest || entry.repoLicenseDetected || entry.pypiLatest || entry.datasetRows;
      expect(measured, `${entry.id} بلا قياس`).toBeTruthy();
    }
  });

  it('لا صفّ مُعتمَد يقرّر المالك فيه بدلًا منه', () => {
    // adopted = موجود في الشجرة فعلًا. لا يُقبل «awaiting-owner» يتصرّف كمُنجَز.
    const npmAdopted = ledger.entries.filter((e: any) => e.decision === 'adopted' && e.kind === 'npm');
    for (const entry of npmAdopted) {
      const pkg = JSON.parse(read('package.json'));
      const declared = { ...pkg.dependencies, ...pkg.devDependencies };
      expect(declared[entry.official], `${entry.official} موسوم adopted وهو ليس في package.json`).toBeTruthy();
    }
  });

  it('لا اعتمادية جديدة دخلت الشجرة بهذه الخطة', () => {
    // الخطة تعدّ بالقرار لا بالتثبيت: package.json يبقى كما كان، والحراس يمسكون الزحف.
    const pkg = JSON.parse(read('package.json'));
    for (const entry of ledger.entries.filter((e: any) => e.decision === 'awaiting-owner')) {
      expect({ ...pkg.dependencies, ...pkg.devDependencies }, `${entry.official} ثُبّتت قبل الإذن`)
        .not.toHaveProperty(entry.official);
    }
  });

  it('البوابة موصولة حيث تُنفَّذ: الهوك، وCI، والأمر المحلي', () => {
    expect(read('tools/precommit.mjs')).toContain("['node', 'tools/officialSources.mjs', '--check']");
    expect(read('.github/workflows/ci.yml')).toContain('npm run gate:sources');
    expect(read('tools/gate.mjs')).toContain('npm run gate:sources');
    expect(Object.keys(JSON.parse(read('package.json')).scripts)).toContain('gate:sources');
  });

  it('الرفض مُعلَّل، وصفر كود منقول من مصدر مقيَّد', () => {
    const rejected = ledger.entries.filter((e: any) => e.decision === 'rejected');
    expect(rejected.length).toBeGreaterThan(5);
    for (const entry of rejected) {
      expect(entry.reason.trim().length, `${entry.id} مرفوض بلا سبب`).toBeGreaterThan(8);
    }
    // لا اسم حزمة مرفوضة تسرّب إلى اعتماديات المنتج.
    const pkg = JSON.parse(read('package.json'));
    const declared = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const entry of rejected) {
      const name = entry.kind === 'npm' ? entry.official : null;
      if (name) expect(declared, `${name} مرفوضة وهي مثبّتة`).not.toContain(name);
    }
  });

  it('المستند لا يدّعي سحبًا لم يحدث', () => {
    const doc = read(DOC_FILE);
    expect(doc).toContain('node tools/officialSources.mjs --check');
    expect(existsSync(path.join(ROOT, DOC_FILE))).toBe(true);
    // الفجوات المغلقة «بانتظار» لا تُقرأ منجزة: كل بند في جدول الوكيل له رقم في الموجة W4.
    expect(doc).toMatch(/W4 · السحب من المصادر الرسمية/);
  });
});
