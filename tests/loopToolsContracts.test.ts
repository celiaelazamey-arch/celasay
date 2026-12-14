import { describe, expect, it } from 'vitest';
import { LOOP_TOOLS, LOOP_TOOL_CONTRACTS, validateToolArgs } from '@/lib/agentEngine';
import type { WorkspaceFile } from '@/types/arena';

const tool = (name: string) => {
  const spec = LOOP_TOOLS.find((entry) => entry.name === name);
  if (!spec) throw new Error(`missing tool: ${name}`);
  return spec;
};
const file = (path: string, content: string): WorkspaceFile => ({
  path, content, originalContent: '', language: 'markdown', updatedAt: '2026-12-14T00:00:00Z',
});
const context = () => ({ inspected: new Set<string>() });

const examples = [
  { name: 'inspect_tool', args: { name: 'read_file' }, bad: { name: 1 } },
  { name: 'read_file', args: { path: 'safe.txt' }, bad: { path: 1 } },
  { name: 'arabic_normalize', args: { text: 'أحمد' }, bad: { text: 1 } },
  { name: 'arabic_intent', args: { text: 'ازيك' }, bad: { text: 1 } },
  { name: 'arabic_number', args: { text: 'ميتين وخمسين' }, bad: { text: 1 } },
  { name: 'arabic_amount', args: { text: 'دفعت ميتين جنيه' }, bad: { text: 1 } },
  { name: 'arabic_rank', args: { items: ['مدرسة النور'], query: 'مدرسة' }, bad: { items: 'مدرسة', query: 'مدرسة' } },
];

describe('loop tool inventory and argument boundary', () => {
  it('contains exactly the reviewed tools with unique read-only contracts', () => {
    expect(LOOP_TOOLS.map((t) => t.name).sort()).toEqual(examples.map((e) => e.name).sort());
    expect(new Set(LOOP_TOOLS.map((t) => t.name)).size).toBe(7);
    expect(LOOP_TOOL_CONTRACTS).toHaveLength(7);
    for (const spec of LOOP_TOOLS) {
      expect(LOOP_TOOL_CONTRACTS.find((c) => c.name === spec.name)).toMatchObject({
        permission: 'READ_ONLY', requiredParams: spec.parameters.required,
      });
    }
  });

  it.each(examples)('$name accepts valid input and rejects missing, wrong-type and extra arguments', ({ name, args, bad }) => {
    const schema = tool(name).parameters;
    expect(validateToolArgs(schema, args)).toBeNull();
    expect(validateToolArgs(schema, {})).toContain('missing-arg');
    expect(validateToolArgs(schema, bad)).toContain('bad-type');
    expect(validateToolArgs(schema, { ...args, surprise: true })).toContain('unknown-arg');
  });

  it('validates rank item types and the item-count limit at the schema boundary', () => {
    const schema = tool('arabic_rank').parameters;
    expect(validateToolArgs(schema, { items: ['a', 4], query: 'a' })).toContain('bad-type');
    expect(validateToolArgs(schema, { items: Array(20).fill('a'), query: 'a' })).toBeNull();
    expect(validateToolArgs(schema, { items: Array(21).fill('a'), query: 'a' })).toContain('too-many-items');
  });
});

describe('loop tools — scoped execution and failure cases', () => {
  it('inspect_tool returns the requested schema, rejects unknown names and caches per context', async () => {
    const spec = tool('inspect_tool');
    const firstContext = context();
    const result = await spec.run({ name: 'read_file' }, [], firstContext);
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.output)).toEqual({ tool: 'read_file', parameters: tool('read_file').parameters });
    expect((await spec.run({ name: 'read_file' }, [], firstContext)).output).toContain('already-loaded');
    expect((await spec.run({ name: 'read_file' }, [], context())).output).not.toContain('already-loaded');
    expect(await spec.run({ name: 'missing_tool' }, [], context())).toMatchObject({ ok: false });
    expect(await spec.run({ name: '' }, [], context())).toMatchObject({ ok: false });
  });

  it('read_file sees only supplied workspace files, rejects traversal, and truncates long results', async () => {
    const spec = tool('read_file');
    const files = [file('safe.txt', 'hello'), file('long.txt', 'x'.repeat(4001))];
    expect(await spec.run({ path: 'safe.txt' }, files, context())).toEqual({ ok: true, output: 'hello' });
    expect(await spec.run({ path: 'absent.txt' }, files, context())).toMatchObject({ ok: false });
    expect(await spec.run({ path: '../safe.txt' }, files, context())).toEqual({ ok: false, output: 'invalid-path' });
    const long = await spec.run({ path: 'long.txt' }, files, context());
    expect(long).toEqual({ ok: true, output: 'x'.repeat(4000) + '\n…[truncated]' });
  });

  it.each([
    { name: 'arabic_normalize', text: 'أحمد', expected: 'احمد' },
    { name: 'arabic_intent', text: 'ازيك', expected: expect.objectContaining({ intent: 'greeting' }) },
    { name: 'arabic_number', text: 'ميتين وخمسين', expected: 250 },
    { name: 'arabic_amount', text: 'دفعت ميتين جنيه', expected: 200 },
  ])('$name executes a representative case and rejects empty text', async ({ name, text, expected }) => {
    const spec = tool(name);
    const result = await spec.run({ text }, [], context());
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.output)).toEqual(expected);
    expect(await spec.run({ text: '' }, [], context())).toEqual({ ok: false, output: 'missing-arg: text' });
  });

  it('limits text forwarded to the Arabic cell to the first 1000 characters', async () => {
    const spec = tool('arabic_normalize');
    const result = await spec.run({ text: 'a'.repeat(1000) + 'z' }, [], context());
    expect(JSON.parse(result.output)).toBe('a'.repeat(1000));
  });

  it('rank returns the relevant item and rejects empty items or query', async () => {
    const spec = tool('arabic_rank');
    const result = await spec.run({ items: ['مطعم الفردوس', 'مدرسة النور'], query: 'مدرسة' }, [], context());
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.output)[0]).toMatchObject({ index: 1 });
    expect(await spec.run({ items: [], query: 'مدرسة' }, [], context())).toMatchObject({ ok: false });
    expect(await spec.run({ items: ['مدرسة'], query: '' }, [], context())).toMatchObject({ ok: false });
  });
});
