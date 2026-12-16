import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LicensePage from '@/app/license/page';
import SystemPage from '@/app/system/page';
import Sidebar from '@/components/Sidebar';

/**
 * [15] صفحة `/license` — النص المُلتزم نفسه، ورابط من الواجهة ومن `/system`.
 *
 * القاعدة كقاعدة صفحة الحراس: لا نسخة يدوية للنص القانوني. الاختبار يقرأ
 * `LICENSE.md` من الجذر ويطابقه مع ما تخدمه الصفحة، ثم يثبت أن كلا السطحين
 * يقودان إلى `/license` فعلاً لا بالنية.
 */

const noop = () => {};

function renderSidebar(): string {
  const props = {
    lang: 'ar',
    onToggleLang: noop,
    darkMode: false,
    onToggleDarkMode: noop,
    collapsed: false,
    onToggleCollapse: noop,
    activeNav: 'chat',
    onSelectNav: noop,
    sessions: [],
    activeSessionId: '',
    onSelectSession: noop,
    onNewSession: noop,
    onDeleteSession: noop,
    enabledConnectorsCount: 0,
    onOpenConnectors: noop,
    onOpenWorkspace: noop,
    onStartTemplate: noop,
    onOpenSettings: noop,
    accountLabel: null,
    onOpenAuth: noop,
  };
  return renderToStaticMarkup(createElement(Sidebar, props as never));
}

describe('[15] /license page and its two links', () => {
  it('serves the committed LICENSE.md text, not a retold summary', () => {
    const html = renderToStaticMarkup(createElement(LicensePage));
    const raw = readFileSync(`${process.cwd()}/LICENSE.md`, 'utf8');
    expect(html).toContain('data-testid="license-text"');
    // أسطر مميزة بلا محارف HTML-special تمرّ حرفيًا:
    expect(html).toContain('Proprietary Software Notice');
    expect(html).toContain('Copyright (c) 2026 the celasay author(s). All rights reserved.');
    // والنص الكامل مُلتزم فعلاً (لا نص بديل) — مع فكّ ترميز HTML:
    const decoded = html
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    for (const line of raw.split('\n')) {
      if (line.trim() === '') continue;
      expect(decoded, `السطر مفقود من الصفحة: ${line}`).toContain(line);
    }
    // روابط الصفحة نفسها:
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/system"');
  });

  it('the home sidebar exposes a /license link', () => {
    const html = renderSidebar();
    expect(html).toContain('data-testid="license-link"');
    expect(html).toContain('href="/license"');
  });

  it('the system page footer links to /license', () => {
    const html = renderToStaticMarkup(createElement(SystemPage));
    expect(html).toContain('data-testid="system-license-link"');
    expect(html).toContain('href="/license"');
  });
});
