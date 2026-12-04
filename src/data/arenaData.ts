import {
  ConnectorApp,
  LeaderboardEntry,
  SelectableModel,
  WorkspaceFile,
} from '@/types/arena';

export const DEFAULT_REPO = 'celiaelazamey-arch/celasay';
// Default branch shown for new sessions. The real active branch lives on each session.
export const DEFAULT_BRANCH = 'main';

export const SELECTABLE_MODELS: SelectableModel[] = [
  {
    id: 'auto',
    name: 'Auto (Frontier Router)',
    provider: 'Arena Router',
    badge: 'Recommended',
    elo: 1412,
    speed: 'Balanced',
  },
  {
    id: 'claude-sonnet-4',
    name: 'Claude Sonnet 4',
    provider: 'Anthropic',
    badge: 'Top Agent',
    elo: 1405,
    speed: 'Balanced',
  },
  {
    id: 'gpt-4.1',
    name: 'GPT-4.1',
    provider: 'OpenAI',
    badge: 'Coding',
    elo: 1396,
    speed: 'Fast',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'Google',
    badge: '1M Context',
    elo: 1401,
    speed: 'Fast',
  },
  {
    id: 'deepseek-r1',
    name: 'DeepSeek R1',
    provider: 'DeepSeek',
    badge: 'Open Weight',
    elo: 1378,
    speed: 'Deep',
  },
  {
    id: 'qwen-3-coder',
    name: 'Qwen 3 Coder 480B',
    provider: 'Alibaba',
    badge: 'Open Weight',
    elo: 1371,
    speed: 'Fast',
  },
];

