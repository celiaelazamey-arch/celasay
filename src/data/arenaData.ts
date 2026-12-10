import { ConnectorApp, WorkspaceFile } from '@/types/arena';

export { SELECTABLE_MODELS } from '@/lib/models';

export const DEFAULT_REPO = 'celiaelazamey-arch/celasay';
// Default branch shown for new sessions. The real active branch lives on each session.
export const DEFAULT_BRANCH = 'main';


export const INITIAL_CONNECTORS: ConnectorApp[] = [
  {
    slug: 'github',
    name: 'GitHub',
    nameAr: 'جيت هب (GitHub)',
    category: 'dev',
    description: 'Live read-only GitHub REST API for public repository metadata and recent commits; this connector exposes no branch or pull-request writes.',
    descriptionAr: 'قراءة حية فقط من GitHub REST API العام لبيانات المستودع وآخر الالتزامات؛ لا يعرّض هذا الموصل كتابة فروع أو طلبات سحب.',
    enabled: true,
    connected: true,
    badgeColor: '#f4f4f5',
    shortCode: 'GH',
    liveResourceUrl: 'https://github.com/celiaelazamey-arch/celasay',
    liveResourceLabel: 'celiaelazamey-arch/celasay',
    tools: [
      { name: 'get_repository', description: 'Inspect repository metadata and default branch' },
      { name: 'list_commits', description: 'Fetch recent commit history from branch' },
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
      { name: 'get_deployment_status', description: 'Inspect the configured production deployment status' },
      { name: 'request_deploy_consent', description: 'Issue a short-lived, commit-bound approval for an authorized admin' },
      { name: 'deploy_approved_commit', description: 'Deploy only the approved commit after one-time consent validation' },
    ],
  },
  {
    slug: 'supabase',
    name: 'Supabase',
    nameAr: 'سوبابيس (Supabase)',
    category: 'dev',
    description: 'Supabase PostgreSQL database (yqzhgogmtscoqejuxplv) for agent_sessions, agent_messages & workspace_files.',
    descriptionAr: 'قاعدة بيانات Supabase PostgreSQL (yqzhgogmtscoqejuxplv) لجداول الجلسات والرسائل والملفات.',
    enabled: true,
    connected: false,
    badgeColor: '#3ecf8e',
    shortCode: 'SB',
    liveResourceUrl: 'https://supabase.com/dashboard/project/yqzhgogmtscoqejuxplv',
    liveResourceLabel: 'DB: yqzhgogmtscoqejuxplv',
    tools: [
      { name: 'list_sessions', description: 'Read only the signed-in user’s cloud sessions' },
      { name: 'sync_session', description: 'Atomically sync the signed-in user’s bounded session snapshot' },
    ],
  },
  {
    slug: 'linear',
    name: 'Linear',
    nameAr: 'لينير (Linear)',
    category: 'dev',
    description: 'Live Linear OAuth connector with PKCE, rotating tokens, and read-only assigned-issue access.',
    descriptionAr: 'موصّل Linear حي عبر OAuth وPKCE مع تدوير الرموز وقراءة المهام المسندة فقط.',
    enabled: true,
    connected: false,
    badgeColor: '#5e6ad2',
    shortCode: 'LN',
    liveResourceUrl: 'https://linear.app/celia-s/issue/CEL-12/launch-celasay-arena-agent-production-and-full-ecosystem-sync',
    liveResourceLabel: 'Linear · CEL-12',
    tools: [
      { name: 'list_assigned_issues', description: 'Read the connected user’s assigned Linear issues' },
    ],
  },
  {
    slug: 'google_drive',
    name: 'Google Drive',
    nameAr: 'جوجل درايف',
    category: 'cloud',
    description: 'Incremental-consent Google Drive integration (`drive.file` scope only) for workspace file sync.',
    descriptionAr: 'تكامل Google Drive بالموافقة التدريجية (صلاحية `drive.file` فقط) لمزامنة ملفات مساحة العمل.',
    enabled: true,
    connected: false,
    badgeColor: '#34a853',
    shortCode: 'GD',
    liveResourceUrl: 'https://drive.google.com/drive/my-drive',
    liveResourceLabel: 'Google Drive (drive.file)',
    tools: [
      { name: 'list_workspace_files', description: 'List files in the workspace folder' },
      { name: 'sync_workspace', description: 'Upload & update workspace files via drive.file scope' },
    ],
  },
  {
    slug: 'gmail',
    name: 'Gmail',
    nameAr: 'جيميل (Gmail)',
    category: 'productivity',
    description: 'Live Google OAuth connector: read mail and create drafts only; sending is not implemented.',
    descriptionAr: 'موصّل Google OAuth حي: قراءة البريد وإنشاء المسودات فقط؛ لا توجد عملية إرسال.',
    enabled: true,
    connected: false,
    badgeColor: '#ea4335',
    shortCode: 'GM',
    liveResourceUrl: 'https://mail.google.com/mail/u/0/#drafts',
    liveResourceLabel: 'Gmail Drafts',
    tools: [
      { name: 'list_messages', description: 'Read metadata for up to eight recent non-spam messages' },
      { name: 'create_draft', description: 'Prepare a reply draft without sending unexpectedly' },
    ],
  },
  {
    slug: 'google_calendar',
    name: 'Google Calendar',
    nameAr: 'تقويم جوجل',
    category: 'productivity',
    description: 'Live Google Calendar API connector for read-only upcoming-event access.',
    descriptionAr: 'موصّل حي لواجهة Google Calendar لقراءة الأحداث القادمة فقط.',
    enabled: true,
    connected: false,
    badgeColor: '#4285f4',
    shortCode: 'GC',
    liveResourceUrl: 'https://www.google.com/calendar/event?eid=NXJhNGV1dWVwYmp0ZWZuam4wN2dibzl2dWsgY2VsaWFlbGF6YW1leUBt',
    liveResourceLabel: 'Launch Event (Calendar)',
    tools: [
      { name: 'list_events', description: 'Read upcoming calendar events in a bounded window' },
    ],
  },
  {
    slug: 'notion',
    name: 'Notion',
    nameAr: 'نوشن (Notion)',
    category: 'productivity',
    description: 'Live Notion OAuth connector with encrypted per-user token storage and unified status/connect/disconnect routes.',
    descriptionAr: 'موصّل Notion OAuth حي بتخزين مشفّر لكل مستخدم ومسارات موحّدة للحالة والربط والفصل.',
    enabled: true,
    connected: false,
    badgeColor: '#e4e4e7',
    shortCode: 'NT',
    liveResourceUrl: 'https://app.notion.com/p/Celasay-Arena-Agent-Hub-42bf7e409712813b9ca8e09e2f16d25f',
    liveResourceLabel: 'Notion Hub Page',
    tools: [
      { name: 'get_connection_status', description: 'Read the connected Notion account status' },
    ],
  },
  {
    slug: 'dropbox',
    name: 'Dropbox',
    nameAr: 'دروب بوكس',
    category: 'cloud',
    description: 'Live Dropbox OAuth connector with PKCE, rotating offline tokens, and read-only account identity.',
    descriptionAr: 'موصّل Dropbox OAuth حي مع PKCE ورموز offline مدوّرة وقراءة هوية الحساب فقط.',
    enabled: true,
    connected: false,
    badgeColor: '#0061ff',
    shortCode: 'DB',
    liveResourceUrl: 'https://www.dropbox.com/home/Celasay-Workspace',
    liveResourceLabel: '/Celasay-Workspace',
    tools: [
      { name: 'get_account', description: 'Read the connected Dropbox account identity' },
    ],
  },
  {
    slug: 'google_docs',
    name: 'Google Docs',
    nameAr: 'مستندات جوجل',
    category: 'productivity',
    description: 'Live Google Docs API connector for reading a user-selected document by URL or ID.',
    descriptionAr: 'موصّل حي لواجهة Google Docs لقراءة مستند يختاره المستخدم عبر الرابط أو المعرّف.',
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
    description: 'Live Google Sheets API connector for reading a bounded user-selected cell range.',
    descriptionAr: 'موصّل حي لواجهة Google Sheets لقراءة نطاق خلايا محدود يختاره المستخدم.',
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
    description: 'Live Google Slides API connector for reading a user-selected presentation by URL or ID.',
    descriptionAr: 'موصّل حي لواجهة Google Slides لقراءة عرض يختاره المستخدم عبر الرابط أو المعرّف.',
    enabled: true,
    connected: false,
    badgeColor: '#f4b400',
    shortCode: 'SL',
    liveResourceUrl: 'https://docs.google.com/presentation/d/1tDKJL-j3JhBRRzfb7rE3WBBxR9orsVUQDbZplg9Ggk4/edit',
    liveResourceLabel: 'Platform Deck',
    tools: [{ name: 'get_presentation', description: 'Read presentation slides' }],
  },
];

