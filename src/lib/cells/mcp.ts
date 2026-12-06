// MCP-shaped tool surface (no SDK dependency). Plug into any MCP server / Worker.
import { arabicCell, VERSION, type Req } from "./cell";

type Schema = { type: "object"; properties: Record<string, unknown>; required: string[] };
export interface McpTool {
  name: string; description: string; inputSchema: Schema;
  annotations: { readOnlyHint: true; idempotentHint: true; openWorldHint: false };
}
export interface McpResult { content: { type: "text"; text: string }[]; isError?: boolean }

const ann = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;
const textIn = (d: string): Schema => ({ type: "object", properties: { text: { type: "string", description: d } }, required: ["text"] });

export const serverInfo = { name: "arabic-normalizer", version: VERSION };

export const tools: McpTool[] = [
  { name: "arabic_normalize", description: "Normalize Arabic text for matching (hamza, taa marbuta, diacritics, digits).", inputSchema: textIn("Arabic text"), annotations: ann },
  { name: "arabic_intent", description: "Rule-based intent from MSA/Egyptian text: build, fix, explain, deploy, review, translate, summarize, greeting, unknown.", inputSchema: textIn("User message"), annotations: ann },
  { name: "arabic_number", description: "Spoken number to numeric: 'ميتين وخمسين' → 250.", inputSchema: textIn("Spoken number"), annotations: ann },
  { name: "arabic_amount", description: "First money amount in free text (digits or spoken + currency word).", inputSchema: textIn("Free text"), annotations: ann },
  { name: "arabic_rank", description: "Rank items by Arabic-aware relevance to a query.",
    inputSchema: { type: "object", properties: { items: { type: "array", items: { type: "string" } }, query: { type: "string" } }, required: ["items", "query"] }, annotations: ann },
];

const OPS: Record<string, "normalize" | "intent" | "number" | "amount"> = {
  arabic_normalize: "normalize", arabic_intent: "intent", arabic_number: "number", arabic_amount: "amount",
};

export async function callTool(name: string, args: Record<string, unknown>): Promise<McpResult> {
  const fail = (m: string): McpResult => ({ content: [{ type: "text", text: m }], isError: true });
  let req: Req;
  if (name === "arabic_rank") {
    const { items, query } = args;
    if (!Array.isArray(items) || !items.every((i) => typeof i === "string") || typeof query !== "string")
      return fail("invalid arguments: items:string[], query:string");
    req = { op: "rank", items: items as string[], query };
  } else {
    const op = OPS[name];
    if (!op) return fail(`unknown tool: ${name}`);
    if (typeof args.text !== "string") return fail("invalid arguments: text:string");
    req = { op, text: args.text };
  }
  const res = await arabicCell.run(req, { traceId: crypto.randomUUID(), signal: new AbortController().signal });
  return { content: [{ type: "text", text: JSON.stringify(res.value) }] };
}
