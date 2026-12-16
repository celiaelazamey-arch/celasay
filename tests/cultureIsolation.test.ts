import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * [9] حارس عزلة طبقة الثقافة — شرط القلع المسبق.
 *
 * القاعدة: الوصولات الثقافية (src/lib/<accessor>.ts + بياناتها) أوراق **صفر
 * مستوردين خارج مسارات الثقافة**. ما دام هذا صحيحاً، فصل المسارات إلى
 * `celasay-culture` عملية حذف ميكانيكية لا ت重构 في النواة.
 *
 * والاستثناءان المعلنان (quranCharter · sunnah) ليسا ثقافة: يخدمان الوكيل
 * والمسار الأساسي، وهما **اقتران مقيس** يثبته الاختبار كي تبقى خطة القطع
 * صادقة — إن زال الاقتران وجب تحديث docs/CULTURE-SPLIT-PLAN-AR.md، وإن ظهر
 * مستورد جديد لأي ورقة ثقافية سقط هذا الحارس قبل أن يسقط البناء.
 */

const ROOT = process.cwd();
const CULTURE_ROUTES = ['quran', 'legends', 'learn', 'system'] as const;
const CULTURE_ACCESSORS = [
  'aiHistory',
  'aiRoadmap',
  'elzeroJourney',
  'legendLaws',
  'legendsMirror',
  'surahquran',
  'neuralNetwork',
  'rightTool',
] as const;

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      collectSourceFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      acc.push(full);
    }
  }
  return acc;
}

const ALL_SRC = collectSourceFiles(join(ROOT, 'src'));
const isCultureRoute = (file: string) =>
  CULTURE_ROUTES.some(route => file.includes(join('src', 'app', route)));

describe('culture accessors are leaves — the cutover precondition', () => {
  for (const accessor of CULTURE_ACCESSORS) {
    it(`@/lib/${accessor} is imported only by culture routes`, () => {
      const importers = ALL_SRC.filter(file =>
        readFileSync(file, 'utf8').includes(`from '@/lib/${accessor}'`)
      );
      const outside = importers.filter(file => !isCultureRoute(file));
      expect(
        outside,
        `moving ${accessor} to celasay-culture would break: ${outside.join(', ')}`
      ).toEqual([]);
      expect(importers.length, `${accessor} should be used somewhere`).toBeGreaterThan(0);
    });
  }
});

describe('declared couplings that the split plan must resolve', () => {
  // الاستثناءان: ليسا ثقافة — يخدمان الوكيل والنواة. وجودهما مقيس هنا كي لا
  // تُكتب خطة القطع على افتراض زوالهما.
  it('quranCharter is still a core dependency (agent + home) — plan §3', () => {
    const coreImporters = ALL_SRC.filter(
      file =>
        readFileSync(file, 'utf8').includes("from '@/lib/quranCharter'") &&
        !isCultureRoute(file)
    );
    expect(coreImporters.length).toBeGreaterThan(0);
    expect(coreImporters.some(f => f.includes(join('src', 'app', 'api')))).toBe(true);
  });

  it('sunnah is still a core dependency (agent route / offline queue) — plan §3', () => {
    const coreImporters = ALL_SRC.filter(
      file =>
        readFileSync(file, 'utf8').includes("from '@/lib/sunnah'") &&
        !isCultureRoute(file)
    );
    expect(coreImporters.length).toBeGreaterThan(0);
    expect(
      coreImporters.some(
        f => f.includes(join('src', 'app', 'api')) || f.includes('offlineQueue')
      )
    ).toBe(true);
  });
});
