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
      // حارس انحدار صريح: التغطية اليوم (45 ملفاً، 555 اختباراً، Node 22/24/26)
      // هي 89.04% statements · 79.6% branches · 91.16% functions · 91.91% lines.
      // العتبات موضوعة أسفلها بهامش يتحمّل فروق عدّ V8 بين نسخ Node، لكنها
      // تمنع الانحدار الصامت: أي إسقاط حقيقي يُفشل `npm run test:coverage`.
      // مصدر الحقيقة للتشغيل: `.github/workflows/ci.yml` (خطوة Coverage thresholds).
      thresholds: {
        statements: 86,
        branches: 76,
        functions: 88,
        lines: 89,
      },
    },
  },
});