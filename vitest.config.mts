import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': new URL('./src/', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // بلا `include`، تُحسب فقط الملفات التي يستوردها اختبار. المكوّنات —
      // وأكبرها 1297 سطرًا — لا يراها أي اختبار، فكانت خارج الحساب تمامًا.
      // إدراجها هنا يكشف الرقم الحقيقي بدلاً من رقم يبدو أفضل لأنه أصغر نطاقًا.
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        '**/*.d.ts',
        '**/*.test.*',
        '**/*.config.*',
        'src/app/**/layout.tsx',
        'src/app/**/error.tsx',
        'src/app/**/not-found.tsx',
      ],
      // حارس انحدار صريح: التغطية اليوم (47 ملفاً، 573 اختباراً، Node 22/24/26)
      // هي 89.88% statements · 80.26% branches · 91.06% functions · 92.77% lines.
      // العتبات موضوعة أسفلها بهامش يتحمّل فروق عدّ V8 بين نسخ Node، لكنها
      // تمنع الانحدار الصامت: أي إسقاط حقيقي يُفشل `npm run test:coverage`.
      // مصدر الحقيقة للتشغيل: `.github/workflows/ci.yml` (خطوة Coverage thresholds).
      // الأرقام قبل إدراج المكوّنات: 89.9 / 80.3 / 91.1 / 92.8 — ولم تكن تشمل
      // أي مكوّن. بعد الإدراج قِيست 65.35 / 51.21 / 52.34 / 67.44. الانخفاض
      // كشفٌ لا انحدار: النطاق توسّع، ولم يسقط شيء كان يمرّ.
      //
      // العتبات مثبَّتة على المقيس الحقيقي (مقرّبًا لأسفل) بالهامش المعتاد لتفاوت
      // عدّ V8. سقف التحسين (ratchet): كل PR يرفع رقماً بعد تغطيته، ولا يخفض واحداً.
      thresholds: {
        statements: 62,
        branches: 48,
        functions: 49,
        lines: 64,
      },
    },
  },
});