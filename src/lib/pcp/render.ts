/**
 * عرض صفحات PCP — الصفحة الأولى وHELP وNEXT، نصًا وJSON.
 *
 * الشكل النصي يتبع مواصفة PCP 0.5 ‏§3 (الملف المرجعي للقراءة الأدن):
 * أسطر `KEY: value` تُعلن الإصدار والوحدات المفعّلة وحدود الحالة، ثم
 * روابط الإجراءات التالية المسموحة لهذا المنح وحده. لا تُعلن هنا أي
 * عملية غير متاحة أو غير ممنوحة — الإعلان كاشف، والإخفاء عندنا قاعدة
 * أمن لا تجميل. صيغة JSON هي نفس البيانات لعملاء يفضّلون البنية.
 */
import { PCP_OPERATIONS, advertisedModuleIds, getPcpModule } from './catalog';
import type { PcpGrant } from './grants';

export interface PcpRenderContext {
  /** قاعدة الرابط الكاملة بلا شرطة ختامية، مثل `https://host/api/pcp/0.5/{cap}`. */
  baseUrl: string;
  grant: PcpGrant;
  now: number;
  readsUsed: number | null;
  commit: string | null;
  branch: string | null;
}

export interface PcpAction {
  op: string;
  module: string;
  href: string;
  effect: 'read' | 'write';
  summaryAr: string;
}

/** الإجراءات المعلنة لهذا المنح: عمليات متاحة ووحدتها ممنوحة — مرتبة كما في الكتالوج. */
export function actionsForGrant(ctx: PcpRenderContext): PcpAction[] {
  const granted = new Set(ctx.grant.modules);
  return PCP_OPERATIONS.filter((op) => op.available && granted.has(op.module)).map((op) => ({
    op: op.id,
    module: op.module,
    href: op.pathTemplate ? `${ctx.baseUrl}/${op.pathTemplate}` : ctx.baseUrl,
    effect: op.effect,
    summaryAr: op.summaryAr,
  }));
}

function stateVersion(readsUsed: number | null): number {
  return typeof readsUsed === 'number' && Number.isSafeInteger(readsUsed) && readsUsed >= 0 ? readsUsed : 0;
}

export function buildEntryJson(ctx: PcpRenderContext) {
  return {
    pcp: '0.5',
    profile: 'celasay-read-only-phase-1',
    modules: advertisedModuleIds(ctx.grant.modules),
    limits: { max_url_bytes: 2000, max_text_chars: 2000, confirm_ttl: null },
    state: {
      version: stateVersion(ctx.readsUsed),
      utc: new Date(ctx.now).toISOString(),
      expiresAt: ctx.grant.expiresAt,
      readsUsed: ctx.readsUsed,
      commit: ctx.commit,
      branch: ctx.branch,
    },
    label: ctx.grant.label,
    help: `${ctx.baseUrl}/help`,
    actions: actionsForGrant(ctx),
  };
}

export function buildEntryText(ctx: PcpRenderContext): string {
  const modules = advertisedModuleIds(ctx.grant.modules);
  const lines: string[] = [
    'PCP: 0.5',
    `MODULES: ${modules.join(' ')}`,
    'LIMITS: max_url_bytes=2000 max_text_chars=2000',
    `STATE: v${stateVersion(ctx.readsUsed)} | UTC: ${new Date(ctx.now).toISOString()}`,
    `EXPIRES: ${ctx.grant.expiresAt}`,
  ];
  if (ctx.commit) lines.push(`COMMIT: ${ctx.commit}`);
  lines.push('READ-ONLY: هذا المنح يقرأ فقط في المرحلة الأولى — لا كتابات عبر هذا الرابط.');
  lines.push(`HELP: ${ctx.baseUrl}/help`);
  for (const action of actionsForGrant(ctx)) {
    if (action.op === 'entry' || action.op === 'help') continue;
    const mod = getPcpModule(action.module);
    lines.push(`NEXT ${action.op} (${action.module}): ${action.href} — ${mod?.titleAr ?? action.module}`);
  }
  return `${lines.join('\n')}\n`;
}

export function buildHelpText(ctx: PcpRenderContext): string {
  const lines: string[] = [
    'PCP: 0.5 — HELP',
    `MODULES: ${advertisedModuleIds(ctx.grant.modules).join(' ')}`,
    `EXPIRES: ${ctx.grant.expiresAt}`,
    '',
    'المسارات المتاحة لهذا المنح (غيرها 403 SCOPE_DENIED، وغير المعروف 404 NOT_FOUND):',
  ];
  for (const action of actionsForGrant(ctx)) {
    const suffix = action.op === 'arabic' ? ' ?text=... (أو ?items=...&q=... لعملية rank)' : '';
    lines.push(`GET ${action.href}${suffix} — ${action.summaryAr} [${action.module} · effect: ${action.effect}]`);
  }
  lines.push('');
  lines.push('تنبيه أمني: الرابط نفسه سر — من يملكه يملك صلاحياته حتى إلغائه أو انتهائه.');
  lines.push('أضف ?format=json لأي مسار للحصول على JSON بدل النص.');
  return `${lines.join('\n')}\n`;
}

export function buildHelpJson(ctx: PcpRenderContext) {
  return {
    pcp: '0.5',
    modules: advertisedModuleIds(ctx.grant.modules),
    readonlyNoteAr: 'منح قراءة فقط في المرحلة الأولى؛ الكتابات مرحلة لاحقة محكومة بإيصال وتأكيد.',
    actions: actionsForGrant(ctx),
  };
}
