import { Activity, Blocks, Globe2, Plus, Settings2, Terminal, Trophy, type LucideIcon } from 'lucide-react';

/**
 * أوامر Cmd+K — قائمة واحدة تُبنى هنا بدل تكرارها في الصفحة، كي تُختبَر
 * كدالة نقية. كل أمر ينفّذ فعلاً ما يقوله: القائمة تتضمن كونسول التشخيص
 * وفحص الصحة المباشر والوصول السريع للموصّلات (الأمر «التطبيقات المتصلة»
 * كان موجودًا ويُنقل هنا كما هو — لا نُكرّره).
 */
export interface CommandDeckAction {
  label: string;
  shortcut: string;
  icon: LucideIcon;
  run: () => void;
}

export interface CommandDeckDeps {
  lang: 'ar' | 'en';
  onNewSession: () => void;
  onOpenLeaderboard: () => void;
  onOpenConnectors: () => void;
  onOpenSettings: () => void;
  onToggleLanguage: () => void;
  onOpenDiagnosticsConsole: () => void;
  onRunHealthCheck: () => void;
}

export function buildCommandDeckActions(deps: CommandDeckDeps): CommandDeckAction[] {
  const ar = deps.lang === 'ar';
  return [
    {
      label: ar ? 'جلسة وكيل جديدة' : 'New agent session',
      shortcut: '⌘ ↵',
      icon: Plus,
      run: deps.onNewSession,
    },
    {
      label: ar ? 'التبديل إلى لوحة النماذج' : 'Open model leaderboard',
      shortcut: '01',
      icon: Trophy,
      run: deps.onOpenLeaderboard,
    },
    {
      label: ar ? 'التطبيقات المتصلة' : 'Connected apps',
      shortcut: '02',
      icon: Blocks,
      run: deps.onOpenConnectors,
    },
    {
      label: ar ? 'إعدادات المزود والمفاتيح' : 'Provider and API settings',
      shortcut: '03',
      icon: Settings2,
      run: deps.onOpenSettings,
    },
    {
      label: ar ? 'تغيير لغة الواجهة' : 'Switch interface language',
      shortcut: '04',
      icon: Globe2,
      run: deps.onToggleLanguage,
    },
    {
      label: ar ? 'فتح كونسول التشخيص' : 'Open diagnostics console',
      shortcut: '05',
      icon: Terminal,
      run: deps.onOpenDiagnosticsConsole,
    },
    {
      label: ar ? 'فحص الصحة المباشر' : 'Run live health check',
      shortcut: '06',
      icon: Activity,
      run: deps.onRunHealthCheck,
    },
  ];
}

/**
 * سطر سجلّ واحد لنتيجة فحص الصحة — كل قيمة من استجابة `/api/health` الفعلية
 * (لا اختراع): الالتزام المختصر، أسماء المزوّدين، ومصدر المقاييس. عند الفشل
 * يُصرَّح بالفشل ولا يُخترع نجاح.
 */
export function formatHealthLogLine(data: unknown): string {
  const body = data as {
    commitSha?: unknown;
    checks?: { liveLlmProviders?: unknown };
    subsystems?: { metrics?: unknown };
  } | null;
  if (!body || typeof body !== 'object') return '✗ health: استجابة غير صالحة / invalid response';
  const sha = typeof body.commitSha === 'string' && /^[0-9a-f]{7,40}$/i.test(body.commitSha)
    ? body.commitSha.slice(0, 7)
    : '—';
  const providers = Array.isArray(body.checks?.liveLlmProviders)
    ? body.checks.liveLlmProviders.filter((name): name is string => typeof name === 'string')
    : [];
  const metrics =
    body.subsystems?.metrics === 'redis' || body.subsystems?.metrics === 'memory'
      ? body.subsystems.metrics
      : '—';
  return `✓ health · sha=${sha} · providers=${providers.length ? providers.join(',') : 'none'} · metrics=${metrics}`;
}
