import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  COMPONENT_ROWS,
  GROUP_LABELS,
  LIVE_UPDATE_2026,
  LIVE_UPDATE_CAPTURED_AT,
  LIVE_UPDATE_EVIDENCE,
  LIVE_UPDATE_SCOPE,
  GROUP_OF,
  PAGE_KINDS,
  REPORT,
  SOURCE_PDF,
  TOOL_COMMAND,
  UNVERIFIED_ROWS,
  VERIFIED_COUNT,
  ZONES,
  buildComponentRows,
  buildExportDocument,
  pickDocumentPage,
  rowsByGroup,
  verifyTally,
} from '@/lib/manusDoc';
import { HALLMARKS } from '@/data/manusTourData';

/**
 * حارس صفحة «جولة Manus» (/manus-tour).
 *
 * الغرض ليس «تغطية» ملف عرض، بل تثبيت عقد الصدق الذي تحمله الصفحة:
 *   1. الأرقام المعروضة تأتي من التقرير المولّد، لا من كتابة يدوية.
 *   2. ما لا دليل له يبقى «غير متحقَّق» ولا يُحسب متحقَّقاً.
 *   3. التقرير الملتزم هو ما تُنتجه الأداة **الآن** من المستند الملتزم
 *      (بايثون على الملف نفسه) — فلا تتقادم الصفحة بصمت.
 *   4. التصدير للحزمة HTML بلا شبكة ولا سكربت ولا صورة.
 *
 * القاعدة: كل توكيد هنا يمكن إعادة إنتاجه بالأمر المذكور في TOOL_COMMAND.
 */

const ROOT = process.cwd();