export const INITIAL_CONNECTORS: ConnectorApp[] = [
  {
    slug: 'github',
    name: 'GitHub',
    nameAr: 'جيت هب (GitHub)',
    category: 'dev',
    description: 'Sync branches, inspect commits, open & merge pull requests in celiaelazamey-arch/celasay.',
    descriptionAr: 'مزامنة الفروع وفحص التعديلات وإنشاء طلبات السحب (PR) مع مستودع celiaelazamey-arch/celasay.',
    enabled: true,
    connected: true,
    badgeColor: '#f4f4f5',
    shortCode: 'GH',
    liveResourceUrl: 'https://github.com/celiaelazamey-arch/celasay',
    liveResourceLabel: 'celiaelazamey-arch/celasay',
    tools: [
      { name: 'get_repository', description: 'Inspect repository metadata and default branch' },
      { name: 'list_commits', description: 'Fetch recent commit history from branch' },
      { name: 'create_pull_request', description: 'Create a pull request from active working branch' },
    ],
  },
  {
    slug: 'vercel',
    name: 'Vercel',
    nameAr: 'فيرسل (Vercel)',
    category: 'dev',
    description: 'Vercel hosting & deployment integration (status verified via /api/vercel).',
    descriptionAr: 'تكامل الاستضافة والنشر على Vercel (يتم التحقق من الحالة عبر /api/vercel).',
    enabled: true,
    connected: false,
    badgeColor: '#ffffff',
    shortCode: '▲',
    tools: [
      { name: 'list_projects', description: 'List Vercel projects linked to GitHub' },
      { name: 'get_deployments', description: 'Inspect preview & production deployment status' },
      { name: 'deploy_project', description: 'Trigger a new deployment from Git branch' },
    ],
  },
  {
    slug: 'supabase',
    name: 'Supabase',
    nameAr: 'سوبابيس (Supabase)',
    category: 'dev',
    description: 'Supabase PostgreSQL database (fjvwinhmqrgpegcpkwwb) for agent_sessions, agent_messages & workspace_files.',
    descriptionAr: 'قاعدة بيانات Supabase PostgreSQL (fjvwinhmqrgpegcpkwwb) لجداول الجلسات والرسائل والملفات.',
    enabled: true,
    connected: true,
    badgeColor: '#3ecf8e',
    shortCode: 'SB',
    liveResourceUrl: 'https://supabase.com/dashboard/project/fjvwinhmqrgpegcpkwwb',
    liveResourceLabel: 'DB: fjvwinhmqrgpegcpkwwb',
    tools: [
      { name: 'list_projects', description: 'List Supabase database projects' },
      { name: 'execute_query', description: 'Execute SQL query on fjvwinhmqrgpegcpkwwb' },
      { name: 'create_migration', description: 'Apply versioned DDL migration to Postgres' },
    ],
  },
  {
    slug: 'linear',
    name: 'Linear',
    nameAr: 'لينير (Linear)',
    category: 'dev',
    description: 'Demo connector · Team "celia-s" resources: Project "Celasay Arena Agent" & Issue CEL-12.',
    descriptionAr: 'وصلة توضيحية · موارد فريق "celia-s": مشروع Celasay Arena Agent والمهمة CEL-12.',
    enabled: true,
    connected: false,
    badgeColor: '#5e6ad2',
    shortCode: 'LN',
    liveResourceUrl: 'https://linear.app/celia-s/issue/CEL-12/launch-celasay-arena-agent-production-and-full-ecosystem-sync',
    liveResourceLabel: 'Linear · CEL-12',
    tools: [
      { name: 'list_issues', description: 'Query active issues and sprint backlog' },
      { name: 'create_issue', description: 'Create a tracked engineering issue' },
    ],
  },
  {
    slug: 'google_drive',
    name: 'Google Drive',
    nameAr: 'جوجل درايف',
    category: 'cloud',
    description: 'Demo connector · Sample cloud folder "Celasay Arena Workspace" layout.',
    descriptionAr: 'وصلة توضيحية · نموذج مجلد سحابي "Celasay Arena Workspace".',
    enabled: true,
    connected: false,
    badgeColor: '#34a853',
    shortCode: 'GD',
    liveResourceUrl: 'https://drive.google.com/drive/folders/1y8nFV2qckekaqpzeeM9PxpgLz1IuYhZK',
    liveResourceLabel: 'Folder: Celasay Workspace',
    tools: [
      { name: 'search_files', description: 'Search Drive files and folders by query' },
      { name: 'update_file', description: 'Move and organize files into clean folders' },
    ],
  },
  {
    slug: 'gmail',
    name: 'Gmail',
    nameAr: 'جيميل (Gmail)',
    category: 'productivity',
    description: 'Demo connector · Gmail drafts-style digest UI (not linked to any mailbox).',
    descriptionAr: 'وصلة توضيحية · واجهة ملخص بريد بنمط مسودات Gmail (غير متصلة بأي بريد).',
    enabled: true,
    connected: false,
    badgeColor: '#ea4335',
    shortCode: 'GM',
    liveResourceUrl: 'https://mail.google.com/mail/u/0/#drafts',
    liveResourceLabel: 'Gmail Drafts',
    tools: [
      { name: 'list_messages', description: 'Filter emails by sender, label, or date range' },
      { name: 'create_draft', description: 'Prepare a reply draft without sending unexpectedly' },
    ],
  },
  {
    slug: 'google_calendar',
    name: 'Google Calendar',
    nameAr: 'تقويم جوجل',
    category: 'productivity',
    description: 'Demo connector · Africa/Cairo calendar event shortcuts (read-only links).',
    descriptionAr: 'وصلة توضيحية · اختصارات أحداث تقويم القاهرة (روابط للقراءة فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#4285f4',
    shortCode: 'GC',
    liveResourceUrl: 'https://www.google.com/calendar/event?eid=NXJhNGV1dWVwYmp0ZWZuam4wN2dibzl2dWsgY2VsaWFlbGF6YW1leUBt',
    liveResourceLabel: 'Launch Event (Calendar)',
    tools: [
      { name: 'list_events', description: 'List calendar events in a date window' },
      { name: 'create_event', description: 'Schedule a new meeting or reminder' },
    ],
  },
  {
    slug: 'notion',
    name: 'Notion',
    nameAr: 'نوشن (Notion)',
    category: 'productivity',
    description: 'Demo connector · Documentation hub page "Celasay · Arena Agent Hub" (link only).',
    descriptionAr: 'وصلة توضيحية · صفحة التوثيق المركزية "Celasay · Arena Agent Hub" (رابط فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#e4e4e7',
    shortCode: 'NT',
    liveResourceUrl: 'https://app.notion.com/p/Celasay-Arena-Agent-Hub-42bf7e409712813b9ca8e09e2f16d25f',
    liveResourceLabel: 'Notion Hub Page',
    tools: [
      { name: 'search', description: 'Search Notion pages and data sources' },
      { name: 'create_page', description: 'Create structured documentation pages' },
    ],
  },
  {
    slug: 'dropbox',
    name: 'Dropbox',
    nameAr: 'دروب بوكس',
    category: 'cloud',
    description: 'Demo connector · Backup folder /Celasay-Workspace (link only).',
    descriptionAr: 'وصلة توضيحية · مجلد النسخ الاحتياطي /Celasay-Workspace (رابط فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#0061ff',
    shortCode: 'DB',
    liveResourceUrl: 'https://www.dropbox.com/home/Celasay-Workspace',
    liveResourceLabel: '/Celasay-Workspace',
    tools: [
      { name: 'list_folder', description: 'List Dropbox directory contents' },
      { name: 'upload_file', description: 'Sync workspace files to Dropbox' },
    ],
  },
  {
    slug: 'google_docs',
    name: 'Google Docs',
    nameAr: 'مستندات جوجل',
    category: 'productivity',
    description: 'Demo connector · Document "Celasay · Architecture & Cloud Integration Guide" (link only).',
    descriptionAr: 'وصلة توضيحية · مستند "Celasay · Architecture & Cloud Integration Guide" (رابط فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#4285f4',
    shortCode: 'DC',
    liveResourceUrl: 'https://docs.google.com/document/d/1y_kMIKpju3P1p1RxkJIqW0FOVZ1ri-TWLjXRSpFOaqc/edit',
    liveResourceLabel: 'Architecture Doc',
    tools: [{ name: 'get_document', description: 'Read Google Doc content' }],
  },
  {
    slug: 'google_sheets',
    name: 'Google Sheets',
    nameAr: 'جداول جوجل',
    category: 'productivity',
    description: 'Demo connector · Tracker sheet "Celasay · Arena Leaderboard & Cloud Tracker" (link only).',
    descriptionAr: 'وصلة توضيحية · جدول "Celasay · Arena Leaderboard & Cloud Tracker" (رابط فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#0f9d58',
    shortCode: 'SH',
    liveResourceUrl: 'https://docs.google.com/spreadsheets/d/1QVaZbNczSGEXNJDUxxP5ZJ0FGoRWhHgofrxlYZQgs94/edit',
    liveResourceLabel: 'Leaderboard Sheet',
    tools: [{ name: 'get_values', description: 'Fetch cell ranges from spreadsheet' }],
  },
  {
    slug: 'google_slides',
    name: 'Google Slides',
    nameAr: 'عروض جوجل التقديمية',
    category: 'productivity',
    description: 'Demo connector · Deck "Celasay · Autonomous Agent Platform Deck" (link only).',
    descriptionAr: 'وصلة توضيحية · عرض "Celasay · Autonomous Agent Platform Deck" (رابط فقط).',
    enabled: true,
    connected: false,
    badgeColor: '#f4b400',
    shortCode: 'SL',
    liveResourceUrl: 'https://docs.google.com/presentation/d/1tDKJL-j3JhBRRzfb7rE3WBBxR9orsVUQDbZplg9Ggk4/edit',
    liveResourceLabel: 'Platform Deck',
    tools: [{ name: 'get_presentation', description: 'Read presentation slides' }],
  },
];

