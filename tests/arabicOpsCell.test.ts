import { describe, it, expect } from "vitest";
import { runCell, arabicCell, callTool, tools, serverInfo } from "@/lib/cells";

describe("arabicCell (atomic multi-op cell)", () => {
  it("normalizes and builds search keys", async () => {
    await expect(runCell(arabicCell, { op: "normalize", text: "أحمد" })).resolves.toEqual({ op: "normalize", value: "احمد" });
    await expect(runCell(arabicCell, { op: "searchKey", text: "Mohamed محمد" })).resolves.toEqual({ op: "searchKey", value: "mohamed محمد" });
  });

  it("classifies intent with lexicon pack attribution", async () => {
    const res = await runCell(arabicCell, { op: "intent", text: "ازيك" });
    expect(res).toMatchObject({ op: "intent", value: { intent: "greeting", pack: "egyptian" } });
  });

  it("parses spoken numbers and free-text amounts", async () => {
    await expect(runCell(arabicCell, { op: "number", text: "ميتين وخمسين" })).resolves.toEqual({ op: "number", value: 250 });
    await expect(runCell(arabicCell, { op: "amount", text: "دفعت ميتين جنيه" })).resolves.toEqual({ op: "amount", value: 200 });
    await expect(runCell(arabicCell, { op: "amount", text: "ست البيت" })).resolves.toEqual({ op: "amount", value: null });
  });

  it("ranks items against a query", async () => {
    const res = await runCell(arabicCell, { op: "rank", items: ["مطعم الفردوس", "مدرسة النور"], query: "مدرسة" });
    expect(res).toMatchObject({ op: "rank", value: [{ index: 1 }] });
  });

  it("stays healthy", async () => {
    await expect(arabicCell.health()).resolves.toEqual({ ok: true });
  });
});

describe("MCP-shaped tool surface", () => {
  it("advertises read-only idempotent tools", () => {
    expect(serverInfo).toEqual({ name: "arabic-normalizer", version: "0.2.0" });
    expect(tools.map((t) => t.name)).toEqual([
      "arabic_normalize", "arabic_intent", "arabic_number", "arabic_amount", "arabic_rank",
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toEqual({ readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    }
  });

  it("dispatches calls to the atomic cell", async () => {
    const res = await callTool("arabic_normalize", { text: "أحمد" });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(res.content[0]!.text)).toBe("احمد");
  });

  it("rejects unknown tools and invalid arguments honestly", async () => {
    await expect(callTool("arabic_nope", { text: "x" })).resolves.toMatchObject({ isError: true });
    await expect(callTool("arabic_normalize", { text: 42 })).resolves.toMatchObject({ isError: true });
    await expect(callTool("arabic_rank", { items: "x", query: "y" })).resolves.toMatchObject({ isError: true });
  });
});