describe('the committed report is what the tool produces from the committed PDF', () => {
  const python =
    process.platform === 'win32' ? 'python' : 'python3';

  it(`the source document exists at ${SOURCE_PDF}`, () => {
    const bytes = readFileSync(`${ROOT}/${SOURCE_PDF}`);
    expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(existsSync(`${ROOT}/${SOURCE_PDF}`)).toBe(true);
  });

  it('regenerating the report from the PDF matches the committed JSON byte-for-byte', () => {
    // لا شبكة ولا اعتماديات: بايثون القياسي على ملف داخل الشجرة.
    const output = execFileSync(python, ['tools/manus_pdf_inventory.py', '--pdf', SOURCE_PDF, '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    const regenerated = JSON.parse(output);
    const committed = JSON.parse(readFileSync(`${ROOT}/src/data/manusPdfReport.json`, 'utf8'));
    // التواقيع الزمنية أو المسارات المطلقة لا تدخل التقرير أصلاً؛ والاختبار يثبته.
    expect(regenerated).toEqual(committed);
  });

  it('the documented regeneration command is the one the test runs', () => {
    expect(TOOL_COMMAND).toContain('tools/manus_pdf_inventory.py');
    expect(TOOL_COMMAND).toContain(SOURCE_PDF);
    expect(TOOL_COMMAND).toContain('src/data/manusPdfReport.json');
  });

  it('scope guard passed for this document (no transcribed third-party UI)', () => {
    expect(REPORT.scope_audit.verdict).toBe('allow');
    expect(REPORT.scope_audit.blocking).toEqual([]);
    // الصور المضمّنة في ملف التصميم ممنوعة النقل؛ العدد المعلن صفر أو موثّق.
    expect(REPORT.totals.images).toBe(0);
  });
});

describe('the page numbers come from the report, not from a table', () => {
  it('has seven pages, each with a human-facing purpose', () => {
    expect(REPORT.pages).toHaveLength(7);
    for (const page of REPORT.pages) {
      expect(PAGE_KINDS.find((row) => row.page === page.index), `page ${page.index}`).toBeTruthy();
      expect(page.heading.length).toBeGreaterThan(0);
      expect(page.chars).toBeGreaterThan(0);
    }
  });

  it('picks the richest page with the documented rule (chars + 2×draw ops)', () => {
    const scores = REPORT.pages.map((page) => ({
      index: page.index,
      chars: page.chars,
      draw_ops: page.draw_ops,
    }));
    const pick = pickDocumentPage(scores);
    const best = scores.reduce((a, b) => (b.chars + 2 * b.draw_ops > a.chars + 2 * a.draw_ops ? b : a));
    expect(pick).toBe(best.index);
    expect(pick).toBe(REPORT.document_page);
  });

  it('handles the empty list without inventing a page', () => {
    expect(pickDocumentPage([])).toBe(1);
    expect(pickDocumentPage([{ index: 4, chars: 10, draw_ops: 1 }])).toBe(4);
  });
});

describe('inventory: verified means text evidence, nothing else', () => {
  it('verified rows always carry a page and a matched phrase', () => {
    for (const row of COMPONENT_ROWS.filter((entry) => entry.verified)) {
      expect(row.page, row.id).toBeGreaterThan(0);
      expect(row.evidence, row.id).toBeTruthy();
    }
  });

  it('unverified rows carry neither page nor evidence', () => {
    for (const row of UNVERIFIED_ROWS) {
      expect(row.page, row.id).toBeNull();
      expect(row.evidence, row.id).toBeNull();
    }
    expect(VERIFIED_COUNT + UNVERIFIED_ROWS.length).toBe(COMPONENT_ROWS.length);
  });

  it('the declared count equals the report, and is below the sent label count', () => {
    const described = REPORT.inventory.filter((row) => row.status === 'described').length;
    expect(VERIFIED_COUNT).toBe(described);
    // الصدق يقتضي أن يعلن الجرد ما فشل في إثباته، لا أن يطابق كل تسمية.
    expect(VERIFIED_COUNT).toBeLessThan(REPORT.labels_total);
  });

  it('sent labels are split honestly between matched and paraphrased', () => {
    const matched = REPORT.labels.verified.length;
    const paraphrased = REPORT.labels.unverified.length;
    expect(matched + paraphrased).toBe(REPORT.labels_total);
    expect(paraphrased).toBeGreaterThan(0);
    // كل تسمية مطابقة لها صفحة، والوصفية لا صفحة لها.
    for (const row of REPORT.labels.verified) expect(row.page).toBeGreaterThan(0);
  });

  it('every row has a known group, and every group is labelled', () => {
    for (const row of COMPONENT_ROWS) {
      expect(GROUP_OF[row.id], `missing group for ${row.id}`).toBeTruthy();
      expect(GROUP_LABELS[row.group], `missing label for ${row.group}`).toBeTruthy();
    }
    const grouped = rowsByGroup();
    expect(grouped).toHaveLength(4);
    expect(grouped.reduce((sum, entry) => sum + entry.rows.length, 0)).toBe(COMPONENT_ROWS.length);
  });

  it('buildComponentRows is a pure projection with no hidden defaults', () => {
    const again = buildComponentRows();
    expect(again).toEqual(COMPONENT_ROWS);
    expect(again).not.toBe(COMPONENT_ROWS);
  });
});

describe('the tour content uses only our own wording', () => {
  it('zone order follows Arabic reading order, not the English screenshot', () => {
    expect(ZONES.map((zone) => zone.id)).toEqual(['sidebar', 'conversation', 'computer']);
    expect(ZONES.map((zone) => zone.order)).toEqual([1, 2, 3]);
  });

  it('every editorial claim points at a page that exists', () => {
    const pages = new Set(REPORT.pages.map((page) => page.index));
    for (const mark of HALLMARKS) expect(pages.has(mark.page), mark.id).toBe(true);
  });

  it('verdict tallies are derived, and the table keeps the three kinds', () => {
    const tally = verifyTally();
    expect(tally.derived).toBeGreaterThan(0);
    expect(tally.quoted).toBeGreaterThan(0);
    expect(tally.nonvisual).toBeGreaterThan(0);
    expect(tally.derived + tally.quoted + tally.nonvisual).toBe(3);
  });
});

describe('the review export is self-contained', () => {
  const html = buildExportDocument();

  it('is a UTF-8 RTL document with no network, script, image or inline event', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('<meta charset="utf-8">');
    for (const forbidden of ['<script', '<img', 'src="http', "src='http", 'href="http', `href='http`, 'onerror=', 'onclick=']) {
      expect(html.includes(forbidden), forbidden).toBe(false);
    }
  });

  it('carries every verified row as a page reference and every unverified one as a label', () => {
    expect(html).toContain(`(${VERIFIED_COUNT}/${COMPONENT_ROWS.length}`);
    for (const row of UNVERIFIED_ROWS.slice(0, 5)) {
      expect(html).toContain(row.label);
    }
    expect(html).toContain('غير متحقَّق');
  });

  it('escapes angle brackets that come from the document headings', () => {
    // العناوين تأتي من PDF؛ نُحقن عمداً عنواناً بخاصية كسر الوسم ونتأكد
    // أنه يخرج مُهرَّباً، لا أن نكتفي بالحالة السعيدة الحالية.
    const injected = REPORT.pages[0];
    const original = injected.heading;
    try {
      injected.heading = '<img src=x onerror=alert(1)>';
      const output = buildExportDocument();
      expect(output).not.toContain('<img src=x');
      expect(output).toContain('&lt;img src=x onerror=alert(1)&gt;');
    } finally {
      injected.heading = original;
    }
  });
});

describe('طبقة التحديث الحي (مانوس 2.0) — مصدر ثانٍ مؤرخ لا يمس طبقة الـPDF', () => {
  it('كل صف له مصدر رسمي حي وتاريخ لقطة موثق في اسم ملف الدليل', () => {
    expect(LIVE_UPDATE_CAPTURED_AT).toBe('2026-12-13');
    expect(LIVE_UPDATE_EVIDENCE).toBe(
      `docs/evidence/manus-2-live-capture-${LIVE_UPDATE_CAPTURED_AT}.md`,
    );
    expect(existsSync(LIVE_UPDATE_EVIDENCE)).toBe(true);
    const ids = new Set<string>();
    for (const row of LIVE_UPDATE_2026) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
      expect(row.sourceUrl).toMatch(/^https:\/\/manus\.im\//);
      expect(row.areaAr.length).toBeGreaterThan(3);
      expect(row.claimAr.length).toBeGreaterThan(40);
    }
    expect(ids.size).toBe(LIVE_UPDATE_2026.length);
    expect(ids.size).toBeGreaterThanOrEqual(10);
  });

  it('أرقام الأسعار الأولية تأتي من صفحة الأسعار الرسمية نفسها', () => {
    const joined = LIVE_UPDATE_2026.map((r) => `${r.areaAr} ${r.claimAr}`).join(' ');
    expect(joined).toContain('Cascade');
    expect(joined).toContain('4,000');
    expect(joined).toContain('40,000');
    expect(joined).toContain('300');
    expect(joined).toContain('Cloud Computer');
  });

  it('حدود الطبقة معلنة: حارس الـPDF وحقيقة عدادات الأسعار', () => {
    expect(LIVE_UPDATE_SCOPE.length).toBeGreaterThanOrEqual(3);
    const scope = LIVE_UPDATE_SCOPE.join(' ');
    expect(scope).toContain('manus:check');
    expect(scope).toContain('عدادات متحركة');
    expect(scope).toContain('ادعاءات ناشر');
  });
});
