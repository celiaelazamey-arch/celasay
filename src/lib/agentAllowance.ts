import { createHash, randomUUID } from 'node:crypto';
import { getRedis } from '@/lib/redis';
import type { AgentMode } from '@/types/arena';

// Admission units, not provider billing. An admitted attempt consumes its units
// even on cancellation. All keys share a cluster slot; a transport retry uses
// the same receipt. Counters expire just after the corresponding UTC boundary.
export const ADMIT = `
if redis.call('EXISTS', KEYS[4]) == 1 then return 1 end
local units = tonumber(ARGV[1])
for i = 1, 3 do
  local used = tonumber(redis.call('GET', KEYS[i]) or '0')
  if used + units > tonumber(ARGV[i+1]) then return -i end
end
for i = 1, 3 do
  redis.call('INCRBY', KEYS[i], units)
  redis.call('EXPIREAT', KEYS[i], ARGV[i == 3 and 6 or 5])
end
redis.call('SET', KEYS[4], '1', 'EX', 120)
return 1`;

const weights: Record<AgentMode, number> = { direct: 1, agent: 3, battle: 2, council: 5 };
function limits() {
  return [process.env.AGENT_USER_DAY_UNITS, process.env.AGENT_PLATFORM_DAY_UNITS,
    process.env.AGENT_PLATFORM_MONTH_UNITS].map(n => n && /^\d{1,9}$/.test(n) ? Number(n) : 0);
}
function configured() {
  return process.env.CELASAY_PROVISIONING === 'true' || process.env.AGENT_USER_DAY_UNITS !== undefined || process.env.AGENT_PLATFORM_DAY_UNITS !== undefined ||
    process.env.AGENT_PLATFORM_MONTH_UNITS !== undefined;
}
function period(now: Date) {
  const day = now.toISOString().slice(0, 10);
  const year = now.getUTCFullYear(), month = now.getUTCMonth();
  return {
    day, month: day.slice(0, 7),
    tomorrow: Date.UTC(year, month, now.getUTCDate() + 1) / 1000,
    nextMonth: Date.UTC(year, month + 1, 1) / 1000,
  };
}
const prefix = 'celasay:{agent-units-v1}';
export async function allowanceReport() {
  const [accountLimit, dayLimit, monthLimit] = limits();
  const { day, month } = period(new Date());
  const base = { paused: process.env.AGENT_EXECUTION_PAUSED === 'true', enabled: configured(), accountLimit, dayLimit, monthLimit };
  if (!base.enabled) return base;
  try {
    const usage = await getRedis()?.mget(`${prefix}:day:${day}`, `${prefix}:month:${month}`);
    if (usage) return { ...base, today: Number(usage[0] ?? 0), thisMonth: Number(usage[1] ?? 0) };
  } catch { /* Never expose provider errors. */ }
  return { ...base, unavailable: true };
}

export async function admitAgent(userId: string, mode: AgentMode, now = new Date()) {
  const unavailable = { status: 503, error: 'agent-allowance-unavailable' };
  if (process.env.AGENT_EXECUTION_PAUSED === 'true') return { status: 503, error: 'agent-paused' };
  if (!configured()) return null;
  const caps = limits();
  if (!userId || caps.some(n => n <= 0)) return unavailable;
  const { day, month, tomorrow, nextMonth } = period(now);
  const account = createHash('sha256').update(`${day}:${userId}`).digest('hex');
  try {
    const redis = getRedis();
    if (!redis) return unavailable;
    const verdict = await redis.createScript<number>(ADMIT).exec([
      `${prefix}:account:${account}`, `${prefix}:day:${day}`, `${prefix}:month:${month}`,
      `${prefix}:attempt:${randomUUID()}`,
    ], [weights[mode], ...caps, tomorrow + 60, nextMonth + 60].map(String));
    if (verdict === 1) return null;
    if (verdict !== -1 && verdict !== -2 && verdict !== -3) return unavailable;
    const retryAfterSec = (verdict === -3 ? nextMonth : tomorrow) - Math.floor(now.getTime() / 1000);
    return { status: 429, error: 'agent-allowance-exhausted', retryAfterSec };
  } catch { return unavailable; }
}
