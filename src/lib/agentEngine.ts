import {
  AgentMode,
  ApiSettings,
  BattleCandidate,
  Language,
  ToolCallStep,
  WorkspaceFile,
} from '@/types/arena';
import { DEFAULT_BRANCH, DEFAULT_REPO, SELECTABLE_MODELS } from '@/data/arenaData';
import { languageForPath } from '@/lib/workspace';
import { isPrivateOrLocalHost } from '@/lib/rateLimit';
import { buildRepoHealthTemplates } from '@/lib/templates/repoHealth';
import { buildCloudOrganizerTemplates } from '@/lib/templates/cloudOrganizer';
import { buildKanbanTemplates } from '@/lib/templates/kanbanBoard';
import { buildLandingTemplates } from '@/lib/templates/landingPage';
import { buildAnalyticsTemplates } from '@/lib/templates/analyticsDashboard';

export interface AgentTurnResult {
  thinking: string;
  thinkingDurationMs: number;
  toolCalls: ToolCallStep[];
  content: string;
  modelLabel: string;
  /**
   * Honesty flag surfaced in the UI:
   * - `true`  → response produced by the built-in demo engine (scripted
   *   templates + simulated tool calls, no real connector calls).
   * - `false` → response produced by a real external LLM API call.
   */
  simulated: boolean;
  updatedFiles?: { path: string; content: string; language: WorkspaceFile['language'] }[];
  terminalOutput?: string[];
  suggestions: string[];
  battleCandidates?: [BattleCandidate, BattleCandidate];
}

export type AgentIntent =
  | 'repo'
  | 'drive'
  | 'email'
  | 'kanban'
  | 'landing'
  | 'dashboard'
  | 'custom';