export const LEADERBOARD_DATA: LeaderboardEntry[] = [
  {
    rank: 1,
    name: 'Claude Sonnet 4 (Thinking)',
    provider: 'Anthropic',
    elo: 1414,
    ci: '+6 / -6',
    votes: 48920,
    license: 'Proprietary',
    isOpenWeight: false,
    scores: { overall: 1408, agent: 1432, coding: 1429, vision: 1384, arabic: 1395 },
  },
  {
    rank: 2,
    name: 'Gemini 2.5 Pro',
    provider: 'Google',
    elo: 1410,
    ci: '+5 / -5',
    votes: 62410,
    license: 'Proprietary',
    isOpenWeight: false,
    scores: { overall: 1412, agent: 1415, coding: 1409, vision: 1421, arabic: 1416 },
  },
  {
    rank: 3,
    name: 'GPT-4.1',
    provider: 'OpenAI',
    elo: 1401,
    ci: '+6 / -5',
    votes: 55380,
    license: 'Proprietary',
    isOpenWeight: false,
    scores: { overall: 1402, agent: 1406, coding: 1411, vision: 1399, arabic: 1392 },
  },
  {
    rank: 4,
    name: 'o3',
    provider: 'OpenAI',
    elo: 1398,
    ci: '+7 / -7',
    votes: 31800,
    license: 'Proprietary',
    isOpenWeight: false,
    scores: { overall: 1396, agent: 1419, coding: 1422, vision: 1390, arabic: 1384 },
  },
  {
    rank: 5,
    name: 'DeepSeek R1 (0528)',
    provider: 'DeepSeek',
    elo: 1385,
    ci: '+6 / -6',
    votes: 44190,
    license: 'MIT',
    isOpenWeight: true,
    scores: { overall: 1386, agent: 1382, coding: 1398, vision: 1320, arabic: 1376 },
  },
  {
    rank: 6,
    name: 'Qwen 3 235B A22B',
    provider: 'Alibaba',
    elo: 1379,
    ci: '+7 / -6',
    votes: 29450,
    license: 'Apache 2.0',
    isOpenWeight: true,
    scores: { overall: 1377, agent: 1380, coding: 1392, vision: 1352, arabic: 1388 },
  },
  {
    rank: 7,
    name: 'Llama 4 Maverick 17B-128E',
    provider: 'Meta',
    elo: 1358,
    ci: '+6 / -6',
    votes: 38120,
    license: 'Proprietary',
    isOpenWeight: true,
    scores: { overall: 1359, agent: 1351, coding: 1355, vision: 1364, arabic: 1350 },
  },
  {
    rank: 8,
    name: 'Mistral Large 2.1',
    provider: 'Mistral AI',
    elo: 1344,
    ci: '+8 / -8',
    votes: 22910,
    license: 'Proprietary',
    isOpenWeight: false,
    scores: { overall: 1344, agent: 1348, coding: 1352, vision: 1331, arabic: 1362 },
  },
];

