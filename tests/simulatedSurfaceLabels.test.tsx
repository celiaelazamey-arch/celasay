// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CouncilPanel from '@/components/CouncilPanel';
import type { CouncilRecord } from '@/types/arena';

afterEach(() => {
  cleanup();
});

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

const COUNCIL: CouncilRecord = {
  prompt: 'هل نعتمد خطة الإطلاق الحالية؟',
  decision: 'proceed-with-conditions',
  rationale: 'أغلبية مشروطة بمراجعة المخاطر.',
  liveSeats: 1,
  simulatedSeats: 2,
  opinions: [
    {
      seat: 'architect',
      seatNameAr: 'المهندس',
      seatNameEn: 'Architect',
      content: 'رأي حي من نموذج فعلي.',
      simulated: false,
      source: 'gemini-live',
    },
    {
      seat: 'auditor',
      seatNameAr: 'المدقق',
      seatNameEn: 'Auditor',
      content: 'رأي قالبي احتياطي.',
      simulated: true,
      source: 'built-in-template',
    },
    {
      seat: 'designer',
      seatNameAr: 'المصمم',
      seatNameEn: 'Designer',
      content: 'رأي قالبي احتياطي آخر.',
      simulated: true,
      source: 'built-in-template',
    },
  ],
};

describe('simulated surfaces keep their honesty labels (real-data wave 1)', () => {
  it('council labels every seat live-vs-template and counts both honestly', () => {
    render(<CouncilPanel council={COUNCIL} lang="ar" />);
    expect(screen.getByText(/آراء من نموذج حقيقي: 1 · من قالب موسوم: 2/)).toBeDefined();
    expect(screen.getAllByText('قالب').length).toBe(2);
    expect(screen.getAllByText('نموذج حقيقي').length).toBe(1);
  });

  it('chat surfaces label the demo engine and simulated battle previews', () => {
    const chat = read('src/components/AgentChatPanel.tsx');
    expect(chat).toContain('معاينة آمنة من المحرك التجريبي');
    expect(chat).toContain('msg.simulated === true');
    expect(chat).toContain('معاينة تجريبية للمقارنة؛ لم تُنفَّذ اتصالات فعلية.');

    const settings = read('src/components/SettingsModal.tsx');
    expect(settings).toContain('المحرك التجريبي المدمج (محاكاة قوالب فقط — بدون اتصال حقيقي)');
  });
});