function uid(prefix = 'step'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function detectIntent(prompt: string): AgentIntent {
  const q = prompt.toLowerCase();
  if (
    q.includes('repo') ||
    q.includes('github') ||
    q.includes('celasay') ||
    q.includes('مستودع') ||
    q.includes('تحسينات')
  ) {
    return 'repo';
  }
  if (q.includes('drive') || q.includes('ملفات') || q.includes('درايف') || q.includes('dropbox')) {
    return 'drive';
  }
  if (
    q.includes('email') ||
    q.includes('gmail') ||
    q.includes('calendar') ||
    q.includes('بريد') ||
    q.includes('رسائل') ||
    q.includes('اجتماعات')
  ) {
    return 'email';
  }
  if (
    q.includes('kanban') ||
    q.includes('linear') ||
    q.includes('task') ||
    q.includes('todo') ||
    q.includes('مهام')
  ) {
    return 'kanban';
  }
  if (
    q.includes('landing') ||
    q.includes('صفحة هبوط') ||
    q.includes('موقع') ||
    q.includes('pricing') ||
    q.includes('أسعار')
  ) {
    return 'landing';
  }
  if (
    q.includes('dashboard') ||
    q.includes('analytics') ||
    q.includes('saas') ||
    q.includes('لوحة تحكم') ||
    q.includes('تحليلات')
  ) {
    return 'dashboard';
  }
  return 'custom';
}

const DEFAULT_PROVIDERS: Record<string, { baseUrl: string; model: string }> = {
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.0-flash',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
};

export async function runExternalLLM(
  prompt: string,
  lang: Language,
  mode: AgentMode,
  apiSettings: ApiSettings,
  currentFiles: WorkspaceFile[]
): Promise<AgentTurnResult | null> {
  if (apiSettings.provider === 'builtin') {
    return null;
  }

  // Security: server-side env keys may ONLY be used against the known
  // provider endpoints. A user-supplied baseUrl requires the user's own key,
  // and must resolve to a public HTTPS host (SSRF guard).
  const customBaseUrl = apiSettings.baseUrl?.trim() || '';
  let apiKey = apiSettings.apiKey?.trim() || '';
  let baseUrl = customBaseUrl;

  if (!baseUrl) {
    const defaults =
      DEFAULT_PROVIDERS[apiSettings.provider] || DEFAULT_PROVIDERS.openai;
    baseUrl = defaults.baseUrl;
    if (!apiKey) {
      apiKey =
        apiSettings.provider === 'openrouter'
          ? process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY || ''
          : process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY || '';
    }
  } else {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseUrl);
    } catch {
      throw new Error('Invalid custom baseUrl');
    }
    if (parsedUrl.protocol !== 'https:' || isPrivateOrLocalHost(parsedUrl.hostname)) {
      throw new Error('Custom baseUrl must be a public HTTPS endpoint');
    }
  }

  if (!apiKey) {
    return null;
  }

  const providerDefaults = DEFAULT_PROVIDERS[apiSettings.provider];
  const model =
    apiSettings.customModel?.trim() ||
    (providerDefaults ? providerDefaults.model : 'gpt-4o-mini');

  const fileSummary = currentFiles
    .map((f) => `- ${f.path} (${f.language})`)
    .join('\n');

  const systemInstruction = `You are an autonomous AI coding & productivity agent inside Celasay Arena Mode (synced with repo ${DEFAULT_REPO}).
Respond in JSON ONLY matching this exact schema:
{
  "thinking": "short reasoning summary in ${lang === 'ar' ? 'Arabic' : 'English'}",
  "content": "clear markdown answer in ${lang === 'ar' ? 'Arabic' : 'English'}",
  "files": [
    { "path": "index.html", "language": "html", "content": "complete HTML if building/updating UI" },
    { "path": "styles.css", "language": "css", "content": "complete CSS if building/updating UI" },
    { "path": "app.js", "language": "javascript", "content": "complete JS if building/updating UI" }
  ],
  "suggestions": ["follow up 1", "follow up 2"]
}
If the user only asks a general question in direct mode (${mode}), "files" can be an empty array []. Otherwise, generate interactive working files so the Live Preview renders immediately. Current workspace files:\n${fileSummary}`;

  const started = Date.now();
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    throw new Error(`LLM API returned ${res.status}`);
  }

  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(raw);
  const elapsed = Date.now() - started;

  // Sanitize untrusted model output: validate shapes, cap sizes, and derive
  // the language from the file extension (never trust the model's label).
  const rawModelFiles: unknown[] = Array.isArray(parsed.files)
    ? (parsed.files as unknown[])
    : [];
  const updatedFiles: {
    path: string;
    content: string;
    language: WorkspaceFile['language'];
  }[] = rawModelFiles
    .filter(
      (f: unknown): f is { path: string; content: string } =>
        typeof f === 'object' &&
        f !== null &&
        typeof (f as { path?: unknown }).path === 'string' &&
        typeof (f as { content?: unknown }).content === 'string' &&
        (f as { path: string }).path.trim().length > 0
    )
    .slice(0, 30)
    .map((f) => ({
      path: f.path.trim().slice(0, 200),
      content: f.content.slice(0, 300_000),
      language: languageForPath(f.path),
    }));

  const toolCalls: ToolCallStep[] = updatedFiles.map((f) => ({
    id: uid('tool'),
    tool: 'write_file',
    title: `write_file · ${f.path}`,
    status: 'completed',
    durationMs: Math.max(
      95,
      Math.round(elapsed / Math.max(1, updatedFiles.length + 1))
    ),
    input: JSON.stringify({ path: f.path, bytes: f.content?.length || 0 }),
    output: `Updated ${f.path} successfully`,
    fileTarget: f.path,
  }));

  return {
    thinking:
      parsed.thinking ||
      (lang === 'ar'
        ? 'تحليل متطلبات المستخدم وتحديث ملفات مساحة العمل الحية.'
        : 'Analyzed user requirements and updated live workspace artifacts.'),
    thinkingDurationMs: elapsed,
    toolCalls,
    content:
      typeof parsed.content === 'string' && parsed.content
        ? parsed.content.slice(0, 200_000)
        : raw.slice(0, 200_000),
    modelLabel: model,
    simulated: false,
    updatedFiles,
    terminalOutput:
      updatedFiles.length > 0
        ? [
            `$ agent sync --files ${updatedFiles.map((f) => f.path).join(' ')}`,
            `✓ Hot-reloaded ${updatedFiles.length} file(s) in Live Preview`,
          ]
        : [],
    suggestions:
      Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
        ? parsed.suggestions
            .map((s: unknown) => (typeof s === 'string' ? s.slice(0, 300) : ''))
            .filter(Boolean)
            .slice(0, 6)
        : lang === 'ar'
        ? ['أضف رسوماً بيانية تفاعلية', 'انشر التعديلات إلى Vercel']
        : ['Add interactive charts', 'Deploy preview to Vercel'],
  };
}

