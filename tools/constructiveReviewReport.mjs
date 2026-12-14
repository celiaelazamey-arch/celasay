#!/usr/bin/env node
/**
 * constructiveReviewReport.mjs — يحوّل تقرير المراجعة القرائية المؤرشف إلى ملف
 * دليل مُولَّد تقرأه صفحة `/system`.
 *
 * لماذا مولَّد لا منسوخ: النص المعتمد يبقى في مصدر واحد
 * (`docs/evidence/constructive-review-2026-12-14.md`)، والواجهة تقرأ ناتج
 * التحويل لا نسخةً ثانية تُحرَّر باليد فتتقادم بصمت. أي تعديل على المصدر
 * يُسقط `precommit --check` حتى يُعاد التوليد.
 *
 * حتمي: لا ساعة، ولا سجل git، ولا شبكة. التاريخ مشتق من اسم ملف المصدر.
 *
 *   node tools/constructiveReviewReport.mjs --write   # اكتب ملف الدليل
 *   node tools/constructiveReviewReport.mjs --check   # قارن، وافشل عند الانحراف
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const SOURCE = 'docs/evidence/constructive-review-2026-12-14.md';
export const OUT = 'docs/evidence/constructive-review-report.json';
export const GENERATOR = 'tools/constructiveReviewReport.mjs';

const SECTION_IDS = [
  'tree',
  'numbers',
  'run-date',
  'notes',
  'verified-not-flagged',
  'positives',
  'limits',
  'seal',
];

/** صفّ واحد من جدول Markdown إلى خلايا نظيفة. */
function tableCells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

const isSeparator = (line) => /^\|[\s:|-]+\|$/.test(line.trim());

/**
 * حوّل نص التقرير إلى كتل مُهيكلة. مجموعة فرعية صريحة من Markdown فقط:
 * عنوان، نطاق، `##`، فقرات، قوائم، جداول، وكتل برمجية مسيّجة.
 * أي سطر لا ينتمي لهذه المجموعة يبقى فقرة نصية — لا يُسقط بصمت.
 */
export function parseReport(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let title = '';
  let scope = '';
  const sections = [];
  let index = -1;
  let blocks = [];
  // سطر فارغ يُنهي الفقرة المفتوحة. بدونه تُضمّ فقرتان منفصلتان في المصدر
  // إلى كتلة واحدة، فيختلف العرض عن النص المعتمد وإن بقيت كل كلماته.
  let paragraphOpen = false;

  const flush = () => {
    if (index >= 0) sections[index].blocks = blocks;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();

    if (line.startsWith('# ')) {
      title = line.slice(2).trim();
      continue;
    }
    if (line.startsWith('**النطاق:**')) {
      scope = line.replace(/^\*\*النطاق:\*\*\s*/, '').trim();
      continue;
    }
    if (line.startsWith('## ')) {
      flush();
      const heading = line.slice(3).trim();
      const matched = heading.match(/^([١-٩]+)\)\s*(.+)$/u);
      index += 1;
      blocks = [];
      sections.push({
        id: SECTION_IDS[index] ?? `section-${index + 1}`,
        number: matched ? matched[1] : String(index + 1),
        heading: matched ? matched[2].trim() : heading,
        blocks,
      });
      continue;
    }
    if (index < 0) continue;
    if (line === '' || line === '---') {
      paragraphOpen = false;
      continue;
    }

    if (line.startsWith('```')) {
      paragraphOpen = false;
      const language = line.slice(3).trim() || 'text';
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        body.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'code', language, text: body.join('\n').replace(/\n$/, '') });
      continue;
    }

    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const candidate = lines[i].trim();
        if (!isSeparator(candidate)) rows.push(tableCells(candidate));
        i += 1;
      }
      i -= 1;
      paragraphOpen = false;
      blocks.push({ type: 'table', header: rows[0] ?? [], rows: rows.slice(1) });
      continue;
    }

    if (line.startsWith('- ')) {
      const items = [];
      while (i < lines.length && lines[i].trim().startsWith('- ')) {
        items.push(lines[i].trim().slice(2).trim());
        i += 1;
      }
      i -= 1;
      paragraphOpen = false;
      blocks.push({ type: 'bullets', items });
      continue;
    }

    if (/^\d+\.\s/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      i -= 1;
      paragraphOpen = false;
      blocks.push({ type: 'numbered', items });
      continue;
    }

    if (line.startsWith('**')) {
      paragraphOpen = false;
      blocks.push({ type: 'subheading', text: line });
      continue;
    }

    // الفقرات المتجاورة بلا فاصل تُضمّ؛ والسطر الفارغ يُنهيها (أعلاه).
    const previous = blocks[blocks.length - 1];
    if (paragraphOpen && previous && previous.type === 'paragraph') previous.text += ` ${line}`;
    else blocks.push({ type: 'paragraph', text: line });
    paragraphOpen = true;
  }
  flush();

  const date = SOURCE.match(/(\d{4}-\d{2}-\d{2})\.md$/)?.[1] ?? '';
  return {
    schemaVersion: 1,
    source: SOURCE,
    generator: GENERATOR,
    sourceSha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
    title,
    scope,
    reviewedAt: date,
    mode: 'read-only',
    sectionCount: sections.length,
    sections,
  };
}

export function build() {
  return parseReport(readFileSync(SOURCE, 'utf8'));
}

export function serialize(report) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

function main(argv) {
  const check = argv.includes('--check');
  const bytes = serialize(build());
  if (check) {
    let current = null;
    try {
      current = readFileSync(OUT, 'utf8');
    } catch {
      current = null;
    }
    if (current !== bytes) {
      console.error(`${OUT}: drift — run node ${GENERATOR} --write`);
      return 1;
    }
    console.log(`${OUT}: current`);
    return 0;
  }
  writeFileSync(OUT, bytes);
  console.log(`${OUT}: written (${build().sectionCount} sections)`);
  return 0;
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  process.exit(main(process.argv.slice(2)));
}
