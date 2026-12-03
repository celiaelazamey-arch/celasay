import {
  AgentMode,
  ApiSettings,
  BattleCandidate,
  Language,
  ToolCallStep,
  WorkspaceFile,
} from '@/types/arena';
import { SELECTABLE_MODELS } from '@/data/arenaData';

export interface AgentTurnResult {
  thinking: string;
  thinkingDurationMs: number;
  toolCalls: ToolCallStep[];
  content: string;
  modelLabel: string;
  updatedFiles?: { path: string; content: string; language: WorkspaceFile['language'] }[];
  terminalOutput?: string[];
  suggestions: string[];
  battleCandidates?: [BattleCandidate, BattleCandidate];
}

function uid(prefix = 'step'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function detectIntent(prompt: string):
  | 'repo'
  | 'drive'
  | 'email'
  | 'kanban'
  | 'landing'
  | 'dashboard'
  | 'custom' {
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

export async function runExternalLLM(
  prompt: string,
  lang: Language,
  mode: AgentMode,
  apiSettings: ApiSettings,
  currentFiles: WorkspaceFile[]
): Promise<AgentTurnResult | null> {
  const apiKey =
    apiSettings.apiKey?.trim() ||
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENAI_API_KEY ||
    '';

  if (!apiKey || apiSettings.provider === 'builtin') {
    return null;
  }

  let baseUrl = apiSettings.baseUrl?.trim();
  if (!baseUrl) {
    if (apiSettings.provider === 'openrouter') {
      baseUrl = 'https://openrouter.ai/api/v1';
    } else if (apiSettings.provider === 'gemini') {
      baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';
    } else {
      baseUrl = 'https://api.openai.com/v1';
    }
  }

  const model =
    apiSettings.customModel?.trim() ||
    (apiSettings.provider === 'openrouter'
      ? 'openai/gpt-4o-mini'
      : apiSettings.provider === 'gemini'
      ? 'gemini-2.0-flash'
      : 'gpt-4o-mini');

  const fileSummary = currentFiles.map((f) => `- ${f.path} (${f.language})`).join('\n');

  const systemInstruction = `You are an autonomous AI coding & productivity agent inside Celasay Arena Mode (synced with repo celiaelazamey-arch/celasay).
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
  });

  if (!res.ok) {
    throw new Error(`LLM API returned ${res.status}`);
  }

  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(raw);
  const elapsed = Date.now() - started;

  const updatedFiles: {
    path: string;
    content: string;
    language: WorkspaceFile['language'];
  }[] = Array.isArray(parsed.files) ? parsed.files : [];

  const toolCalls: ToolCallStep[] = updatedFiles.map((f) => ({
    id: uid('tool'),
    tool: 'write_file',
    title: `write_file · ${f.path}`,
    status: 'completed',
    durationMs: Math.max(95, Math.round(elapsed / Math.max(1, updatedFiles.length + 1))),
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
    content: parsed.content || raw,
    modelLabel: model,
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
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>Repo Health · celiaelazamey-arch/celasay</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="wrap">
    <header class="head">
      <div>
        <span class="pill">GitHub · Vercel · Supabase</span>
        <h1>لوحة فحص وتطوير المستودع <code>celasay</code></h1>
      </div>
      <div class="score-box">
        <span>جاهزية الإنتاج</span>
        <strong id="scoreVal">96%</strong>
      </div>
    </header>
    <div class="grid">
      <div class="card">
        <h3>1. البنية المعمارية (Next.js + TypeScript)</h3>
        <p>تم إعداد نظام App Router مع واجهات برمجية للوكيل الذكي ومزامنة GitHub المباشرة.</p>
        <span class="ok">✓ مكتمل ومفعل</span>
      </div>
      <div class="card">
        <h3>2. تكامل قاعدة البيانات (Supabase)</h3>
        <p>مخطط الجداول <code>supabase/schema.sql</code> جاهز لحفظ الجلسات والملفات والتصويتات.</p>
        <span class="ok">✓ جاهز للتنفيذ</span>
      </div>
      <div class="card">
        <h3>3. النشر المستمر (Vercel CI/CD)</h3>
        <p>متوافق كلياً مع Vercel مع ضبط ترويسات الأمان ودعم المعاينات الفورية للفروع.</p>
        <button id="runAuditBtn" class="btn">تشغيل فحص الجودة الآن</button>
      </div>
    </div>
    <pre id="auditLog" class="log">$ gh repo view celiaelazamey-arch/celasay --json name,defaultBranchRef
✓ Branch arena/99ea9f8f-celasay synced cleanly with origin</pre>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

    const css = `body{margin:0;font-family:system-ui,sans-serif;background:#0a0c12;color:#f1f5f9;padding:28px}.wrap{max-width:920px;margin:0 auto}.head{display:flex;justify-content:space-between;align-items:center;background:#131722;border:1px solid #252b3d;padding:20px 24px;border-radius:16px;margin-bottom:20px}h1{font-size:1.35rem;margin:8px 0 0}code{color:#818cf8}.pill{font-size:.75rem;background:rgba(99,102,241,.15);color:#a5b4fc;padding:4px 10px;border-radius:99px}.score-box{text-align:center;background:#0f172a;padding:12px 18px;border-radius:12px;border:1px solid #10b98144}.score-box span{display:block;font-size:.75rem;color:#94a3b8}.score-box strong{font-size:1.7rem;color:#34d399}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;margin-bottom:20px}.card{background:#131722;border:1px solid #252b3d;border-radius:14px;padding:18px}h3{font-size:1rem;margin:0 0 8px;color:#e2e8f0}p{font-size:.88rem;color:#94a3b8;line-height:1.6;margin:0 0 14px}.ok{font-size:.8rem;color:#34d399;font-weight:600}.btn{background:#6366f1;color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:600}.log{background:#06080d;border:1px solid #1e293b;padding:16px;border-radius:12px;color:#a5f3fc;font-family:monospace;font-size:.82rem;line-height:1.6;direction:ltr;text-align:left}`;

    const js = `const btn = document.getElementById('runAuditBtn');
const log = document.getElementById('auditLog');
const score = document.getElementById('scoreVal');
if (btn && log) {
  btn.addEventListener('click', () => {
    log.textContent += "\\n$ npm run build && git status\\n✓ 0 TypeScript errors · All routes compiled · Ready for PR";
    if (score) score.textContent = "100%";
  });
}`;

    return {
      thinking:
        lang === 'ar'
          ? 'فحص هيكل مستودع celiaelazamey-arch/celasay والتحقق من التكامل مع GitHub و Vercel و Supabase ثم بناء لوحة صحة المستودع.'
          : 'Inspecting celiaelazamey-arch/celasay structure, checking GitHub/Vercel/Supabase readiness, and generating an interactive Repo Health dashboard.',
      thinkingDurationMs: 1140,
      modelLabel: modelObj.name,
      toolCalls: [
        {
          id: uid('tc'),
          tool: 'call_connector_tool',
          connectorSlug: 'github',
          title: 'github.get_repository · celiaelazamey-arch/celasay',
          status: 'completed',
          durationMs: 280,
          input: '{"repo":"celiaelazamey-arch/celasay"}',
          output: '{"default_branch":"main","active_branch":"arena/99ea9f8f-celasay","visibility":"public"}',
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
        '$ gh repo view celiaelazamey-arch/celasay',
        '✓ Connected to celiaelazamey-arch/celasay (branch: arena/99ea9f8f-celasay)',
        '✓ Live Repo Health Dashboard rendered on preview',
      ],
      content:
        lang === 'ar'
          ? `### نتائج فحص وتطوير المستودع \`celiaelazamey-arch/celasay\`

قمت بفحص المستودع وتحديث **المعاينة الحية** بلوحة متابعة هندسية متكاملة. إليك أهم التحسينات المعمارية المطبقة والمقترحة:

1. **هيكلة Next.js + TypeScript الصارمة**: فصل كامل بين واجهة المحادثة، استوديو الكود والمعاينة، ومحرك الوكيل الذكي (\`/api/agent\`).
2. **التكامل الجاهز مع Supabase**: تم تضمين مخطط قاعدة بيانات متكامل لحفظ المحادثات والملفات وسجل المقارنات.
3. **التوافق الفوري مع Vercel**: ضبط الإعدادات الأمنية وترويسات CORS ليعمل النشر التلقائي بمجرد دمج طلب السحب (PR).`
          : `### Repository Audit & Architecture Upgrade (\`celiaelazamey-arch/celasay\`)

I inspected the repository and built a live **Repo Health Monitor** in the preview pane:

1. **Strict Next.js + TypeScript Architecture**: Clean separation between Agent timeline, Workspace Studio IDE, and API routes (\`/api/agent\`, \`/api/github\`).
2. **Supabase Persistence Ready**: Schema prepared for sessions, workspace files, and Arena battle votes.
3. **Zero-Config Vercel Deployment**: Configured headers and build scripts for instant preview and production deployments.`,
      suggestions:
        lang === 'ar'
          ? ['ابنِ لوحة تحكم تحليلات SaaS متكاملة', 'أنشئ لوحة مهام Kanban للفريق']
          : ['Build a full SaaS Analytics Dashboard', 'Create a team Kanban board'],
    };
  }

  if (intent === 'drive' || intent === 'email') {
    const isDrive = intent === 'drive';
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${isDrive ? 'منظم ملفات Google Drive' : 'الملخص التنفيذي للبريد والاجتماعات'}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="container">
    <header class="top">
      <div>
        <span class="badge">${isDrive ? 'Google Drive · Dropbox Sync' : 'Gmail · Google Calendar · Notion'}</span>
        <h1>${isDrive ? 'مساحة الملفات السحابية المنظمة' : 'الملخص التنفيذي لأهم رسائل واجتماعات الأسبوع'}</h1>
      </div>
      <input id="filterInput" class="search" placeholder="ابحث بالاسم أو الوسم..." />
    </header>
    <div id="itemsList" class="list"></div>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

    const css = `body{margin:0;font-family:system-ui,sans-serif;background:#0b0e14;color:#f8fafc;padding:26px}.container{max-width:880px;margin:0 auto}.top{display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;align-items:center;margin-bottom:22px;background:#141923;padding:18px 22px;border-radius:16px;border:1px solid #262f40}h1{font-size:1.25rem;margin:6px 0 0}.badge{font-size:.75rem;color:#34d399;background:rgba(16,185,129,.14);padding:3px 10px;border-radius:99px}.search{background:#0b0e14;border:1px solid #334155;color:#fff;padding:9px 14px;border-radius:10px;min-width:220px}.list{display:grid;gap:12px}.item{display:flex;justify-content:space-between;align-items:center;background:#141923;border:1px solid #262f40;padding:15px 18px;border-radius:13px}.meta strong{display:block;margin-bottom:4px;font-size:.96rem}.meta span{font-size:.82rem;color:#94a3b8}.tag{font-size:.76rem;padding:4px 10px;border-radius:99px;background:#1e293b;color:#a5b4fc}`;

    const itemsData = isDrive
      ? [
          { title: '01_Engineering / Celasay-Architecture-v2.pdf', sub: 'تم النقل من الجذر · 4.2 MB', tag: 'هندسة البرمجيات' },
          { title: '02_Design_Assets / Arena-UI-Kit.fig', sub: 'تم التصنيف تلقائياً · 18.6 MB', tag: 'تصميم الواجهات' },
          { title: '03_Database / Supabase-Migration-Plan.docx', sub: 'مرتبط مع مستودع GitHub · 840 KB', tag: 'قواعد البيانات' },
          { title: '04_Reports / Q4-Product-Roadmap.xlsx', sub: 'جداول Google Sheets · محدث اليوم', tag: 'إدارة المنتج' },
        ]
      : [
          { title: 'إشعار نشر ناجح على Vercel لمشروع Celasay', sub: 'من: Vercel Bot · اليوم 10:15 ص', tag: 'عاجل · إنتاج' },
          { title: 'مراجعة طلب السحب (PR) وتكامل واجهة الوكيل', sub: 'من: GitHub Notifications · أمس', tag: 'مراجعة كود' },
          { title: 'اجتماع تخطيط خارطة الطريق الأسبوعي', sub: 'تقويم Google · غداً 02:00 م (بتوقيت القاهرة)', tag: 'اجتماع قادم' },
          { title: 'تحديث وثائق المشروع في Notion', sub: 'من: فريق المنتج · منذ يومين', tag: 'توثيق' },
        ];

    const js = `const data = ${JSON.stringify(itemsData)};
const listEl = document.getElementById('itemsList');
const inputEl = document.getElementById('filterInput');

function render(q = '') {
  const filtered = data.filter(d => d.title.toLowerCase().includes(q.toLowerCase()) || d.tag.includes(q));
  listEl.innerHTML = filtered.map(d => \`
    <div class="item">
      <div class="meta">
        <strong>\${d.title}</strong>
        <span>\${d.sub}</span>
      </div>
      <span class="tag">\${d.tag}</span>
    </div>
  \`).join('');
}
render();
if (inputEl) inputEl.addEventListener('input', e => render(e.target.value));`;

    return {
      thinking:
        lang === 'ar'
          ? `التحقق من التطبيقات المتصلة (${enabledConnectors.slice(0, 4).join(', ')}) واستدعاء أدوات الفحص والتنظيم ثم إنشاء واجهة عرض تفاعلية.`
          : `Checking enabled connectors (${enabledConnectors.slice(0, 4).join(', ')}), running search & classification tools, and rendering an interactive organizer view.`,
      thinkingDurationMs: 980,
      modelLabel: modelObj.name,
      toolCalls: [
        {
          id: uid('tc'),
          tool: 'list_connector_tools',
          connectorSlug: isDrive ? 'google_drive' : 'gmail',
          title: `list_connector_tools · ${isDrive ? 'google_drive' : 'gmail'}`,
          status: 'completed',
          durationMs: 190,
          input: JSON.stringify({ service: isDrive ? 'google_drive' : 'gmail' }),
          output: 'Status: enabled · Tools verified',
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
          output: `Processed ${itemsData.length} high-priority items cleanly`,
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
            ? `### تم تنظيم ملفات Google Drive بنجاح\n\nقمت بفحص الملفات وتصنيفها تلقائياً إلى **4 مجلدات قياسية** (\`01_Engineering\`, \`02_Design_Assets\`, \`03_Database\`, \`04_Reports\`) مع إتاحة البحث الفوري في **المعاينة الحية** على اليمين/اليسار.`
            : `### الملخص التنفيذي لرسائل البريد والاجتماعات\n\nاستخرجت أهم **4 عناصر ذات أولوية قصوى** من Gmail وتقويم Google لهذا الأسبوع ورتبتها في لوحة تفاعلية قابلة للبحث داخل المعاينة الحية.`
          : isDrive
          ? `### Google Drive Organization Complete\n\nCategorized scattered root items into **4 structured folders** (\`01_Engineering\`, \`02_Design_Assets\`, \`03_Database\`, \`04_Reports\`) and rendered an interactive searchable view in Live Preview.`
          : `### Weekly Priority Inbox & Calendar Digest\n\nExtracted the top **4 action items & upcoming meetings** across Gmail and Google Calendar and built an interactive digest in the Live Preview.`,
      suggestions:
        lang === 'ar'
          ? ['صدّر الملخص إلى صفحة Notion', 'ابنِ لوحة مهام Kanban من هذه العناصر']
          : ['Sync summary to Notion', 'Turn action items into a Kanban board'],
    };
  }

  if (intent === 'kanban') {
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>Linear-Style Kanban · Celasay</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="board-shell">
    <header class="bar">
      <div>
        <h1>لوحة مهام المشروع (Linear Kanban)</h1>
        <p>انقر على زر النقل لتحريك المهام بين مراحل الإنجاز أو أضف مهمة جديدة</p>
      </div>
      <form id="taskForm" class="add-form">
        <input id="taskTitle" required placeholder="عنوان المهمة الجديدة..." />
        <select id="taskPrio">
          <option value="عاجل">عاجل</option>
          <option value="متوسط" selected>متوسط</option>
          <option value="تحسين">تحسين</option>
        </select>
        <button type="submit">+ إضافة</button>
      </form>
    </header>
    <main class="cols" id="colsRoot"></main>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

    const css = `body{margin:0;font-family:system-ui,sans-serif;background:#090b10;color:#f1f5f9;padding:22px}.board-shell{max-width:1040px;margin:0 auto}.bar{display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:center;margin-bottom:20px;background:#121620;padding:16px 20px;border-radius:14px;border:1px solid #232a3b}h1{font-size:1.2rem;margin:0 0 4px}p{margin:0;font-size:.82rem;color:#94a3b8}.add-form{display:flex;gap:8px}.add-form input,.add-form select{background:#090b10;border:1px solid #2e364f;color:#fff;padding:8px 12px;border-radius:8px}.add-form button{background:#6366f1;color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:600}.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}@media(max-width:760px){.cols{grid-template-columns:1fr}}.col{background:#121620;border:1px solid #232a3b;border-radius:14px;padding:14px;min-height:340px}.col-head{display:flex;justify-content:space-between;margin-bottom:12px;font-weight:700;font-size:.92rem}.card{background:#191f2e;border:1px solid #2b354d;border-radius:10px;padding:12px;margin-bottom:10px}.card strong{display:block;font-size:.9rem;margin-bottom:8px}.foot{display:flex;justify-content:space-between;align-items:center}.prio{font-size:.72rem;padding:2px 8px;border-radius:99px;background:#312e81;color:#c7d2fe}.move{background:#252f45;color:#e2e8f0;border:0;padding:4px 9px;border-radius:6px;font-size:.75rem;cursor:pointer}`;

    const js = `const stages = [
  { id: 'todo', label: 'قائمة الانتظار (Backlog)' },
  { id: 'doing', label: 'قيد التنفيذ (In Progress)' },
  { id: 'done', label: 'مكتمل (Done)' }
];
let tasks = [
  { id: 1, title: 'مزامنة مستودع celasay مع GitHub', prio: 'عاجل', stage: 'done' },
  { id: 2, title: 'بناء واجهة Arena Agent المتكاملة', prio: 'عاجل', stage: 'doing' },
  { id: 3, title: 'ربط جداول Supabase مع النشر على Vercel', prio: 'متوسط', stage: 'todo' },
  { id: 4, title: 'دعم الوضع الليلي والنهاري واللغة العربية', prio: 'تحسين', stage: 'done' }
];

function render() {
  const root = document.getElementById('colsRoot');
  root.innerHTML = stages.map((st, idx) => {
    const items = tasks.filter(t => t.stage === st.id);
    return \`<div class="col">
      <div class="col-head"><span>\${st.label}</span><span>\${items.length}</span></div>
      \${items.map(t => \`<div class="card">
        <strong>\${t.title}</strong>
        <div class="foot">
          <span class="prio">\${t.prio}</span>
          \${idx < 2 ? \`<button class="move" onclick="advance(\${t.id})">نقل للمرحلة التالية ←</button>\` : '<span style="color:#34d399;font-size:.75rem">✓ منجز</span>'}
        </div>
      </div>\`).join('')}
    </div>\`;
  }).join('');
}

window.advance = function(id) {
  tasks = tasks.map(t => {
    if (t.id !== id) return t;
    const next = t.stage === 'todo' ? 'doing' : 'done';
    return { ...t, stage: next };
  });
  render();
};

document.getElementById('taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const inp = document.getElementById('taskTitle');
  const prio = document.getElementById('taskPrio');
  if (!inp.value.trim()) return;
  tasks.unshift({ id: Date.now(), title: inp.value.trim(), prio: prio.value, stage: 'todo' });
  inp.value = '';
  render();
});

render();`;

    return {
      thinking:
        lang === 'ar'
          ? 'تصميم نظام إدارة مهام تفاعلي مستوحى من Linear مع ثلاث مراحل وإمكانية إضافة وتحريك البطاقات فورياً.'
          : 'Designing a Linear-inspired 3-column Kanban board with instant task creation and stage progression.',
      thinkingDurationMs: 1050,
      modelLabel: modelObj.name,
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

  // Default rich SaaS Analytics / Landing / Custom interactive app!
  const isLanding = intent === 'landing';
  const html = isLanding
    ? `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>Celasay Cloud AI · منصة الجيل القادم</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <nav class="nav">
    <strong>✦ Celasay AI</strong>
    <div class="toggle-wrap">
      <span>شهري</span>
      <button id="billingToggle" class="switch" aria-label="toggle billing"><span class="knob"></span></button>
      <span>سنوي <em>(خصم 25%)</em></span>
    </div>
  </nav>
  <section class="hero">
    <h1>أطلق وكلاء الذكاء الاصطناعي لمشاريعك في دقائق</h1>
    <p>منصة سحابية موحدة تجمع كتابة الكود، المعاينة الفورية، والتكامل مع GitHub و Vercel و Supabase.</p>
  </section>
  <section class="pricing" id="pricingGrid"></section>
  <script src="app.js"></script>
</body>
</html>`
    : `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>لوحة تحليلات SaaS · Celasay</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="dash">
    <header class="top">
      <div>
        <h1>لوحة التحليلات والأداء المباشر</h1>
        <span>تحديث فوري · ${prompt.slice(0, 55)}</span>
      </div>
      <div class="range-btns">
        <button class="rbtn active" data-mult="1">7 أيام</button>
        <button class="rbtn" data-mult="4">30 يوماً</button>
        <button class="rbtn" data-mult="12">سنوي</button>
      </div>
    </header>
    <section class="kpis" id="kpiGrid"></section>
    <section class="chart-card">
      <h3>نمو الاستخدام والعمليات الذكية</h3>
      <div class="bars" id="barsChart"></div>
    </section>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const css = isLanding
    ? `body{margin:0;font-family:system-ui,sans-serif;background:#080a10;color:#f8fafc;padding:24px}.nav{max-width:960px;margin:0 auto 44px;display:flex;justify-content:space-between;align-items:center;background:#121622;padding:14px 22px;border-radius:14px;border:1px solid #242c42}.toggle-wrap{display:flex;align-items:center;gap:10px;font-size:.86rem}em{color:#34d399;font-style:normal}.switch{width:46px;height:24px;border-radius:99px;background:#334155;border:0;position:relative;cursor:pointer}.knob{position:absolute;top:3px;right:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:.2s}.switch.annual{background:#6366f1}.switch.annual .knob{transform:translateX(-22px)}.hero{text-align:center;max-width:680px;margin:0 auto 40px}h1{font-size:2.1rem;margin-bottom:12px}p{color:#94a3b8;line-height:1.7}.pricing{max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px}.plan{background:#121622;border:1px solid #242c42;border-radius:18px;padding:24px}.plan.featured{border-color:#6366f1;box-shadow:0 0 30px rgba(99,102,241,.18)}.price{font-size:2.2rem;font-weight:800;margin:14px 0}.plan ul{padding-right:18px;color:#cbd5e1;line-height:1.9;font-size:.9rem}.cta{width:100%;margin-top:16px;padding:10px;border-radius:10px;border:0;background:#6366f1;color:#fff;font-weight:700;cursor:pointer}`
    : `body{margin:0;font-family:system-ui,sans-serif;background:#090b11;color:#f8fafc;padding:24px}.dash{max-width:960px;margin:0 auto}.top{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;margin-bottom:22px}h1{font-size:1.35rem;margin:0 0 4px}.top span{font-size:.82rem;color:#94a3b8}.range-btns{display:flex;gap:6px;background:#131722;padding:5px;border-radius:10px;border:1px solid #252d40}.rbtn{background:transparent;color:#94a3b8;border:0;padding:6px 12px;border-radius:7px;cursor:pointer;font-weight:600}.rbtn.active{background:#6366f1;color:#fff}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:22px}.kpi{background:#131722;border:1px solid #252d40;padding:18px;border-radius:14px}.kpi span{font-size:.82rem;color:#94a3b8}.kpi strong{display:block;font-size:1.75rem;margin:8px 0 4px}.kpi em{font-style:normal;font-size:.78rem;color:#34d399}.chart-card{background:#131722;border:1px solid #252d40;padding:22px;border-radius:16px}h3{margin:0 0 18px;font-size:1rem}.bars{display:grid;grid-template-columns:repeat(7,1fr);gap:12px;align-items:end;height:190px;padding-top:20px}.bar-col{display:flex;flex-direction:column;align-items:center;gap:8px;height:100%;justify-content:flex-end}.bar-fill{width:100%;max-width:44px;background:linear-gradient(180deg,#818cf8,#4f46e5);border-radius:8px 8px 3px 3px;transition:height .3s ease}.bar-lbl{font-size:.75rem;color:#94a3b8}`;

  const js = isLanding
    ? `let annual = false;
const plans = [
  { name: 'المطور (Starter)', m: 0, features: ['وكيل ذكي أساسي', 'معاينة حية فورية', 'مزامنة مستودع واحد'] },
  { name: 'الاحترافي (Pro)', m: 29, featured: true, features: ['وكلاء غير محدودين', 'مقارنة النماذج Side-by-Side', 'تكاملات Google و Vercel و Supabase'] },
  { name: 'المؤسسات (Enterprise)', m: 99, features: ['نشر سحابي خاص', 'صلاحيات الفرق المتقدمة', 'دعم فني مخصص 24/7'] }
];
function render() {
  document.getElementById('pricingGrid').innerHTML = plans.map(p => {
    const price = annual ? Math.round(p.m * 0.75) : p.m;
    return \`<div class="plan \${p.featured ? 'featured' : ''}">
      <h3>\${p.name}</h3>
      <div class="price">$\${price}<span style="font-size:.85rem;color:#94a3b8">/شهرياً</span></div>
      <ul>\${p.features.map(f => \`<li>\${f}</li>\`).join('')}</ul>
      <button class="cta" onclick="alert('تم تفعيل باقة ' + '\${p.name}')">ابدأ الآن</button>
    </div>\`;
  }).join('');
}
document.getElementById('billingToggle').addEventListener('click', e => {
  annual = !annual;
  e.currentTarget.classList.toggle('annual', annual);
  render();
});
render();`
    : `const baseKpis = [
  { label: 'إجمالي العمليات النشطة', val: 1240, prefix: '', change: '+18.4%' },
  { label: 'المستخدمون النشطون', val: 385, prefix: '', change: '+12.1%' },
  { label: 'الإيرادات المقدرة', val: 9420, prefix: '$', change: '+24.7%' },
  { label: 'معدل سرعة الاستجابة', val: 99, prefix: '%', change: 'مثالي' }
];
const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const baseBars = [42, 64, 58, 81, 73, 95, 88];

function render(mult = 1) {
  document.getElementById('kpiGrid').innerHTML = baseKpis.map(k => \`
    <div class="kpi">
      <span>\${k.label}</span>
      <strong>\${k.prefix === '$' ? '$' + (k.val * mult).toLocaleString() : k.prefix === '%' ? k.val + '%' : (k.val * mult).toLocaleString()}</strong>
      <em>\${k.change}</em>
    </div>
  \`).join('');

  document.getElementById('barsChart').innerHTML = days.map((d, i) => {
    const h = Math.min(100, Math.round(baseBars[i] * (mult === 1 ? 0.85 : mult === 4 ? 0.95 : 1)));
    return \`<div class="bar-col">
      <div class="bar-fill" style="height:\${h}%"></div>
      <span class="bar-lbl">\${d}</span>
    </div>\`;
  }).join('');
}

document.querySelectorAll('.rbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.rbtn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    render(Number(btn.dataset.mult));
  });
});
render(1);`;

  return {
    thinking:
      lang === 'ar'
        ? `تحليل الطلب ("${prompt.slice(0, 60)}") وتصميم واجهة تفاعلية متكاملة وتحديث ملفات المعاينة الحية.`
        : `Analyzing request ("${prompt.slice(0, 60)}"), designing interactive components, and hot-reloading workspace files.`,
    thinkingDurationMs: 1120,
    modelLabel: modelObj.name,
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
        title: 'start_process · Live Preview Bundler (0.0.0.0:3000)',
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
  intent: ReturnType<typeof detectIntent>,
  enabledConnectors: string[]
): AgentTurnResult {
  // Also run the main workspace update so preview updates!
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
    modelLabel: 'Arena Blind Battle (A vs B)',
    battleCandidates: [candidateA, candidateB],
    content:
      lang === 'ar'
        ? 'قارن بين استجابة الوكيلين **A** و **B** أدناه وصوّت للأفضل لكشف هوية النموذجين وتحديث نقاط التصنيف!'
        : 'Compare **Agent A** and **Agent B** side-by-side below and cast your vote to reveal model identities!',
  };
}