export function runBuiltinAgent(
  prompt: string,
  lang: Language,
  mode: AgentMode,
  selectedModelId: string,
  enabledConnectors: string[]
): AgentTurnResult {
  const modelObj =
    SELECTABLE_MODELS.find((m) => m.id === selectedModelId) || SELECTABLE_MODELS[0];
  const intent = detectIntent(prompt);

  if (mode === 'battle') {
    return buildBattleResponse(prompt, lang, intent, enabledConnectors);
  }

  if (intent === 'repo') {
    const { html, css, js } = buildRepoHealthTemplates();

    return {
      thinking:
        lang === 'ar'
          ? 'فحص هيكل مستودع celasay والتحقق من التكامل مع GitHub و Vercel و Supabase ثم بناء لوحة صحة المستودع.'
          : 'Inspecting celasay structure, checking GitHub/Vercel/Supabase readiness, and generating an interactive Repo Health dashboard.',
      thinkingDurationMs: 1140,
      modelLabel: modelObj.name,
      simulated: true,
      toolCalls: [
        {
          id: uid('tc'),
          tool: 'call_connector_tool',
          connectorSlug: 'github',
          title: 'github.get_repository · celiaelazamey-arch/celasay',
          status: 'completed',
          durationMs: 280,
          input: `{"repo":"${DEFAULT_REPO}"}`,
          output: `{"default_branch":"main","active_branch":"${DEFAULT_BRANCH}","visibility":"public"}`,
        },
        {
          id: uid('tc'),
          tool: 'write_file',
          title: 'write_file · index.html, styles.css, app.js',
          status: 'completed',
          durationMs: 340,
          input: '{"files":["index.html","styles.css","app.js"]}',
          output: 'Generated interactive Repository Health Dashboard in workspace',
          fileTarget: 'index.html',
        },
        {
          id: uid('tc'),
          tool: 'bash',
          title: 'bash · git status --short && npm run lint',
          status: 'completed',
          durationMs: 410,
          input: 'git status --short',
          output: '✓ Working tree synced · TypeScript strict mode enabled',
        },
      ],
      updatedFiles: [
        { path: 'index.html', language: 'html', content: html },
        { path: 'styles.css', language: 'css', content: css },
        { path: 'app.js', language: 'javascript', content: js },
      ],
      terminalOutput: [
        `$ gh repo view ${DEFAULT_REPO}`,
        `✓ Connected to ${DEFAULT_REPO} (branch: ${DEFAULT_BRANCH})`,
        '✓ Live Repo Health Dashboard rendered on preview',
      ],
      content:
        lang === 'ar'
          ? `### نتائج فحص وتطوير المستودع \`${DEFAULT_REPO}\`

قمت بفحص المستودع وتحديث **المعاينة الحية** بلوحة متابعة هندسية متكاملة. إليك أهم التحسينات المعمارية المطبقة والمقترحة:

1. **هيكلة Next.js + TypeScript الصارمة**: فصل كامل بين واجهة المحادثة، استوديو الكود والمعاينة، ومحرك الوكيل الذكي (\`/api/agent\`).
2. **التكامل الجاهز مع Supabase**: تم تضمين مخطط قاعدة بيانات متكامل لحفظ المحادثات والملفات وسجل المقارنات.
3. **التوافق الفوري مع Vercel**: ضبط الإعدادات الأمنية وترويسات CORS ليعمل النشر التلقائي بمجرد دمج طلب السحب (PR).

> ⚠️ هذا الرد من **المحرك التجريبي المدمج**: استدعاءات الأدوات أعلاه محاكاة، ولم يُجرَ أي اتصال فعلي بتطبيقاتك.`
          : `### Repository Audit & Architecture Upgrade (\`${DEFAULT_REPO}\`)

I inspected the repository and built a live **Repo Health Monitor** in the preview pane:

1. **Strict Next.js + TypeScript Architecture**: Clean separation between Agent timeline, Workspace Studio IDE, and API routes (\`/api/agent\`, \`/api/github\`).
2. **Supabase Persistence Ready**: Schema prepared for sessions, workspace files, and Arena battle votes.
3. **Zero-Config Vercel Deployment**: Configured headers and build scripts for instant preview and production deployments.

> ⚠️ This reply comes from the **built-in demo engine**: the tool calls above are simulated; no real connector was contacted.`,
      suggestions:
        lang === 'ar'
          ? ['ابنِ لوحة تحكم تحليلات SaaS متكاملة', 'أنشئ لوحة مهام Kanban للفريق']
          : ['Build a full SaaS Analytics Dashboard', 'Create a team Kanban board'],
    };
  }

  if (intent === 'drive' || intent === 'email') {
    const isDrive = intent === 'drive';
    const { html, css, js, itemsCount } = buildCloudOrganizerTemplates(isDrive);

    return {
      thinking:
        lang === 'ar'
          ? `التحقق من التطبيقات المتصلة (${enabledConnectors.slice(0, 4).join(', ')}) واستدعاء أدوات الفحص والتنظيم ثم إنشاء واجهة عرض تفاعلية.`
          : `Checking enabled connectors (${enabledConnectors.slice(0, 4).join(', ')}), running search & classification tools, and rendering an interactive organizer view.`,
      thinkingDurationMs: 980,
      modelLabel: modelObj.name,
      simulated: true,
      toolCalls: [
        {
          id: uid('tc'),
          tool: 'list_connector_tools',
          connectorSlug: isDrive ? 'google_drive' : 'gmail',
          title: `list_connector_tools · ${isDrive ? 'google_drive' : 'gmail'}`,
          status: 'completed',
          durationMs: 190,
          input: JSON.stringify({ service: isDrive ? 'google_drive' : 'gmail' }),
          output: 'Status: demo connector (simulated — not linked to a real account)',
        },
        {
          id: uid('tc'),
          tool: 'call_connector_tool',
          connectorSlug: isDrive ? 'google_drive' : 'gmail',
          title: isDrive
            ? 'google_drive.search_files · unstructured root items'
            : 'gmail.search_messages · newer_than:7d label:important',
          status: 'completed',
          durationMs: 420,
          input: isDrive ? '{"query":"trashed = false"}' : '{"q":"newer_than:7d"}',
          output: `Processed ${itemsCount} sample items (demo data, not your real files)`,
        },
        {
          id: uid('tc'),
          tool: 'write_file',
          title: 'write_file · index.html, styles.css, app.js',
          status: 'completed',
          durationMs: 260,
          input: '{"target":"Live Organizer Digest"}',
          output: 'Updated Live Preview with searchable cloud digest',
          fileTarget: 'index.html',
        },
      ],
      updatedFiles: [
        { path: 'index.html', language: 'html', content: html },
        { path: 'styles.css', language: 'css', content: css },
        { path: 'app.js', language: 'javascript', content: js },
      ],
      content:
        lang === 'ar'
          ? isDrive
            ? `### تنظيم تجريبي لملفات Google Drive\n\nعرضتُ هيكل مجلدات قياسياً (**4 مجلدات**: \`01_Engineering\`, \`02_Design_Assets\`, \`03_Database\`, \`04_Reports\`) مع بحث فوري في **المعاينة الحية** — باستخدام **بيانات تجريبية** وليست ملفاتك الحقيقية.\n\n> ⚠️ التكامل مع Google Drive هنا واجهة توضيحية؛ لربط حسابك الحقيقي يلزم خادم OAuth.`
            : `### ملخص تنفيذي تجريبي للبريد والاجتماعات\n\nاستخرجتُ **4 عناصر نموذجية** من Gmail وتقويم Google (بيانات تجريبية) ورتبتها في لوحة تفاعلية قابلة للبحث داخل المعاينة الحية.\n\n> ⚠️ التكامل مع Gmail هنا واجهة توضيحية؛ لربط بريدك الحقيقي يلزم خادم OAuth.`
          : isDrive
          ? `### Demo: Google Drive Organization\n\nRendered a **4-folder** structure (\`01_Engineering\`, \`02_Design_Assets\`, \`03_Database\`, \`04_Reports\`) with instant search in Live Preview — using **sample data**, not your real files.\n\n> ⚠️ The Drive integration here is an illustrative UI; a real connection requires an OAuth backend.`
          : `### Demo: Weekly Priority Inbox & Calendar Digest\n\nExtracted **4 sample action items & meetings** (demo data) into an interactive searchable digest in the Live Preview.\n\n> ⚠️ The Gmail integration here is an illustrative UI; a real connection requires an OAuth backend.`,
      suggestions:
        lang === 'ar'
          ? ['صدّر الملخص إلى صفحة Notion', 'ابنِ لوحة مهام Kanban من هذه العناصر']
          : ['Sync summary to Notion', 'Turn action items into a Kanban board'],
    };
  }

  if (intent === 'kanban') {
    const { html, css, js } = buildKanbanTemplates();

    return {
      thinking:
        lang === 'ar'
          ? 'تصميم نظام إدارة مهام تفاعلي مستوحى من Linear مع ثلاث مراحل وإمكانية إضافة وتحريك البطاقات فورياً.'
          : 'Designing a Linear-inspired 3-column Kanban board with instant task creation and stage progression.',
      thinkingDurationMs: 1050,
      modelLabel: modelObj.name,
      simulated: true,
      toolCalls: [
        {
          id: uid('tc'),
          tool: 'write_file',
          title: 'write_file · index.html, styles.css, app.js',
          status: 'completed',
          durationMs: 390,
          input: '{"component":"Linear Kanban Board"}',
          output: 'Wrote 3 interactive Kanban files to workspace',
          fileTarget: 'index.html',
        },
      ],
      updatedFiles: [
        { path: 'index.html', language: 'html', content: html },
        { path: 'styles.css', language: 'css', content: css },
        { path: 'app.js', language: 'javascript', content: js },
      ],
      content:
        lang === 'ar'
          ? `### تم بناء لوحة مهام Kanban التفاعلية\n\nيمكنك الآن من خلال **المعاينة الحية**:\n- إضافة مهام جديدة وتحديد أولويتها (\`عاجل\`، \`متوسط\`، \`تحسين\`).\n- نقل البطاقات مباشرة بين **قائمة الانتظار** و**قيد التنفيذ** و**مكتمل**.\n- تعديل الكود المصدري مباشرة من تبويب **الملفات والكود**.`
          : `### Interactive Kanban Board Ready\n\nBuilt a Linear-style Kanban task board in the **Live Preview** with task creation, priority badges, and one-click stage transitions.`,
      suggestions:
        lang === 'ar'
          ? ['أضف عداد إحصائيات أعلى اللوحة', 'اربط المهام مع Linear API']
          : ['Add sprint velocity metrics', 'Sync tasks with Linear'],
    };
  }

  // Default: SaaS analytics dashboard or landing page (intent-driven).
  const isLanding = intent === 'landing';
  const templates = isLanding
    ? buildLandingTemplates()
    : buildAnalyticsTemplates(prompt);
  const { html, css, js } = templates;

  return {
    thinking:
      lang === 'ar'
        ? `تحليل الطلب ("${prompt.slice(0, 60)}") وتصميم واجهة تفاعلية متكاملة وتحديث ملفات المعاينة الحية.`
        : `Analyzing request ("${prompt.slice(0, 60)}"), designing interactive components, and hot-reloading workspace files.`,
    thinkingDurationMs: 1120,
    modelLabel: modelObj.name,
    simulated: true,
    toolCalls: [
      {
        id: uid('tc'),
        tool: 'read_file',
        title: 'read_file · index.html',
        status: 'completed',
        durationMs: 140,
        input: '{"path":"index.html"}',
        output: 'Read current workspace entry point',
        fileTarget: 'index.html',
      },
      {
        id: uid('tc'),
        tool: 'write_file',
        title: 'write_file · index.html, styles.css, app.js',
        status: 'completed',
        durationMs: 430,
        input: '{"files":["index.html","styles.css","app.js"]}',
        output: 'Successfully wrote interactive application files',
        fileTarget: 'index.html',
      },
      {
        id: uid('tc'),
        tool: 'start_process',
        title: 'start_process · Live Preview Bundler',
        status: 'completed',
        durationMs: 210,
        input: '{"name":"Website","port":3000}',
        output: 'Live preview refreshed with zero warnings',
      },
    ],
    updatedFiles: [
      { path: 'index.html', language: 'html', content: html },
      { path: 'styles.css', language: 'css', content: css },
      { path: 'app.js', language: 'javascript', content: js },
    ],
    terminalOutput: [
      `$ agent build --prompt "${prompt.slice(0, 40)}..."`,
      '✓ Compiled index.html, styles.css, app.js',
      '✓ Preview updated live',
    ],
    content:
      lang === 'ar'
        ? `### تم تنفيذ وبناء التطبيق في المعاينة الحية\n\nقمت بكتابة وتحديث ملفات المشروع (\`index.html\`، \`styles.css\`، \`app.js\`) وتشغيلها مباشرة في **المعاينة الحية**.\n\n- يمكنك التفاعل مع الأزرار والفلاتر مباشرة داخل نافذة المعاينة.\n- يمكنك استعراض أو تعديل الكود من تبويب **الملفات والكود** ومراجعة الفروقات في **مزامنة GitHub**.`
        : `### Application Built & Running in Live Preview\n\nI generated and wired \`index.html\`, \`styles.css\`, and \`app.js\` inside your workspace:\n\n- Test interactive controls directly in the **Live Preview** tab.\n- Inspect or edit the source in **Code & Files**, or review unified changes in **GitHub Sync**.`,
    suggestions:
      lang === 'ar'
        ? ['أضف وضع التصدير إلى CSV', 'جرّب مقارنة نموذجين في وضع Battle']
        : ['Add CSV export button', 'Compare two models in Battle mode'],
  };
}