export function createInitialWorkspaceFiles(): WorkspaceFile[] {
  const now = new Date().toISOString();
  const indexHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Celasay Workspace · Live Preview</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <span class="pulse"></span>
        <strong>celiaelazamey-arch/celasay</strong>
        <span class="tag">Synced</span>
      </div>
      <button id="themeBtn" class="ghost-btn">تبديل النمط</button>
    </header>

    <main class="hero">
      <div class="badge">Arena Autonomous Workspace · مساحة العمل المستقلة</div>
      <h1>مرحباً بك في بيئة البناء الحية لمشروع <span>Celasay</span></h1>
      <p>
        اكتب أي طلب للوكيل الذكي في المحادثة (مثل بناء لوحة تحكم، متجر إلكتروني، صفحة هبوط، أو تنظيم ملفاتك) وسيقوم بكتابة الكود وتحديث هذه المعاينة فوراً.
      </p>

      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-label">التطبيقات</span>
          <strong class="stat-value" id="appsCount">12</strong>
          <span class="stat-sub">3 حية (GitHub · Vercel · Supabase) · 9 واجهات توضيحية</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">حالة الفرع النشط</span>
          <strong class="stat-value">Active</strong>
          <span class="stat-sub">${DEFAULT_BRANCH}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">نقرات الاختبار الحي</span>
          <strong class="stat-value" id="counterValue">0</strong>
          <button id="incrementBtn" class="action-btn">+ اختبر التفاعل الحي</button>
        </div>
      </div>
    </main>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const stylesCss = `:root {
  --bg: #090b10;
  --card: #12151e;
  --border: #232838;
  --text: #f4f6fb;
  --muted: #94a3b8;
  --accent: #6366f1;
  --accent-glow: rgba(99, 102, 241, 0.22);
}

body.light {
  --bg: #f8fafc;
  --card: #ffffff;
  --border: #e2e8f0;
  --text: #0f172a;
  --muted: #475569;
  --accent: #4f46e5;
  --accent-glow: rgba(79, 70, 229, 0.12);
}

* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: radial-gradient(circle at top, var(--accent-glow), transparent 55%), var(--bg);
  color: var(--text);
  min-height: 100vh;
  transition: background 0.25s ease, color 0.25s ease;
}

.shell {
  max-width: 920px;
  margin: 0 auto;
  padding: 28px 24px;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 18px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 14px;
  margin-bottom: 42px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.92rem;
}

.pulse {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 10px #10b981;
}

.tag {
  background: rgba(16, 185, 129, 0.14);
  color: #34d399;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
}

.hero {
  text-align: center;
}

.badge {
  display: inline-block;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--card);
  border: 1px solid var(--border);
  color: var(--accent);
  font-size: 0.82rem;
  font-weight: 600;
  margin-bottom: 18px;
}

h1 {
  font-size: clamp(1.75rem, 3.6vw, 2.6rem);
  line-height: 1.3;
  margin-bottom: 14px;
}

h1 span {
  color: var(--accent);
}

.hero p {
  max-width: 650px;
  margin: 0 auto 36px;
  color: var(--muted);
  line-height: 1.75;
  font-size: 1rem;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 16px;
}

.stat-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
}

.stat-label {
  font-size: 0.85rem;
  color: var(--muted);
}

.stat-value {
  font-size: 1.85rem;
  font-weight: 700;
}

.stat-sub {
  font-size: 0.78rem;
  color: var(--muted);
}

.action-btn, .ghost-btn {
  cursor: pointer;
  border-radius: 10px;
  font-weight: 600;
  transition: transform 0.12s ease, opacity 0.15s ease;
}

.action-btn {
  margin-top: 6px;
  background: var(--accent);
  color: #fff;
  border: none;
  padding: 8px 16px;
  font-size: 0.85rem;
}

.ghost-btn {
  background: transparent;
  color: var(--text);
  border: 1px solid var(--border);
  padding: 6px 12px;
  font-size: 0.82rem;
}

.action-btn:hover, .ghost-btn:hover {
  opacity: 0.9;
  transform: translateY(-1px);
}`;

  const appJs = `let count = 0;
const counterEl = document.getElementById('counterValue');
const incrementBtn = document.getElementById('incrementBtn');
const themeBtn = document.getElementById('themeBtn');

if (incrementBtn && counterEl) {
  incrementBtn.addEventListener('click', () => {
    count += 1;
    counterEl.textContent = String(count);
  });
}

if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    document.body.classList.toggle('light');
  });
}`;

  const readmeMd = `# Celasay Arena Agent

نسخة متكاملة من **Arena Agent Mode** متزامنة مع المستودع \`celiaelazamey-arch/celasay\`.

## المميزات الأساسية
- وكيل ذكاء اصطناعي مستقل (Agent Mode) مع خطوات التفكير واستدعاء الأدوات.
- وضع المقارنة المباشرة (Side-by-Side Battle Mode) والتصويت لنماذج الذكاء الاصطناعي.
- استوديو عمل مدمج: معاينة حية (Live Preview) + محرر ملفات + عارض فروقات Git + طرفية أوامر.
- مركز التكامل السحابي مع 12 تطبيقاً (GitHub, Vercel, Supabase, Google Workspace, Notion, Linear, Dropbox).
`;

  return [
    {
      path: 'index.html',
      content: indexHtml,
      originalContent: indexHtml,
      language: 'html',
      updatedAt: now,
    },
    {
      path: 'styles.css',
      content: stylesCss,
      originalContent: stylesCss,
      language: 'css',
      updatedAt: now,
    },
    {
      path: 'app.js',
      content: appJs,
      originalContent: appJs,
      language: 'javascript',
      updatedAt: now,
    },
    {
      path: 'README.md',
      content: readmeMd,
      originalContent: readmeMd,
      language: 'markdown',
      updatedAt: now,
    },
  ];
}

