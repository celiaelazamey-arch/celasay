export type Language = 'ar' | 'en';

export type AgentMode = 'agent' | 'battle' | 'direct';

export type NavSection = 'chat' | 'leaderboard' | 'history' | 'connectors';

export type WorkspaceTab = 'preview' | 'code' | 'diff' | 'terminal';

export interface WorkspaceFile {
  path: string;
  content: string;
  originalContent: string;
  language: 'html' | 'css' | 'javascript' | 'typescript' | 'json' | 'markdown' | 'sql';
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
  thinking: string;
  toolCalls: ToolCallStep[];
  content: string;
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
  suggestions?: string[];
  battleCandidates?: [BattleCandidate, BattleCandidate];
  battleVote?: 'A' | 'B' | 'tie' | null;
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

export interface LeaderboardEntry {
  rank: number;
  name: string;
  provider: string;
  elo: number;
  ci: string;
  votes: number;
  license: 'Proprietary' | 'MIT' | 'Apache 2.0';
  isOpenWeight: boolean;
  scores: {
    overall: number;
    agent: number;
    coding: number;
    vision: number;
    arabic: number;
  };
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