export function createInitialWorkspaceFiles(): WorkspaceFile[] {
  const now = new Date().toISOString();
  const indexHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>celasay.pro Workspace · Live Preview</title>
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
      <div class="badge">celasay.pro Autonomous Workspace · مساحة العمل المستقلة</div>
      <h1>مرحباً بك في بيئة البناء الحية لمشروع <span>celasay.pro</span></h1>
      <p>
        اكتب أي طلب للوكيل الذكي في المحادثة (مثل بناء لوحة تحكم، متجر إلكتروني، صفحة هبوط، أو تنظيم ملفاتك) وسيقوم بكتابة الكود وتحديث هذه المعاينة فوراً.
      </p>

      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-label">التطبيقات</span>
          <strong class="stat-value" id="appsCount">12</strong>
          <span class="stat-sub">12 عقد اتصال فعلي · الحالة الحية بعد إعداد الخادم وموافقة الحساب</span>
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

  const readmeMd = `# celasay.pro · AI Workspace

مساحة عمل ذكاء اصطناعي متزامنة مع المستودع \`celiaelazamey-arch/celasay\`.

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
      'مساحة عمل Celasay متزامنة مع مستودع celiaelazamey-arch/celasay — خطط، اكتب الكود، اربط تطبيقاتك، وعاين النتائج مباشرة.',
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
      'Your Celasay AI workspace synced with celiaelazamey-arch/celasay — plan, code, connect your tools, and preview live.',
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
