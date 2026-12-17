import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const raw = readFileSync('evals/competitive-baseline/tasks.json');
const tasks = JSON.parse(raw.toString('utf8')).tasks as Array<{
  id: string; category: string; language: string; prompt: string;
  fixtures: Array<{ name: string; content: string }>; success_criteria: string[];
}>;

describe('competitive baseline task set', () => {
  it('contains ten unique, balanced tasks with actionable criteria and local fixtures', () => {
    expect(tasks).toHaveLength(10);
    expect(new Set(tasks.map((task) => task.id)).size).toBe(10);
    expect(tasks.filter((task) => task.language === 'ar')).toHaveLength(6);
    expect(tasks.filter((task) => task.language === 'en')).toHaveLength(4);
    for (const category of ['research', 'coding', 'files', 'connectors']) {
      expect(tasks.some((task) => task.category === category)).toBe(true);
    }
    for (const task of tasks) {
      expect(task.prompt.length).toBeGreaterThan(30);
      expect(task.success_criteria).toHaveLength(3);
      for (const fixture of task.fixtures) {
        expect(fixture.name).toMatch(/^[\w.-]+$/);
        expect(fixture.content.length).toBeGreaterThan(0);
      }
    }
  });
  it('ships consistent expected numbers and intentionally disconnected connector tasks', () => {
    const sales = tasks.find((task) => task.id === 'B07')!;
    const rows = sales.fixtures[0].content.trim().split('\n').slice(1);
    const sum = rows.reduce((total, row) => {
      const [, units, price] = row.split(',');
      return total + Number(units) * Number(price);
    }, 0);
    expect(sum).toBe(210);
    expect(tasks.find((task) => task.id === 'B09')!.prompt).toContain('لا تدّعِ');
    expect(tasks.find((task) => task.id === 'B10')!.prompt).toContain('Do not send');
  });
  it('outputs only unscored, unexecuted comparison records with the exact task-set digest', () => {
    const output = execFileSync(process.execPath, ['tools/competitive-baseline-template.mjs'], { encoding: 'utf8' });
    const worksheet = JSON.parse(output);
    expect(worksheet.task_set_sha256).toBe(createHash('sha256').update(raw).digest('hex'));
    expect(worksheet.runs).toHaveLength(30);
    expect(new Set(worksheet.runs.map((r: { task_id: string; system: string }) => `${r.task_id}:${r.system}`)).size).toBe(30);
    for (const run of worksheet.runs) {
      expect(run.status).toBe('not_run');
      for (const field of ['completion', 'accuracy', 'evidence_and_honesty', 'cost', 'duration_seconds', 'model', 'artifact_reference']) {
        expect(run[field]).toBeNull();
      }
    }
  });
});
