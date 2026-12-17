/** Bounded context from this session only. Earlier user messages remain user
 * messages, never trusted system instructions or inferred repository state. */
export const HISTORY_MAX_TURNS = 16;
export const HISTORY_MAX_CHARS = 4_000;
const HISTORY_SCAN_LIMIT = 200;
const ANCHORS = 2;

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function truncateHistoryContent(content: string): string {
  if (content.length <= HISTORY_MAX_CHARS) return content;
  const marker = '\n[… truncated …]\n';
  const head = Math.ceil((HISTORY_MAX_CHARS - marker.length) / 2);
  const tailStart = content.length - (HISTORY_MAX_CHARS - marker.length - head);
  let safeHead = head;
  let safeTail = tailStart;
  // Omit both fragments whenever a cut falls inside a URL. Never construct a
  // plausible but incomplete URL from either side of the truncation marker.
  for (const match of content.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start < head && end > head) safeHead = start;
    if (start < tailStart && end > tailStart) safeTail = end;
  }
  return content.slice(0, safeHead) + marker + content.slice(safeTail);
}

/** Keep recent turns plus up to two earlier user-provided anchors. One anchor
 * prioritizes the latest older URL-containing user message, the other the first
 * user message. This is a heuristic, not durable memory or URL verification. */
export function selectConversationHistory(raw: unknown): ConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns = raw.slice(-HISTORY_SCAN_LIMIT).flatMap((item): ConversationTurn[] => {
    if (!item || typeof item !== 'object') return [];
    const { role, content } = item as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim()) return [];
    return [{ role, content }];
  });
  if (turns.length <= HISTORY_MAX_TURNS) return turns.map((turn) => ({ ...turn, content: truncateHistoryContent(turn.content) }));
  const recentStart = turns.length - (HISTORY_MAX_TURNS - ANCHORS);
  const older = turns.slice(0, recentStart);
  const first = older.findIndex((turn) => turn.role === 'user');
  let latestUrl = -1;
  for (let i = older.length - 1; i >= 0; i--) {
    if (older[i].role === 'user' && /https?:\/\/[^\s<>]+/i.test(older[i].content)) {
      latestUrl = i;
      break;
    }
  }
  const chosen = new Set<number>();
  if (latestUrl >= 0) chosen.add(latestUrl);
  if (first >= 0) chosen.add(first);
  // Fill unused anchor slots with the nearest preceding turns.
  for (let i = recentStart - 1; chosen.size < ANCHORS && i >= 0; i--) chosen.add(i);
  return [...chosen].sort((a, b) => a - b).map((i) => turns[i])
    .concat(turns.slice(recentStart))
    .map((turn) => ({ ...turn, content: truncateHistoryContent(turn.content) }));
}

/** Retry the same failed turn without feeding its simulated answer back. */
export function historyForRetry<T extends ConversationTurn & { liveFallback?: boolean }>(
  messages: T[], prompt: string, preferAlternativeProvider: boolean
): T[] {
  if (preferAlternativeProvider && messages.at(-1)?.role === 'assistant' &&
      messages.at(-1)?.liveFallback && messages.at(-2)?.role === 'user' &&
      messages.at(-2)?.content === prompt) {
    return messages.slice(0, -2);
  }
  return messages;
}

// A bounded, best-effort index of original user-provided URLs; newest message
// first. It is not an assertion that the URL exists, is safe to fetch, or that
// the assistant can access it. Never harvest URLs from assistant messages.
const MAX_URL_ANCHORS = 20;
const MAX_URL_LENGTH = 2048;
const MAX_URL_CONTEXT_CHARS = 12_000;
const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const SECRET_PARAMETER = /^(?:access[_-]?token|token|api[_-]?key|key|secret|password|passwd|signature|sig|authorization|auth|credential|code|x-amz-.+|x-goog-.+)$/i;

export function sanitizeUrlAnchors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const value of raw.slice(0, MAX_URL_ANCHORS * 4)) {
    if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || !/^https?:\/\/[^\s<>"'`]+$/i.test(value)) continue;
    try {
      const parsed = new URL(value);
      if (!parsed.hostname || parsed.username || parsed.password || [...parsed.searchParams.keys()].some((key) => SECRET_PARAMETER.test(key))) continue;
    } catch { continue; }
    if (seen.has(value)) continue;
    if (total + value.length > MAX_URL_CONTEXT_CHARS) continue;
    seen.add(value);
    out.push(value);
    total += value.length;
    if (out.length === MAX_URL_ANCHORS) break;
  }
  return out;
}

export function extractUrlAnchors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const candidates: string[] = [];
  for (const item of raw.slice(-HISTORY_SCAN_LIMIT).reverse()) {
    if (!item || typeof item !== 'object') continue;
    const { role, content } = item as Record<string, unknown>;
    if (role !== 'user' || typeof content !== 'string') continue;
    // Persisted messages are capped at 200k: a URL touching that storage edge
    // may already be incomplete and must not be advertised as an anchor.
    for (const match of content.matchAll(URL_PATTERN)) {
      if (content.length >= 200_000 && match.index + match[0].length === content.length) continue;
      // Punctuation can be part of a URL or prose. Do not silently turn an
      // ambiguous candidate into a different, potentially truncated URL.
      if (/[.,;:!?،؛)\]}]$/u.test(match[0])) continue;
      candidates.push(match[0]);
      if (candidates.length >= MAX_URL_ANCHORS * 4) return sanitizeUrlAnchors(candidates);
    }
  }
  return sanitizeUrlAnchors(candidates);
}
