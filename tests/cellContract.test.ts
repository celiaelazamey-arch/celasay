import { describe, it, expect } from "vitest";
import { runCell, arabicNormalizerCell, arabicIntentCell } from "@/lib/cells";
import type { Cell } from "@/lib/cells";

describe("runCell contract", () => {
  it("returns the cell output", async () => {
    await expect(runCell(arabicNormalizerCell, "أحمد")).resolves.toBe("احمد");
  });

  it("passes a traceId and an AbortSignal to the cell", async () => {
    let seen: { traceId: string; signal: AbortSignal } | undefined;
    const cell: Cell<string, string> = {
      id: "probe",
      version: "0.0.1",
      costCap: 1,
      timeoutMs: 1000,
      async run(input, ctx) {
        seen = ctx;
        return input.toUpperCase();
      },
      async health() {
        return { ok: true };
      },
    };
    await expect(runCell(cell, "abc", "trace-123")).resolves.toBe("ABC");
    expect(seen?.traceId).toBe("trace-123");
    expect(seen?.signal).toBeInstanceOf(AbortSignal);
    expect(seen?.signal.aborted).toBe(false);
  });

  it("aborts the cell once timeoutMs elapses", async () => {
    const cell: Cell<string, string> = {
      id: "slow",
      version: "0.0.1",
      costCap: 1,
      timeoutMs: 5,
      async run(_input, ctx) {
        return new Promise<string>((_resolve, reject) => {
          ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), { once: true });
        });
      },
      async health() {
        return { ok: true };
      },
    };
    await expect(runCell(cell, "x")).rejects.toThrow();
  });

  it("generates a traceId when none is supplied", async () => {
    let seen: string | undefined;
    const cell: Cell<string, string> = {
      id: "probe",
      version: "0.0.1",
      costCap: 1,
      timeoutMs: 1000,
      async run(input, ctx) {
        seen = ctx.traceId;
        return input;
      },
      async health() {
        return { ok: true };
      },
    };
    await runCell(cell, "x");
    expect(seen).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("arabicNormalizerCell declares its contract and stays healthy", async () => {
    expect(arabicNormalizerCell.id).toBe("arabic-normalizer");
    expect(arabicNormalizerCell.costCap).toBeGreaterThan(0);
    expect(arabicNormalizerCell.timeoutMs).toBeGreaterThan(0);
    await expect(arabicNormalizerCell.health()).resolves.toMatchObject({ ok: true });
  });

  it("arabicIntentCell classifies through runCell and stays healthy", async () => {
    await expect(runCell(arabicIntentCell, "الموقع مش شغال")).resolves.toMatchObject({ intent: "fix" });
    await expect(arabicIntentCell.health()).resolves.toMatchObject({ ok: true });
  });
});
