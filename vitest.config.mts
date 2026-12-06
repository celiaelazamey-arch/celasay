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
      // حارس انحدار صريح: التغطية اليوم (47 ملفاً، 573 اختباراً، Node 22/24/26)
      // هي 89.88% statements · 80.26% branches · 91.06% functions · 92.77% lines.
      // العتبات موضوعة أسفلها بهامش يتحمّل فروق عدّ V8 بين نسخ Node، لكنها
      // تمنع الانحدار الصامت: أي إسقاط حقيقي يُفشل `npm run test:coverage`.
      // مصدر الحقيقة للتشغيل: `.github/workflows/ci.yml` (خطوة Coverage thresholds).
      thresholds: {
        statements: 87,
        branches: 77,
        functions: 89,
        lines: 90,
      },
    },
  },
});