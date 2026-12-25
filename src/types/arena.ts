import type { EvidenceDecisionReport } from '@/lib/evidenceDecision';
import type { IntentPlanAlignmentReport } from '@/lib/intentPlanAlignment';
import type { TaskLifecycleReport } from '@/lib/taskLifecycle';
import type { TaskStateRecord } from '@/lib/taskState';

export type Language = 'ar' | 'en';

export type AgentMode = 'agent' | 'battle' | 'direct' | 'council';

export type NavSection =
  | 'chat'
  | 'leaderboard'
  | 'history'
  | 'connectors'
  | 'plugins'
  | 'automations'
  | 'library'
  | 'sandboxes'
  | 'research';

export type WorkspaceTab = 'preview' | 'code' | 'diff' | 'terminal' | 'trace';

export interface WorkspaceFile {
  path: string;
  content: string;
  originalContent: string;
  language: 'html' | 'css' | 'javascript' | 'typescript' | 'python' | 'json' | 'markdown' | 'sql';
  updatedAt: string;
}

export interface ToolCallStep {
  id: string;
  tool:
    | 'read_file'
    | 'write_file'
    | 'edit_file'
    | 'bash'
    | 'web_search'
    | 'list_connector_tools'
    | 'call_connector_tool'
    | 'cell_tool'
    | 'inspect_tool'
    | 'start_process';
  title: string;
  status: 'running' | 'completed' | 'error';
  /**
   * نتيجة بوابة التحقق في الحلقة: نجحت من أول محاولة، أو بعد تصحيح ذاتي، أو
   * فشلت نهائياً بعد استنفاد محاولة التصحيح. اختيارية كي تبقى الخطوات القديمة
   * (الوضع المتسلسل) صالحة بلا هذا الحقل.
   */
  state?: 'ok' | 'repaired' | 'failed';
  /** عدد محاولات التنفيذ لهذه الخطوة (1 أو 2 فقط — سقف محاولة تصحيح واحدة). */
  attempts?: number;
  durationMs: number;
  input: string;
  output: string;
  fileTarget?: string;
  connectorSlug?: string;
}

export interface BattleCandidate {
  slot: 'A' | 'B';
  modelId: string;
  modelName: string;
  provider: string;
  /** Only true for a completed upstream-model call with a server-signed receipt. */
  live?: boolean;
  /** Repeated on A/B; HMAC receipt binds one unique live battle to the exact pair. */
  receipt?: string;
  thinking: string;
  toolCalls: ToolCallStep[];
  content: string;
}

/**
 * «المجلس الاستشاري» — ثلاثة مقاعد. الحقول هنا هي **عقد العرض**: ما تعرضه
 * الواجهة بالضبط، وما يمكن تخزينه في Supabase بلا حقل حرّ.
 */
export interface CouncilOpinion {
  seat: CouncilSeat;
  seatNameAr: string;
  seatNameEn: string;
  content: string;
  /** true = من قالب المحرك المدمج، لا من نموذج. */
  simulated: boolean;
  /** من أين جاء الرأي: نموذج حقيقي باسمه، أو قالب. */
  source: string;
  noteAr?: string;
  noteEn?: string;
}

export type CouncilSeat = 'architect' | 'auditor' | 'designer';

export type CouncilVerdict = 'proceed' | 'proceed-with-conditions' | 'blocked' | 'incomplete';

export interface CouncilRecord {
  prompt: string;
  opinions: CouncilOpinion[];
  decision: CouncilVerdict;
  rationale: string;
  liveSeats: number;
  simulatedSeats: number;
  /**
   * النموذج الذي كُلّف به كل مقعد. `routed: true` = نال نموذجه المفضَّل،
   * و`false` = ذهب إلى الموجّه العام. تُعرض كي يُرى التوزيع لا يُدّعى.
   */
  routing?: { seat: string; modelId: string; routed: boolean }[];
}

/**
 * نتيجة فحص مخرجات النموذج — كما تصل إلى الواجهة.
 *
 * لا تُنسخ الحقول بلا داعٍ: هذه هي البوابة التي تُثبت أن ملفات الرد صالحة
 * (JSON سليم، مسارات مقبولة، بلا أصول خارجية) بدل لافتة «نجح» بلا دليل.
 */
