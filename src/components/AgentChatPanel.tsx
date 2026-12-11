'use client';

import React, { useRef, useState, useEffect } from 'react';
import {
  Send,
  Plus,
  Bot,
  Sparkles,
  Globe2,
  SearchCheck,
  FolderKanban,
  Mic,
  MicOff,
  Command,
  ChevronDown,
  ChevronRight,
  Terminal,
  FileCode2,
  Blocks,
  CheckCircle2,
  Loader2,
  PanelRightOpen,
  PanelRightClose,
  GitBranch,
  Cpu,
  Square,
  Menu,
  ShieldCheck,
  Zap,
  Layers,
  Workflow,
} from 'lucide-react';
import {
  AgentMode,
  ChatMessage,
  ConnectorApp,
  Language,
  NavSection,
  ToolCallStep,
} from '@/types/arena';
import CouncilPanel from '@/components/CouncilPanel';
import VerificationBadge from '@/components/VerificationBadge';
import LoopGuardBadges from '@/components/LoopGuardBadges';
import { SELECTABLE_MODELS, UI_STRINGS } from '@/data/arenaData';
import { sanitizeWorkspacePath } from '@/lib/workspace';

interface AgentChatPanelProps {
  lang: Language;
  mode: AgentMode;
  onChangeMode: (mode: AgentMode) => void;
  selectedModelId: string;
  onChangeModel: (id: string) => void;
  messages: ChatMessage[];
  isRunning: boolean;
  onStop: () => void;
  onOpenMobileMenu?: () => void;
  onOpenCommandPalette?: () => void;
  onNewSession: () => void;
  connectors: ConnectorApp[];
  onOpenConnectors: () => void;
  onSendPrompt: (
    prompt: string,
    attachedFiles?: { name: string; content: string }[],
    preferAlternativeProvider?: boolean
  ) => void;
  onVoteBattle: (messageId: string, vote: 'A' | 'B' | 'tie') => void;
  workspaceOpen: boolean;
  onToggleWorkspace: () => void;
  onFocusFileInStudio: (filePath: string) => void;
  onSelectNav?: (nav: NavSection) => void;
  repoName: string;
  branchName: string;
}

function FormattedMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h3 key={i} className="text-base font-bold text-zinc-950 dark:text-white pt-1">
              {renderInline(trimmed.slice(4))}
            </h3>
          );
        }
        if (trimmed.startsWith('#### ')) {
          return (
            <h4 key={i} className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 pt-1">
              {renderInline(trimmed.slice(5))}
            </h4>
          );
        }
        if (trimmed.startsWith('- ') || /^\d+\.\s/.test(trimmed)) {
          const content = trimmed.replace(/^-\s|^\d+\.\s/, '');
          return (
            <div key={i} className="flex items-start gap-2 ps-1">
              <span className="text-indigo-500 mt-1.5 text-xs">●</span>
              <span>{renderInline(content)}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function renderInline(str: string): React.ReactNode {
  const parts = str.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-indigo-600 dark:text-indigo-300 font-mono text-xs"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-zinc-950 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function ToolCallItem({
  step,
  onFocusFile,
}: {
  step: ToolCallStep;
  onFocusFile: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isFileTool = step.tool === 'write_file' || step.tool === 'read_file' || step.tool === 'edit_file';
  const isConnector =
    step.tool === 'call_connector_tool' || step.tool === 'list_connector_tools';

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-[#141720] overflow-hidden text-xs">
      <div
        onClick={() => setExpanded(!expanded)}
        className="px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800/50 transition"
      >
        <div className="flex items-center gap-2 truncate">
          {isFileTool ? (
            <FileCode2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          ) : isConnector ? (
            <Blocks className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          ) : (
            <Terminal className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          )}
          <span className="font-mono text-zinc-700 dark:text-zinc-200 truncate">
            {step.title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {step.fileTarget && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusFile(step.fileTarget!);
              }}
              className="px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/25 font-medium"
            >
              Open
            </button>
          )}
          <span className="text-[11px] text-zinc-400">{step.durationMs}ms</span>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
          )}
        </div>
      </div>

      {expanded && (
        <div className="px-3 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-[#0d0f15] font-mono text-[11px] space-y-1.5" dir="ltr">
          <div className="text-zinc-400">Input: {step.input}</div>
          <div className="text-emerald-600 dark:text-emerald-400">Output: {step.output}</div>
        </div>
      )}
    </div>
  );
}