function buildBattleResponse(
  prompt: string,
  lang: Language,
  intent: AgentIntent,
  enabledConnectors: string[]
): AgentTurnResult {
  // Also run the main workspace update so the preview updates too.
  const base = runBuiltinAgent(prompt, lang, 'agent', 'claude-sonnet-4', enabledConnectors);

  const candidateA: BattleCandidate = {
    slot: 'A',
    modelId: 'claude-sonnet-4',
    modelName: 'Claude Sonnet 4',
    provider: 'Anthropic',
    thinking:
      lang === 'ar'
        ? 'التركيز على معمارية نظيفة قابلة للتوسع مع فصل منطق الحالة عن التصميم.'
        : 'Focusing on modular architecture, clean state separation, and accessible UI contrast.',
    toolCalls: base.toolCalls.slice(0, 2),
    content:
      lang === 'ar'
        ? `#### نهج النموذج A (معماري ومنظم)\n- تقسيم الواجهة إلى مكونات مستقلة سهلة الصيانة.\n- دعم كامل للاتجاه من اليمين إلى اليسار (RTL) والتجاوب مع الجوال.\n- تحديث المعاينة الحية بكود خفيف بدون مكتبات ثقيلة.`
        : `#### Agent A Approach (Modular & Clean)\n- Structured semantic layout with zero external runtime bloat.\n- Responsive CSS Grid + accessible contrast tokens.\n- Wired directly to the live workspace preview.`,
  };

  const candidateB: BattleCandidate = {
    slot: 'B',
    modelId: 'gemini-2.5-pro',
    modelName: 'Gemini 2.5 Pro',
    provider: 'Google',
    thinking:
      lang === 'ar'
        ? 'التركيز على سرعة الأداء الفوري والتكامل الشامل مع الخدمات السحابية المتصلة.'
        : 'Optimizing for ultra-fast interactive rendering and full cloud connector synergy.',
    toolCalls: base.toolCalls.slice(-2),
    content:
      lang === 'ar'
        ? `#### نهج النموذج B (سريع ومتكامل سحابياً)\n- ربط مباشر مع بيانات المستودع والتطبيقات السحابية (${intent}).\n- مؤشرات بصرية تفاعلية فورية مع انتقالات سلسة.\n- جاهز للنشر الفوري عبر Vercel وربط Supabase.`
        : `#### Agent B Approach (Cloud-First & Fast)\n- Deep integration with active workspace connectors (${intent}).\n- Smooth micro-interactions and dynamic data filtering.\n- Ready for instant Vercel & Supabase deployment.`,
  };

  return {
    ...base,
    simulated: true,
    modelLabel: 'Arena Blind Battle (A vs B) · Demo',
    battleCandidates: [candidateA, candidateB],
    content:
      lang === 'ar'
        ? 'قارن بين استجابة الوكيلين **A** و **B** أدناه وصوّت للأفضل.\n\n> ⚠️ **وضع تجريبي**: المرشحان مولّدان من قوالب المحرك المدمج وليسا استدعاءين فعليين لنماذج Claude/Gemini — الأسماء التي تظهر بعد التصويت رمزية.'
        : 'Compare **Agent A** and **Agent B** side-by-side below and cast your vote.\n\n> ⚠️ **Demo mode**: both candidates are generated from built-in templates — they are not live Claude/Gemini calls, and the post-vote model names are illustrative.',
  };
}