export interface OutputVerificationSummary {
  jsonValid: boolean;
  rejectedPaths: string[];
  duplicatePaths: string[];
  truncatedFileCount: number;
  totalBytesCapped: boolean;
  invalidJsonFiles: string[];
  externalAssetWarnings: { path: string; urls: string[] }[];
  passed: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: { name: string; size: number }[];
  thinking?: string;
  thinkingDurationMs?: number;
  toolCalls?: ToolCallStep[];
  modelLabel?: string;
  /** true = produced by the built-in demo engine (simulated tool calls). */
  simulated?: boolean;
  /** معرّف تتبّع الجولة القادم من /api/agent — يُعرض في تبويب الخط الزمني. */
  traceId?: string;
  /** A live provider failed before the built-in preview was used. Never stores raw error codes. */
  liveFallback?: boolean;
  suggestions?: string[];
  battleCandidates?: [BattleCandidate, BattleCandidate];
  battleVote?: 'A' | 'B' | 'tie' | null;
  /** نتيجة المجلس الاستشاري — تظهر فقط في وضع `council`. */
  council?: CouncilRecord;
  /** فحص مخرجات النموذج — حاضر فقط حين عاد الرد بملفات/غلاف JSON. */
  verification?: OutputVerificationSummary;
  /** ملاحظات فحص الخطة في وضع الظل: 0 = لا مشكلة رُصدت. */
  planShadowChecks?: number;
  /** تقرير ربط النية بالخطة — ظل استشاري لا يغيّر التنفيذ. */
  intentAlignment?: IntentPlanAlignmentReport;
  /** قرار الأدلة لكل شرط قبول — ظل استشاري لا يغيّر التنفيذ. */
  evidenceDecision?: EvidenceDecisionReport;
  /** سجل دورة المهمة — ظل تدقيقي غير منفّذ ولا يحتوي RUNNING. */
  taskLifecycle?: TaskLifecycleReport;
  /** المرحلة 3 (§10): حالة المهمة الموحدة لهذا الدور (running…done). */
  taskState?: TaskStateRecord;
  /**
   * أسطر الحراس الخاصة بهذه الرسالة (`⚠ …`) — لا السجل الكامل للجلسة.
   * تُخزَّن مع الرسالة كي تُعرض عندها بدل أن تُدفن في تبويب المحطة.
   */
  guardLines?: string[];
}

export interface ChatSession {
  id: string;
  title: string;
  mode: AgentMode;
  modelId: string;
  repo: string;
  branch: string;
  createdAt: string;
  updatedAt: string;
  pinned?: boolean;
  messages: ChatMessage[];
  files: WorkspaceFile[];
  terminalLogs: string[];
  /** المرحلة 3 (§10): حالة المهمة الموحدة الحالية القابلة للاستئناف. */
  taskState?: TaskStateRecord;
  /** سجلّ الرقع المطبَّقة — تُعلَّم applied-unverified: مُطبَّقة بلا تشغيل اختبارات. */
  appliedPatches?: { at: string; files: number }[];
}

export interface ConnectorToolDef {
  name: string;
  description: string;
}

export interface ConnectorApp {
  slug: string;
  name: string;
  nameAr: string;
  category: 'dev' | 'cloud' | 'productivity';
  description: string;
  descriptionAr: string;
  enabled: boolean;
  connected: boolean;
  badgeColor: string;
  shortCode: string;
  liveResourceUrl?: string;
  liveResourceLabel?: string;
  tools: ConnectorToolDef[];
}

export interface SelectableModel {
  id: string;
  name: string;
  provider: string;
  badge: string;
  elo: number;
  speed: 'Fast' | 'Balanced' | 'Deep';
}

export interface LiveLeaderboardEntry {
  rank: number;
  modelId: string;
  name: string;
  provider: string;
  elo: number;
  votes: number;
  wins: number;
  losses: number;
  ties: number;
  /** Human-readable approximate 95% Elo uncertainty band. */
  ci: string;
}

export interface ApiSettings {
  provider: 'auto' | 'builtin' | 'openrouter' | 'openai' | 'gemini';
  apiKey: string;
  baseUrl: string;
  customModel: string;
  /**
   * ضوابط توليد اختيارية لهذه الجولة. المحرك يعتمد قيمته الافتراضية عند الغياب
   * (0.4 لغير البث، 0.5 للبث)، و`seed` يجعل المخرجات قابلة لإعادة الإنتاج
   * عند المزوّدين الذين يدعمونها.
   */
  temperature?: number;
  topP?: number;
  seed?: number;
}
