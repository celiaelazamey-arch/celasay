export interface Health { ok: boolean; detail?: string }

export interface Cell<I, O> {
  id: string;
  version: string;
  costCap: number;      // max cost units per call
  timeoutMs: number;
  run(input: I, ctx: { traceId: string; signal: AbortSignal }): Promise<O>;
  health(): Promise<Health>;
}

export async function runCell<I, O>(cell: Cell<I, O>, input: I, traceId = crypto.randomUUID()): Promise<O> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), cell.timeoutMs);
  try { return await cell.run(input, { traceId, signal: ac.signal }); }
  finally { clearTimeout(t); }
}