function ToolCallGroup({
  lang,
  steps,
  onFocusFile,
}: {
  lang: Language;
  steps: ToolCallStep[];
  onFocusFile: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const totalMs = steps.reduce((sum, s) => sum + s.durationMs, 0);

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/50 transition"
      >
        <span className="flex items-center gap-1.5">
          {open ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
          <span>
            {lang === 'ar'
              ? `${steps.length} خطوة أدوات · ${totalMs}ms`
              : `${steps.length} tool ${steps.length === 1 ? 'step' : 'steps'} · ${totalMs}ms`}
          </span>
        </span>
        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
      </button>
      {open && (
        <div className="p-1.5 space-y-1.5 bg-zinc-50/70 dark:bg-[#10131b]">
          {steps.map((step) => (
            <ToolCallItem key={step.id} step={step} onFocusFile={onFocusFile} />
          ))}
        </div>
      )}
    </div>
  );
}

function LiveExecutionStepper({
  lang,
  onStop,
}: {
  lang: Language;
  onStop: () => void;
}) {
  const [elapsed, setElapsed] = useState(0.8);
  const [activeStep, setActiveStep] = useState(1);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed((prev) => {
        const next = Number((prev + 0.3).toFixed(1));
        if (next >= 1.5 && next < 3.2) setActiveStep(2);
        else if (next >= 3.2 && next < 5.0) setActiveStep(3);
        else if (next >= 5.0) setActiveStep(4);
        return next;
      });
    }, 300);
    return () => clearInterval(timer);
  }, []);

  const steps = [
    {
      num: 1,
      title: lang === 'ar' ? 'فهم النوايا والحراس' : 'Intent Analysis',
      sub: lang === 'ar' ? 'فحص الطلب وحراس الأمان' : 'Guardrails check',
    },
    {
      num: 2,
      title: lang === 'ar' ? 'التوجيه التكيفي المقيس' : 'Verified Adaptive Routing',
      sub: lang === 'ar' ? 'مطابقة النموذج الفعلي المستدعى' : 'Matches actual invoked model',
    },
    {
      num: 3,
      title: lang === 'ar' ? 'التنفيذ المعزول' : 'Sandbox Execution',
      sub: lang === 'ar' ? 'تشغيل الأدوات في الحاوية' : 'Deterministic isolation',
    },
    {
      num: 4,
      title: lang === 'ar' ? 'المعاينة الحية' : 'Live Preview',
      sub: lang === 'ar' ? 'توليد المخرجات الآمنة' : 'Formatting responses',
    },
  ];

  return (
    <div
      data-testid="live-execution-stepper"
      className="rounded-2xl border border-indigo-500/25 bg-white/80 dark:bg-[#11131a]/90 backdrop-blur-md p-4 text-xs shadow-xl space-y-3.5 transition-all animate-in fade-in duration-300"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/60 dark:border-white/[.07] pb-2.5">
        <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
          <span className="live-pulse-dot shrink-0" />
          <span className="text-sm">
            {lang === 'ar'
              ? 'الوكيل ينفّذ المهمة بتوجيه تكيفي...'
              : 'Agent actively executing task...'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-500 dark:text-indigo-400 font-mono text-[11px] font-bold">
            {elapsed.toFixed(1)}s
          </span>
          <button
            type="button"
            onClick={onStop}
            aria-label={lang === 'ar' ? 'إيقاف التنفيذ' : 'Stop execution'}
            className="px-2 py-0.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[10px] hover:bg-rose-500/10 transition"
          >
            {lang === 'ar' ? 'إيقاف' : 'Stop'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {steps.map((st) => {
          const isDone = activeStep > st.num;
          const isCurrent = activeStep === st.num;
          return (
            <div
              key={st.num}
              className={`rounded-xl p-2.5 transition border ${
                isCurrent
                  ? 'bg-indigo-500/10 border-indigo-500/40 text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : isDone
                  ? 'bg-emerald-500/[.07] border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-zinc-50 dark:bg-white/[.02] border-zinc-200/50 dark:border-white/[.05] text-zinc-400 dark:text-zinc-500'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1 font-semibold text-[11px]">
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                ) : isCurrent ? (
                  <Loader2 className="w-3.5 h-3.5 text-indigo-500 animate-spin shrink-0" />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full border border-current grid place-items-center text-[9px] shrink-0">
                    {st.num}
                  </span>
                )}
                <span className="truncate">{st.title}</span>
              </div>
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{st.sub}</p>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2 pt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <Loader2 className="w-3 h-3 text-indigo-500 animate-spin shrink-0" />
        <span className="truncate">
          {lang === 'ar'
            ? 'جاري فحص السياق وتطبيق درع الأمان وتشغيل الأدوات المعزولة...'
            : 'Evaluating context, applying security shield, and streaming live preview...'}
        </span>
      </div>
    </div>
  );
}

export default function AgentChatPanel({
  lang,
  mode,
  onChangeMode,
  selectedModelId,
  onChangeModel,
  messages,
  isRunning,
  onStop,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onNewSession,
  connectors,
  onOpenConnectors,
  onSendPrompt,
  onVoteBattle,
  workspaceOpen,
  onToggleWorkspace,
  onFocusFileInStudio,
  onSelectNav,
  repoName,
  branchName,
}: AgentChatPanelProps) {
  const t = UI_STRINGS[lang];
  const [input, setInput] = useState('');
  const [pendingFiles, setPendingFiles] = useState<{ name: string; content: string }[]>([]);
  const [openThinkingIds, setOpenThinkingIds] = useState<Record<string, boolean>>({});
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [showRoutingModal, setShowRoutingModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // Only follow new output when the user is already near the bottom; reading
  // earlier messages must never be hijacked by streaming chunks.
  useEffect(() => {
    if (stickToBottomRef.current) {
      bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isRunning]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || isRunning) return;
    stickToBottomRef.current = true;
    onSendPrompt(input.trim(), pendingFiles.length > 0 ? pendingFiles : undefined);
    setInput('');
    setPendingFiles([]);
    setAttachError(null);
  };

  const MAX_ATTACH_BYTES = 100_000;
  const MAX_ATTACH_COUNT = 5;

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setAttachError(null);
    const loaded: { name: string; content: string }[] = [];
    let rejected = 0;
    const existingNames = new Set(pendingFiles.map((f) => f.name));
    for (const file of Array.from(files).slice(0, MAX_ATTACH_COUNT)) {
      const clean = sanitizeWorkspacePath(file.name);
      if (!clean || existingNames.has(clean) || file.size > MAX_ATTACH_BYTES) {
        rejected++;
        continue;
      }
      const content = await file.text().catch(() => '');
      loaded.push({ name: clean, content: content.slice(0, MAX_ATTACH_BYTES) });
      existingNames.add(clean);
    }
    if (rejected > 0) {
      setAttachError(
        lang === 'ar'
          ? `تم تجاهل ${rejected} ملف: الحد الأقصى 5 ملفات نصية، 100KB لكل ملف، وبدون مسارات / أو ..`
          : `Skipped ${rejected} file(s): max 5 text files, 100KB each, relative names only.`
      );
    }
    setPendingFiles((prev) => [...prev, ...loaded].slice(0, MAX_ATTACH_COUNT));
    e.target.value = '';
  };

  const startVoiceInput = () => {
    type SpeechResultEvent = { results: ArrayLike<{ 0: { transcript: string } }> };
    type SpeechRecognitionLike = {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      start: () => void;
      onresult: ((event: SpeechResultEvent) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
    };
    type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setAttachError(
        lang === 'ar'
          ? 'الإدخال الصوتي غير مدعوم في هذا المتصفح. يمكنك الكتابة أو استخدام متصفح حديث.'
          : 'Voice input is not supported by this browser. You can type or use a modern browser.'
      );
      return;
    }

    const recognition = new Recognition();
    recognition.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setInput((current) => `${current}${current ? ' ' : ''}${transcript}`);
    };
    recognition.onerror = () => {
      setAttachError(
        lang === 'ar'
          ? 'تعذّر التقاط الصوت. تحقق من إذن الميكروفون وحاول مرة أخرى.'
          : 'Could not capture voice input. Check microphone permission and try again.'
      );
    };
    recognition.onend = () => setIsListening(false);
    setAttachError(null);
    setIsListening(true);
    recognition.start();
  };

  const launcher = messages.length === 0;
  const quickActionIcons = [Layers, SearchCheck, Globe2, Workflow];
  const shortcutSlugs = ['google_drive', 'gmail', 'github', 'notion'];
  const connectorLabels: Record<string, string> = {
    google_drive: 'Drive',
    gmail: 'Gmail',
    github: 'GitHub',
    notion: 'Notion',
  };
  const shortcutConnectors = shortcutSlugs
    .map((slug) => connectors.find((connector) => connector.slug === slug))
    .filter((connector): connector is ConnectorApp => Boolean(connector));
  const modeHelp: Record<AgentMode, { ar: string; en: string }> = {
    agent: {
      ar: 'يخطط وينفّذ المهمة ويستخدم الأدوات عند الحاجة',
      en: 'Plans and executes the task, using tools when needed',
    },
    direct: {
      ar: 'إجابة سريعة بلا خطوات تنفيذ طويلة',
      en: 'A quick answer without a long execution workflow',
    },
    battle: {
      ar: 'يقارن إجابتين من نموذجين مختلفين',
      en: 'Compares answers from two different models',
    },
    council: {
      ar: 'ثلاثة أدوار متخصصة ثم قرار واحد واضح',
      en: 'Three specialist perspectives, then one clear decision',
    },
  };

  return (
    <section
      data-testid="agent-chat-panel"
      className={`relative flex-1 flex flex-col min-w-0 overflow-hidden text-zinc-900 dark:text-zinc-100 ${
        launcher ? 'launcher-surface' : 'bg-zinc-50 dark:bg-[#0c0e13]'
      }`}
    >
      {/* Calm global toolbar: task context stays available without dominating the launcher. */}
      <header className={`h-14 px-3 md:px-5 flex items-center justify-between gap-3 shrink-0 ${launcher ? 'border-b border-transparent' : 'border-b border-zinc-200 dark:border-zinc-800/80 bg-white/80 dark:bg-[#101217]/80 backdrop-blur'}`}>
        <div className="flex items-center gap-2 overflow-hidden min-w-0">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={lang === 'ar' ? 'فتح القائمة والجلسات' : 'Open sessions menu'}
              className="p-2 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[.06] lg:hidden shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          <span className="inline-flex min-w-0 items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 text-xs font-medium">
            <GitBranch className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
            <span className="truncate font-mono">{repoName}</span>
            {!launcher && (
              <>
                <span className="text-zinc-400">·</span>
                <span className="text-indigo-500 dark:text-indigo-400 font-mono truncate max-w-[140px]">
                  {branchName}
                </span>
              </>
            )}
          </span>
          <button
            type="button"
            data-testid="header-new-task"
            onClick={onNewSession}
            title={lang === 'ar' ? 'العودة إلى شاشة الترحيب وبدء مهمة جديدة' : 'Return home and start a new task'}
            className="shrink-0 rounded-xl border border-rose-500/20 bg-rose-500/[.07] px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-500/15 dark:text-rose-200"
          >
            {lang === 'ar' ? 'الرئيسية / مهمة جديدة' : 'Home / New task'}
          </button>

          {/* Smart Model Routing Badge (Clickable for technical details) */}
          <button
            type="button"
            data-testid="model-routing-badge"
            onClick={() => setShowRoutingModal((prev) => !prev)}
            title={lang === 'ar' ? 'انقر لعرض تفاصيل التوجيه الذكي ومقاييس الوفر' : 'Click to view model routing & token savings details'}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-500 dark:text-indigo-400 text-[11px] font-semibold transition shrink-0"
          >
            <Zap className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>
              {selectedModelId === 'claude-sonnet-5-5'
                ? lang === 'ar' ? 'استدلال فائق' : 'Frontier Reasoning'
                : selectedModelId === 'gpt-6-luna'
                ? lang === 'ar' ? 'متوازن · Luna' : 'Balanced · Luna'
                : selectedModelId === 'gemini-3.6-flash'
                ? lang === 'ar' ? 'سريع · Flash' : 'Fast · Flash'
                : lang === 'ar' ? 'التوجيه التكيفي · 3 طبقات' : 'Adaptive 3-Tier Router'}
            </span>
          </button>

          {/* Security Guard Badge */}
          <div
            title={lang === 'ar' ? 'بيئة تشغيل معزولة مع توثيق SHA-256' : 'Deterministic Isolated Sandbox'}
            className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{lang === 'ar' ? 'بيئة معزولة' : 'Isolated'}</span>
          </div>
        </div>

        {/* Technical Details Popover */}
        {showRoutingModal && (
          <div className="absolute top-16 start-4 sm:start-20 z-50 p-4 w-80 rounded-2xl bg-white dark:bg-[#12151C] border border-indigo-500/40 shadow-2xl text-zinc-900 dark:text-zinc-100 text-xs space-y-3 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-[#1E232F] pb-2">
              <span className="font-bold flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                <Zap className="w-4 h-4" />
                <span>{lang === 'ar' ? 'سياسة التوجيه والقياس الفعلي' : 'Model Routing & Telemetry'}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowRoutingModal(false)}
                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="space-y-2 text-[11px]">
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'الاختيار الحالي:' : 'Selected Mode:'}</span>
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-100">{selectedModelId || 'auto (3-tier router)'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'قاعدة التوجيه:' : 'Tier Policy:'}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {lang === 'ar' ? 'Flash / Luna / Sonnet 5.5' : 'Flash / Luna / Sonnet 5.5'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'قياس التكلفة والزمن:' : 'Cost & Latency:'}</span>
                <span className="text-zinc-700 dark:text-zinc-300 font-semibold">
                  {lang === 'ar' ? 'مقيس لكل دورة (بلا نسب ثابتة)' : 'Per-turn telemetry (no fixed claims)'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'صدق السجل:' : 'Invoked Model Match:'}</span>
                <span className="text-indigo-600 dark:text-indigo-300 font-semibold">
                  {lang === 'ar' ? 'يطابق النموذج المستدعى فعلاً' : 'Matches actual provider call'}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 dark:border-[#1E232F] pt-2">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'التوثيق المشفر:' : 'Cryptographic Proof:'}</span>
                <span className="text-cyan-600 dark:text-cyan-400 font-mono text-[10px]">ExecutionProof SHA-256</span>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label={lang === 'ar' ? 'فتح الأوامر السريعة' : 'Open quick commands'}
              className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white/70 px-3 py-1.5 text-[11px] text-zinc-500 shadow-sm hover:text-zinc-900 dark:border-white/10 dark:bg-white/[.035] dark:text-zinc-400 dark:hover:text-white"
            >
              <Command className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'أوامر سريعة' : 'Quick commands'}</span>
              <kbd className="text-[9px] opacity-60">⌘ K</kbd>
            </button>
          )}
          <button
            type="button"
            data-testid="workspace-toggle"
            onClick={onToggleWorkspace}
            aria-label={lang === 'ar' ? 'إظهار الملفات والمعاينة والأدوات المتقدمة' : 'Show files, preview, and advanced tools'}
            title={lang === 'ar' ? 'إظهار الملفات والمعاينة والأدوات المتقدمة' : 'Show files, preview, and advanced tools'}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
              workspaceOpen
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300'
                : 'border-zinc-200 bg-white/70 text-zinc-600 hover:text-zinc-950 dark:border-white/10 dark:bg-white/[.035] dark:text-zinc-300 dark:hover:text-white'
            }`}
          >
            {workspaceOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            <span className="hidden sm:inline">{launcher && lang === 'ar' ? 'المساحة المتقدمة' : launcher ? 'Advanced workspace' : t.workspaceToggle}</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Stream */}
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className={`flex-1 overflow-y-auto overscroll-contain ${launcher ? 'px-4 md:px-8' : 'px-4 md:px-8 py-6'}`}
      >
        {launcher ? (
          <div data-testid="launcher-home" className="relative z-10 mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center py-8 text-center md:py-10">
            <div className="launcher-mark mb-5 grid h-12 w-12 place-items-center rounded-2xl border border-rose-500/20 bg-rose-500/10 text-rose-500 shadow-[0_14px_45px_-18px_rgba(244,63,94,.7)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="celasay-heading max-w-3xl text-balance text-3xl font-semibold tracking-[-0.035em] text-zinc-950 dark:text-white md:text-5xl md:leading-[1.12]">
              {t.heroTitle}
            </h1>
            <p className="mt-4 max-w-2xl text-pretty text-sm leading-7 text-zinc-600 dark:text-zinc-400 md:text-[15px]">
              {t.heroSubtitle}
            </p>

            <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {t.starterChips.map((chip, idx) => {
                const Icon = quickActionIcons[idx] ?? Sparkles;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    data-testid="quick-action-card"
                    onClick={() => {
                      if (idx === 0 && onSelectNav) {
                        onSelectNav('research');
                      } else {
                        onSendPrompt(chip.prompt);
                      }
                    }}
                    className="launcher-action-card glass-card group min-h-32 rounded-2xl p-4 text-start shadow-[0_14px_40px_-30px_rgba(24,24,27,.45)] backdrop-blur transition hover:-translate-y-1 hover:border-indigo-400/40 hover:shadow-[0_18px_46px_-28px_rgba(99,102,241,.35)] dark:border-white/[.09] dark:bg-white/[.035]"
                  >
                    <span className="mb-4 grid h-9 w-9 place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-600 transition group-hover:border-indigo-400/25 group-hover:bg-indigo-500/10 group-hover:text-indigo-500 dark:border-white/10 dark:bg-white/[.04] dark:text-zinc-300">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {chip.label}
                    </span>
                    <span className="mt-1.5 block text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">
                      {idx === 0
                        ? (lang === 'ar' ? 'مقارنة وتحليل مصفوفة شاملة لـ 5 شركات بضغطة واحدة' : 'Compare 5 entities into a unified matrix with 1 click')
                        : idx === 1
                        ? (lang === 'ar' ? 'فحص جودة وأمان وهيكلية المشروع وتحديد الأولويات' : 'Inspect architecture, security, and next steps')
                        : idx === 2
                        ? (lang === 'ar' ? 'بناء واجهة تفاعلية كاملة مع تشغيل المعاينة الحية' : 'Build interactive UI and boot live preview')
                        : (lang === 'ar' ? 'جدولة مهام ذكية وتنسيق مهارات الموصلات' : 'Schedule tasks and connect skills')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg, messageIndex) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-indigo-600 text-white shadow-sm">
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.attachments.map((att, i) => (
                            <span
                              key={i}
                              className="text-[11px] px-2 py-0.5 rounded bg-white/15 font-mono"
                            >
                              📎 {att.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              const showThinking = !!openThinkingIds[msg.id];
              const retryPrompt = [...messages.slice(0, messageIndex)]
                .reverse()
                .find((candidate) => candidate.role === 'user')?.content;

              return (
                <div
                  key={msg.id}
                  className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#12151e] p-4 md:p-5 shadow-sm space-y-3.5"
                >
                  {/* Assistant Header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
                        <Bot className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {msg.modelLabel || 'Celasay Agent'}
                      </span>
                      {/* وسم صدق صريح: رد من المحرك التجريبي المدمج، بصياغة واجهة مختصرة أدناه. */}
                      {msg.simulated === true ? (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap"
                          title={
                            lang === 'ar'
                              ? 'معاينة آمنة من المحرك التجريبي'
                              : 'Safe preview from the demo engine'
                          }
                        >
                          {lang === 'ar' ? 'محاكاة' : 'Demo'}
                        </span>
                      ) : msg.simulated === false ? (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap"
                          title={
                            lang === 'ar'
                              ? 'تم تنفيذ هذا الرد باستدعاء فعلي لنموذج خارجي'
                              : 'This reply was produced by a real external LLM call'
                          }
                        >
                          {lang === 'ar' ? 'LLM خارجي' : 'External LLM'}
                        </span>
                      ) : null}
                      {msg.verification && (
                        <VerificationBadge
                          verification={msg.verification}
                          planShadowChecks={msg.planShadowChecks}
                          lang={lang}
                        />
                      )}
                      {msg.guardLines && msg.guardLines.length > 0 && (
                        <LoopGuardBadges lines={msg.guardLines} lang={lang} />
                      )}
                    </div>

                    {msg.thinking && (
                      <button
                        onClick={() =>
                          setOpenThinkingIds((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition"
                      >
                        <Cpu className="w-3 h-3" />
                        <span>
                          {lang === 'ar' ? 'خطوات التفكير' : 'Thought'} (
                          {((msg.thinkingDurationMs || 900) / 1000).toFixed(1)}s)
                        </span>
                        {showThinking ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Expandable Reasoning */}
                  {msg.thinking && showThinking && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-zinc-100/80 dark:bg-zinc-900/90 border-s-2 border-indigo-500 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {msg.thinking}
                    </div>
                  )}

                  {/* Tool Calls (collapsed summary — expands on demand) */}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <ToolCallGroup
                      lang={lang}
                      steps={msg.toolCalls}
                      onFocusFile={onFocusFileInStudio}
                    />
                  )}

                  {/* Main Markdown Answer */}
                  <FormattedMarkdown text={msg.content} />

                  {msg.liveFallback && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                      <span>
                        {lang === 'ar'
                          ? 'تعذّر الاتصال الآن، لذا نعرض معاينة آمنة.'
                          : 'Connection is unavailable right now, so this is a safe preview.'}
                      </span>
                      {retryPrompt && (
                        <button
                          type="button"
                          onClick={() => onSendPrompt(retryPrompt, undefined, true)}
                          disabled={isRunning}
                          className="rounded-lg border border-amber-500/30 bg-white/70 px-2.5 py-1 font-semibold text-amber-800 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-black/20 dark:text-amber-200"
                        >
                          {lang === 'ar'
                            ? 'إعادة المحاولة بمزوّد آخر'
                            : 'Retry with another provider'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Battle Side-by-Side Comparison */}
                  {msg.council && <CouncilPanel council={msg.council} lang={lang} />}

                  {msg.battleCandidates && (
                    <div className="space-y-3 pt-2">
                      {msg.simulated !== false && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                          {lang === 'ar'
                            ? 'معاينة تجريبية للمقارنة؛ لم تُنفَّذ اتصالات فعلية.'
                            : 'Comparison preview; no live model calls were made.'}
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {msg.battleCandidates.map((cand) => (
                          <div
                            key={cand.slot}
                            className={`rounded-xl border p-3.5 space-y-2 ${
                              msg.battleVote === cand.slot
                                ? 'border-emerald-500 bg-emerald-500/5'
                                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#0e1118]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-indigo-500">
                                {msg.battleVote
                                  ? `${cand.slot}: ${cand.modelName}`
                                  : `Anonymous Agent ${cand.slot}`}
                              </span>
                              {msg.battleVote && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800">
                                  {cand.provider}
                                </span>
                              )}
                            </div>
                            <FormattedMarkdown text={cand.content} />
                          </div>
                        ))}
                      </div>

                      {!msg.battleVote ? (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          <button
                            onClick={() => onVoteBattle(msg.id, 'A')}
                            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
                          >
                            {lang === 'ar' ? '👈 الوكيل A أفضل' : '👈 Agent A is better'}
                          </button>
                          <button
                            onClick={() => onVoteBattle(msg.id, 'tie')}
                            className="px-3.5 py-1.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-xs font-semibold transition"
                          >
                            {lang === 'ar' ? '🤝 تعادل' : '🤝 Tie'}
                          </button>
                          <button
                            onClick={() => onVoteBattle(msg.id, 'B')}
                            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
                          >
                            {lang === 'ar' ? 'الوكيل B أفضل 👉' : 'Agent B is better 👉'}
                          </button>
                        </div>
                      ) : (
                        <div className="text-center text-xs text-emerald-500 font-semibold">
                          {lang === 'ar'
                            ? '✓ تم تسجيل تصويتك وكشف هوية النموذجين!'
                            : '✓ Vote recorded & model identities revealed!'}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Follow-up Suggestions */}
                  {msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/70">
                      {msg.suggestions.map((sug, idx) => (
                        <button
                          key={idx}
                          disabled={isRunning}
                          onClick={() => onSendPrompt(sug)}
                          className="text-xs px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800/80 hover:bg-indigo-500/15 hover:text-indigo-500 dark:hover:text-indigo-300 transition"
                        >
                          + {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {isRunning && (
              <LiveExecutionStepper lang={lang} onStop={onStop} />
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Unified prompt dock: one calm entry point for files, apps, voice, mode, and send. */}
      <div className={`relative z-20 shrink-0 px-3 md:px-6 ${launcher ? 'pb-4 md:pb-7' : 'border-t border-zinc-200 bg-white/90 py-3 backdrop-blur dark:border-zinc-800/80 dark:bg-[#101217]/90'}`}>
        <form
          data-testid="prompt-dock"
          onSubmit={handleSubmit}
          className={`prompt-dock mx-auto w-full max-w-4xl overflow-hidden border bg-white/90 shadow-[0_24px_80px_-36px_rgba(24,24,27,.55)] backdrop-blur-xl transition focus-within:border-rose-400/50 dark:bg-[#111318]/92 ${launcher ? 'rounded-[26px] border-zinc-200/90 dark:border-white/[.12]' : 'rounded-2xl border-zinc-300 dark:border-zinc-700/90'}`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200/70 px-3 py-2 dark:border-white/[.07]">
            <div className="flex min-w-0 items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
              <FolderKanban className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'المشروع' : 'Project'}</span>
              <span className="max-w-[12rem] truncate font-medium text-zinc-700 dark:text-zinc-200">{repoName}</span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {lang === 'ar' ? 'سحابة خاصة' : 'Private cloud'}
            </span>
          </div>

          {attachError && (
            <p role="alert" className="px-4 pt-2.5 text-[11px] text-amber-600 dark:text-amber-400">
              {attachError}
            </p>
          )}
          {pendingFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-4 pt-2.5">
              {pendingFiles.map((file, idx) => (
                <span key={file.name} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1 font-mono text-xs text-rose-700 dark:text-rose-300">
                  {file.name}
                  <button
                    type="button"
                    onClick={() => setPendingFiles((current) => current.filter((_, index) => index !== idx))}
                    className="rounded px-0.5 hover:text-red-500"
                    aria-label={lang === 'ar' ? `إزالة ${file.name}` : `Remove ${file.name}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            rows={launcher ? 2 : 2}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            aria-label={lang === 'ar' ? 'صف المهمة التي تريد إنجازها' : 'Describe the task you want completed'}
            placeholder={t.composerPlaceholder}
            className={`w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-600 ${launcher ? 'text-[15px] leading-7 md:px-5 md:pt-4' : 'text-sm'}`}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileAttach}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={lang === 'ar' ? 'إرفاق ملفات' : 'Attach files'}
                title={lang === 'ar' ? 'إرفاق ملفات نصية للمهمة' : 'Attach text files to this task'}
                className="grid h-8 w-8 place-items-center rounded-xl border border-zinc-200 text-zinc-500 hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-500 dark:border-white/10 dark:text-zinc-400"
              >
                <Plus className="h-4 w-4" />
              </button>

              <div data-testid="connector-shortcuts" className="flex items-center gap-1" aria-label={lang === 'ar' ? 'اختصارات التطبيقات المتصلة' : 'Connected app shortcuts'}>
                {shortcutConnectors.map((connector) => (
                  <button
                    key={connector.slug}
                    type="button"
                    onClick={onOpenConnectors}
                    aria-label={`${connector.name} — ${lang === 'ar' ? 'فتح مركز الربط' : 'open connection center'}`}
                    title={`${connector.name} · ${connector.connected ? (lang === 'ar' ? 'متصل' : 'connected') : (lang === 'ar' ? 'إعداد الربط' : 'set up connection')}`}
                    className="relative inline-flex h-8 items-center gap-1 rounded-xl border border-zinc-200 px-2 text-[10px] font-semibold text-zinc-600 hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-600 dark:border-white/10 dark:text-zinc-300"
                  >
                    {connectorLabels[connector.slug] || connector.name}
                    {connector.connected && (
                      <span
                        aria-label={lang === 'ar' ? 'متصل' : 'connected'}
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                      />
                    )}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={startVoiceInput}
                aria-pressed={isListening}
                aria-label={lang === 'ar' ? 'إدخال صوتي' : 'Voice input'}
                title={lang === 'ar' ? 'تحدث لكتابة طلبك' : 'Speak to write your request'}
                className={`grid h-8 w-8 place-items-center rounded-xl border transition ${isListening ? 'border-rose-400/50 bg-rose-500/15 text-rose-500' : 'border-zinc-200 text-zinc-500 hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-500 dark:border-white/10 dark:text-zinc-400'}`}
              >
                {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="flex min-w-0 items-center gap-1.5">
              <select
                data-testid="mode-select"
                value={mode}
                onChange={(event) => onChangeMode(event.target.value as AgentMode)}
                aria-label={lang === 'ar' ? 'اختيار أسلوب العمل' : 'Choose working mode'}
                title={modeHelp[mode][lang]}
                className="max-w-[9.5rem] rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 outline-none hover:border-rose-400/30 dark:border-white/10 dark:bg-white/[.045] dark:text-zinc-200 sm:max-w-none"
              >
                <option value="agent">{lang === 'ar' ? 'وكيل منفّذ' : 'Executing agent'}</option>
                <option value="direct">{lang === 'ar' ? 'إجابة سريعة' : 'Quick answer'}</option>
                <option value="battle">{lang === 'ar' ? 'مقارنة نموذجين' : 'Compare two models'}</option>
                <option value="council">{lang === 'ar' ? 'مجلس الخبراء' : 'Expert council'}</option>
              </select>

              {mode === 'agent' || mode === 'direct' ? (
                <select
                  value={selectedModelId}
                  onChange={(event) => onChangeModel(event.target.value)}
                  aria-label={lang === 'ar' ? 'اختيار المحرك' : 'Choose model'}
                  title={lang === 'ar' ? 'اتركه على تلقائي لتختار Celasay المحرك الأنسب' : 'Leave on Auto so Celasay can choose the best engine'}
                  className="hidden max-w-[9rem] rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 outline-none dark:border-white/10 dark:bg-white/[.045] dark:text-zinc-300 md:block"
                >
                  {SELECTABLE_MODELS.map((model) => (
                    <option key={model.id} value={model.id}>{model.name}</option>
                  ))}
                </select>
              ) : (
                <span className="hidden rounded-xl bg-zinc-100 px-2.5 py-1.5 text-[10px] text-zinc-500 dark:bg-white/[.05] sm:inline">
                  {mode === 'battle'
                    ? lang === 'ar' ? 'نموذجان مستقلان' : 'Two independent models'
                    : lang === 'ar' ? '٣ آراء · قرار واحد' : '3 views · 1 decision'}
                </span>
              )}

              {isRunning ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label={lang === 'ar' ? 'إيقاف التوليد' : 'Stop generation'}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-red-500"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="hidden sm:inline">{lang === 'ar' ? 'إيقاف' : 'Stop'}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label={lang === 'ar' ? 'إرسال المهمة' : 'Send task'}
                  className="celasay-send-button grid h-9 w-9 place-items-center rounded-xl bg-rose-600 text-white shadow-[0_8px_22px_-8px_rgba(225,29,72,.8)] transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Send className="h-4 w-4 rtl:-scale-x-100" />
                </button>
              )}
            </div>
          </div>
        </form>
        {launcher && (
          <p className="mt-2.5 text-center text-[10px] text-zinc-400 dark:text-zinc-600">
            {lang === 'ar' ? 'لن تنفّذ Celasay إجراءً خارجياً حساساً دون موافقتك.' : 'Celasay will not perform a sensitive external action without your approval.'}
          </p>
        )}
      </div>
    </section>
  );
}
