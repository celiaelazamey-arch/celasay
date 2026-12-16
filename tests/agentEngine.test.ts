import { describe, it, expect } from 'vitest';
import { detectIntent, runBuiltinAgent } from '@/lib/agentEngine';

describe('detectIntent', () => {
  it('detects Arabic keywords', () => {
    expect(detectIntent('افحص مستودع GitHub الخاص بي')).toBe('repo');
    expect(detectIntent('نظم ملفات Google Drive المبعثرة')).toBe('drive');
    expect(detectIntent('ما أهم رسائل البريد واجتماعات الأسبوع؟')).toBe('email');
    expect(detectIntent('ابنِ لوحة مهام لإدارة المهام')).toBe('kanban');
    expect(detectIntent('صمم صفحة هبوط لمنتج')).toBe('landing');
    expect(detectIntent('اعرض لوحة تحكم بالتحليلات')).toBe('dashboard');
  });

  it('detects English keywords', () => {
    expect(detectIntent('inspect my github repo')).toBe('repo');
    expect(detectIntent('organize my drive files')).toBe('drive');
    expect(detectIntent('summarize my gmail inbox')).toBe('email');
    expect(detectIntent('create a kanban task board')).toBe('kanban');
    expect(detectIntent('design a landing page with pricing')).toBe('landing');
    expect(detectIntent('build a SaaS analytics dashboard')).toBe('dashboard');
  });

  it('falls back to custom for unrelated prompts', () => {
    expect(detectIntent('مرحباً، كيف حالك؟')).toBe('custom');
    expect(detectIntent('hello there')).toBe('custom');
  });
});

describe('runBuiltinAgent (demo engine)', () => {
  it('flags every builtin response as simulated', () => {
    const result = runBuiltinAgent('ابنِ لوحة تحكم', 'ar', 'agent', 'auto', ['github']);
    expect(result.simulated).toBe(true);
    expect(result.updatedFiles?.length).toBeGreaterThan(0);
    expect(result.toolCalls.length).toBeGreaterThan(0);
    expect(result.content.length).toBeGreaterThan(0);
  });

  it('generates index.html, styles.css and app.js for build intents', () => {
    const result = runBuiltinAgent('build a dashboard', 'en', 'agent', 'auto', []);
    const paths = result.updatedFiles?.map((f) => f.path) || [];
    expect(paths).toContain('index.html');
    expect(paths).toContain('styles.css');
    expect(paths).toContain('app.js');
  });

  it('never references the stale arena branch literal anymore', () => {
    const result = runBuiltinAgent('افحص المستودع', 'ar', 'agent', 'auto', []);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('99ea9f8f');
  });

  it('battle mode returns two candidates and stays flagged as simulated', () => {
    const result = runBuiltinAgent('قارن بين النماذج', 'ar', 'battle', 'auto', []);
    expect(result.battleCandidates).toHaveLength(2);
    expect(result.battleCandidates?.[0].slot).toBe('A');
    expect(result.battleCandidates?.[1].slot).toBe('B');
    expect(result.simulated).toBe(true);
    // The battle content must disclose that it is a demo.
    expect(result.content).toMatch(/تجريبي|Demo/i);
  });

  it('includes a demo disclosure inside repo-intent answers', () => {
    const result = runBuiltinAgent('تحسينات المستودع', 'ar', 'agent', 'auto', []);
    expect(result.content).toContain('المحرك التجريبي');
    expect(result.content).toContain('لم أتحقق');
    expect(result.toolCalls).toEqual([]);
    expect(result.updatedFiles).toEqual([]);
    expect(result.terminalOutput).toEqual([]);
  });
  it.each(['ar', 'en'] as const)('does not fabricate repository work in %s', (lang) => {
    const result = runBuiltinAgent('inspect github repo', lang, 'agent', 'auto', ['github']);
    expect(result.simulated).toBe(true);
    expect(result.toolCalls).toEqual([]);
    expect(result.updatedFiles).toEqual([]);
    expect(result.terminalOutput).toEqual([]);
    expect(result.content).not.toMatch(/I inspected|قمت بفحص/);
  });

  it('does not generate an unrelated dashboard for direct fallback', () => {
    const result = runBuiltinAgent('hello', 'en', 'direct', 'auto', []);
    expect(result.updatedFiles).toEqual([]);
    expect(result.toolCalls).toEqual([]);
  });

});