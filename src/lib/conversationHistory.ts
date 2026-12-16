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

function truncate(content: string): string {
  if (content.length <= HISTORY_MAX_CHARS) return content;
  const marker = '\n[… truncated …]\n';
  const head = Math.ceil((HISTORY_MAX_CHARS - marker.length) / 2);
  return content.slice(0, head) + marker + content.slice(-(HISTORY_MAX_CHARS - marker.length - head));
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
  if (turns.length <= HISTORY_MAX_TURNS) return turns.map((turn) => ({ ...turn, content: truncate(turn.content) }));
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
    .map((turn) => ({ ...turn, content: truncate(turn.content) }));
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