export const UI_STRINGS = {
  ar: {
    brandSubtitle: 'وضع الوكيل المستقل',
    newChat: 'محادثة جديدة',
    leaderboard: 'لوحة الصدارة',
    searchHistory: 'البحث والسجل',
    connectedApps: 'التطبيقات المتصلة',
    settings: 'إعدادات النماذج و API',
    signIn: 'تسجيل الدخول',
    account: 'الحساب',
    heroTitle: 'اختبر آفاق الذكاء الاصطناعي المستقل',
    heroSubtitle:
      'نسختك الكاملة من Arena Agent متزامنة مع مستودع celiaelazamey-arch/celasay — خطط، اكتب الكود، اربط تطبيقاتك، وعاين النتائج مباشرة.',
    composerPlaceholder:
      'اطلب من الوكيل بناء تطبيق، تطوير مستودعك، أو تنفيذ مهمة عبر تطبيقاتك المتصلة...',
    send: 'إرسال',
    modeAgent: 'وكيل مستقل (Agent)',
    modeBattle: 'مقارنة نموذجين (Battle)',
    modeDirect: 'محادثة مباشرة',
    workspaceToggle: 'مساحة العمل والمعاينة',
    tabPreview: 'معاينة حية',
    tabCode: 'الملفات والكود',
    tabDiff: 'مزامنة GitHub',
    tabTerminal: 'الطرفية',
    starterChips: [
      {
        label: 'اقترح تحسينات لمستودعي',
        prompt:
          'افحص مستودع celiaelazamey-arch/celasay واقترح تحسينات معمارية شاملة مع بناء لوحة متابعة حالة المستودع في المعاينة الحية.',
      },
      {
        label: 'ابنِ لوحة تحكم SaaS تفاعلية',
        prompt:
          'صمم وابنِ لوحة تحكم تحليلات SaaS متكاملة باللغة العربية تدعم الفلترة والرسوم البيانية وإدارة المستخدمين في المعاينة الحية.',
      },
      {
        label: 'ساعدني في تنظيم ملفات Google Drive',
        prompt:
          'اتصل بتطبيق Google Drive وافحص الملفات المبعثرة ونظمها في هيكل مجلدات احترافي مع عرض ملخص بصري.',
      },
      {
        label: 'استخرج رسائل البريد المهمة هذا الأسبوع',
        prompt:
          'افحص Gmail وتقويم Google لاستخراج أهم الرسائل والاجتماعات هذا الأسبوع وبناء لوحة ملخص تنفيذي.',
      },
      {
        label: 'ابنِ لوحة مهام شبيهة بـ Linear',
        prompt:
          'ابنِ تطبيق إدارة مهام Kanban تفاعلي متكامل مع إمكانية إضافة المهام ونقلها بين الأعمدة وتحديد الأولويات.',
      },
      {
        label: 'صمّم صفحة هبوط عصرية لمنتج تقني',
        prompt:
          'صمّم صفحة هبوط احترافية حديثة مع جدول أسعار تفاعلي شهري/سنوي، قسم مميزات، ونموذج اشتراك.',
      },
    ],
  },
  en: {
    brandSubtitle: 'Autonomous Agent Mode',
    newChat: 'New Chat',
    leaderboard: 'Leaderboard',
    searchHistory: 'Search & History',
    connectedApps: 'Connected Apps',
    settings: 'Models & API Settings',
    signIn: 'Sign in',
    account: 'Account',
    heroTitle: 'Experience the frontier',
    heroSubtitle:
      'Your complete Arena Agent workspace synced with celiaelazamey-arch/celasay — plan, code, connect your tools, and preview live.',
    composerPlaceholder:
      'Ask the agent to build an app, improve your repo, or automate tasks across your connected apps...',
    send: 'Send',
    modeAgent: 'Agent',
    modeBattle: 'Battle (Side-by-Side)',
    modeDirect: 'Direct Chat',
    workspaceToggle: 'Workspace Studio',
    tabPreview: 'Live Preview',
    tabCode: 'Code & Files',
    tabDiff: 'GitHub Sync',
    tabTerminal: 'Terminal',
    starterChips: [
      {
        label: 'Suggest improvements to my repo',
        prompt:
          'Inspect celiaelazamey-arch/celasay, suggest architectural improvements, and build an interactive Repo Health Dashboard in the live preview.',
      },
      {
        label: 'Build a live SaaS Analytics Dashboard',
        prompt:
          'Build a modern interactive SaaS Analytics Dashboard with KPI cards, interactive charts, search filter, and customer table.',
      },
      {
        label: 'Help me organize my Drive files',
        prompt:
          'Connect to Google Drive, scan unstructured files, organize them into clean project folders, and render a visual organizer preview.',
      },
      {
        label: "Find this week's important emails",
        prompt:
          'Check Gmail and Google Calendar for this week’s high-priority threads and upcoming meetings, and build an executive digest board.',
      },
      {
        label: 'Build an interactive Kanban board',
        prompt:
          'Create an interactive Linear-style Kanban task board with Backlog, In Progress, and Done columns, priority badges, and task creation.',
      },
      {
        label: 'Design a modern AI startup landing page',
        prompt:
          'Design a sleek product landing page with interactive monthly/annual pricing toggle, feature showcase, and waitlist modal.',
      },
    ],
  },
};
