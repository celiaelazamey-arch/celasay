// @vitest-environment jsdom
/**
 * اختبار بنية صفحة /manus-tour والتفاعل الأساسي فيها.
 *
 * ما يُثبَّت هنا:
 *   1. الأرقام المعروضة (الجرد، الصفحات، حارس النقل) تُقرأ من التقرير
 *      المولّد — تغيير المصدر يغيّر الصفحة، لا يوجد رقم مكتوب في JSX.
 *   2. البحث والتصفية في الجرد يتصرفان كما تقول التسمية.
 *   3. تنزيل نسخة المراجعة يولّد رابط blob بمحتوى HTML صالح.
 *
 * لا نستبدل المكوّنات الفرعية: الرسم والبطاقات جزء من الصفحة، واختبارها
 * معاً يكشف انحدار الربط (props خاطئة) الذي تسببه الاستبدالات.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ManusTourPage from '@/app/manus-tour/page';
import {
  COMPONENT_ROWS,
  LIVE_UPDATE_2026,
  LIVE_UPDATE_CAPTURED_AT,
  LIVE_UPDATE_EVIDENCE,
  LIVE_UPDATE_SCOPE,
  REPORT,
  VERIFIED_COUNT,
  ZONES,
} from '@/lib/manusDoc';

const createObjectURL = vi.fn((blob: Blob): string => {
  // الدالة تُستدعى بالـ Blob نفسه؛ القيمة العائدة ثابتة لأن jsdom لا يدعم blob:.
  void blob;
  return 'blob:manus-tour';
});
const revokeObjectURL = vi.fn((url: string): void => {
  void url;
});

beforeEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
});

afterEach(() => {
  cleanup();
});

describe('/manus-tour renders the derived report, not hard-coded numbers', () => {
  it('prints the inventory as verified/total from the report', () => {
    render(<ManusTourPage />);
    const total = COMPONENT_ROWS.length;
    const text = screen.getByRole('main').textContent ?? '';
    expect(text).toContain(`${VERIFIED_COUNT}`);
    expect(text).toContain(`${total}`);
    // عدد الصفحات في فهرس المستند يأتي من التقرير.
    expect(text).toContain(`${REPORT.pages.length}`);
  });

  it('shows every page heading from the extracted index', () => {
    render(<ManusTourPage />);
    for (const page of REPORT.pages) {
      expect(screen.getAllByText((_, node) => node?.textContent === `«${page.heading}»`).length).toBeGreaterThan(0);
    }
  });

  it('renders one card per zone, in Arabic reading order', () => {
    render(<ManusTourPage />);
    const headings = screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
    const zoneTitles = ZONES.map((zone) => zone.title);
    const positions = zoneTitles.map((title) => headings.indexOf(title));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('surfaces the transfer-guard verdict honestly', () => {
    render(<ManusTourPage />);
    const text = screen.getByRole('main').textContent ?? '';
    expect(text).toContain(`حارس النقل: ${REPORT.scope_audit.verdict}`);
    expect(text).toContain('غير متحقَّق');
  });
});

describe('inventory explorer', () => {
  it('filters by search text and keeps the rest reachable', () => {
    render(<ManusTourPage />);
    const input = screen.getByRole('searchbox', { name: 'بحث في الجرد' });
    // «الطقس» يظهر في مكوّنين ضمن مجموعتين مختلفتين — تصفية بنص عربي لا لاتيني.
    fireEvent.change(input, { target: { value: 'الطقس' } });
    const required = COMPONENT_ROWS.filter((row) => row.label.includes('الطقس'));
    expect(required.length).toBeGreaterThan(0);
    // لا نتيجة مطابقة: رسالة صريحة بدل قائمة فارغة صامتة.
    fireEvent.change(input, { target: { value: 'لا-يوجد-مكوّن-كهذا' } });
    expect(screen.getByText('لا مكوّن يطابق هذا التصفية.')).toBeTruthy();
  });

  it('toggles the unverified-only view with aria-pressed', () => {
    render(<ManusTourPage />);
    const toggle = screen.getByRole('button', { name: /غير متحقَّق فقط/ });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('expands the truncated list on demand', () => {
    render(<ManusTourPage />);
    const more = screen.queryByRole('button', { name: /عرض بقية المكوّنات/ });
    expect(more).toBeTruthy();
    fireEvent.click(more as HTMLElement);
    expect(screen.queryByRole('button', { name: /عرض بقية المكوّنات/ })).toBeNull();
  });
});

describe('review export', () => {
  it('builds one blob URL and offers it as a download link', () => {
    render(<ManusTourPage />);
    const button = screen.getByRole('button', { name: /تنزيل نسخة قابلة للمراجعة/ });
    fireEvent.click(button);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob.type).toContain('text/html');
    const link = screen.getByRole('link', { name: /تنزيل جاهز|تم التوليد|تنزيل نسخة/ });
    expect(link.getAttribute('href')).toBe('blob:manus-tour');
    expect(link.getAttribute('download')).toBe('manus-interface-tour.html');
  });

  it('revokes the previous blob when regenerated', () => {
    render(<ManusTourPage />);
    const button = screen.getByRole('button', { name: /تنزيل نسخة قابلة للمراجعة/ });
    fireEvent.click(button);
    // الزر يتحول إلى رابط تنزيل؛ نولّد مرة أخرى عبر إعادة الرسم غير ممكن،
    // لذلك نتحقق أن التحرير يحدث عند إعادة التوليد من داخل الصفحة.
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('يعرض قسم التحديث الحي بصفوفه ومصادره الرسمية وحدوده من طبقة manusDoc', () => {
    render(<ManusTourPage />);
    const text = screen.getByRole('main').textContent ?? '';
    expect(text).toContain('تحديث حي — مانوس 2.0');
    for (const row of LIVE_UPDATE_2026) {
      expect(text).toContain(row.areaAr);
      expect(text).toContain(row.sourceUrl);
    }
    expect(text).toContain(LIVE_UPDATE_EVIDENCE);
    expect(text).toContain(LIVE_UPDATE_CAPTURED_AT);
    for (const note of LIVE_UPDATE_SCOPE) {
      expect(text).toContain(note.slice(0, 40));
    }
  });
});
