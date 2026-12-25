'use client';

import React, { useRef, useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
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
import PlanApprovalCard, { type PlanApprovalCardProps } from '@/components/PlanApprovalCard';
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
  /**
   * المرحلة 2 (§10): بطاقة الخطة قبل التنفيذ — اختيارية؛ غيابها (الافتراضي
   * اليوم) لا يغيّر أي شيء في المسار الحالي، ولا يرسم البطاقة إطلاقًا.
   */
  planCard?: PlanApprovalCardProps | null;
  /**
   * D3 — شريط عدّادات حقيقي فوق الشات: زمن آخر دورة (قياس جداري فعلي من
   * العميل) وأسماء المزوّدين ومصدر المقاييس — من /api/health فقط، بلا أسرار
   * وبلا أرقام مُختلقة. الغياب = لا شريط.
   */
  telemetry?: {
    lastTurnMs?: number | null;
    providers: string[];
    metricsSource: 'redis' | 'memory' | null;
  } | null;
}


type SpeechResultEvent = { results: ArrayLike<{ 0: { transcript: string } }> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop?: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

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
            <h4 key={i} className="text-sm font-semibold text-brand-red-600 dark:text-brand-red-400 pt-1">
              {renderInline(trimmed.slice(5))}
            </h4>
          );
        }
        if (trimmed.startsWith('- ') || /^\d+\.\s/.test(trimmed)) {
          const content = trimmed.replace(/^-\s|^\d+\.\s/, '');
          return (
            <div key={i} className="flex items-start gap-2 ps-1">
              <span className="text-brand-red-500 mt-1.5 text-xs">●</span>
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
          className="px-1.5 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-brand-red-600 dark:text-brand-red-300 font-mono text-xs"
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
  lang,
}: {
  step: ToolCallStep;
  onFocusFile: (path: string) => void;
  lang: Language;
}) {
  const [expanded, setExpanded] = useState(false);
  const isFileTool = step.tool === 'write_file' || step.tool === 'read_file' || step.tool === 'edit_file';
  const isConnector =
    step.tool === 'call_connector_tool' || step.tool === 'list_connector_tools';

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-[#141720] overflow-hidden text-xs">
      <div className="px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800/50 transition">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-start"
        >
          {isFileTool ? (
            <FileCode2 className="w-3.5 h-3.5 text-brand-red-500 shrink-0" />
          ) : isConnector ? (
            <Blocks className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          ) : (
            <Terminal className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          )}
          <span className="font-mono text-zinc-700 dark:text-zinc-200 truncate">
            {step.title}
          </span>
          <span className="text-[11px] text-zinc-400 shrink-0">{step.durationMs}ms</span>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          )}
        </button>
        {step.fileTarget && (
          <button
            type="button"
            onClick={() => onFocusFile(step.fileTarget!)}
            aria-label={lang === 'ar' ? `فتح ${step.fileTarget} في الاستوديو` : `Open ${step.fileTarget} in Workspace Studio`}
            className="px-2 py-0.5 rounded-md bg-brand-red-500/12 text-brand-red-600 dark:text-brand-red-300 hover:bg-brand-red-500/25 font-medium shrink-0"
          >
            {lang === 'ar' ? 'فتح' : 'Open'}
          </button>
        )}
      </div>

      {expanded && (
        <div className="px-3 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-[#0d0f15] font-mono text-[11px] space-y-1.5 overflow-x-auto" dir="ltr">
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
            <ToolCallItem key={step.id} step={step} onFocusFile={onFocusFile} lang={lang} />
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
      aria-busy="true"
      className="rounded-2xl border border-brand-red-500/25 bg-white/80 dark:bg-[#11131a]/90 backdrop-blur-md p-4 text-xs shadow-xl space-y-3.5 transition-all animate-in fade-in duration-300"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/60 dark:border-white/[.07] pb-2.5">
        <div className="flex min-w-0 items-center gap-2 font-semibold text-zinc-900 dark:text-zinc-100">
          <span className="live-pulse-dot shrink-0" aria-hidden="true" />
          <span className="text-sm">
            {lang === 'ar'
              ? 'الوكيل ينفّذ المهمة...'
              : 'Agent is executing task...'}
          </span>
        </div>
        <button
          type="button"
          onClick={onStop}
          aria-label={lang === 'ar' ? 'إيقاف التنفيذ' : 'Stop execution'}
          className="px-2 py-0.5 rounded-lg border border-brand-red-500/30 text-brand-red-600 dark:text-brand-red-400 text-[10px] hover:bg-brand-red-500/10 transition"
        >
          {lang === 'ar' ? 'إيقاف' : 'Stop'}
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {steps.map((st) => (
          <div
            key={st.num}
            className="rounded-xl p-2.5 border bg-zinc-50 dark:bg-white/[.02] border-zinc-200/50 dark:border-white/[.05] text-zinc-500 dark:text-zinc-400"
          >
            <div className="flex items-center gap-1.5 mb-1 font-semibold text-[11px]">
              <span className="w-3.5 h-3.5 rounded-full border border-current grid place-items-center text-[9px] shrink-0">
                {st.num}
              </span>
              <span className="truncate">{st.title}</span>
            </div>
            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{st.sub}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 pt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
        <Loader2 className="w-3 h-3 text-brand-red-500 animate-spin shrink-0" aria-hidden="true" />
        <span>
          {lang === 'ar'
            ? 'جارٍ فحص السياق وتشغيل الأدوات؛ تظهر النتائج عند وصولها.'
            : 'Checking context and running tools; results will appear when received.'}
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
  planCard,
  telemetry = null,
}: AgentChatPanelProps) {
  const t = UI_STRINGS[lang];
  const [input, setInput] = useState('');
  const [pendingFiles, setPendingFiles] = useState<{ name: string; content: string }[]>([]);
  const [openThinkingIds, setOpenThinkingIds] = useState<Record<string, boolean>>({});
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [showRoutingModal, setShowRoutingModal] = useState(false);
  const [showOpsMenu, setShowOpsMenu] = useState(false);
  const [opsAnchor, setOpsAnchor] = useState<{ top: number; left: number } | null>(null);
  const opsButtonRef = useRef<HTMLButtonElement>(null);
  const [showConnectorsMenu, setShowConnectorsMenu] = useState(false);
  const [connectorsAnchor, setConnectorsAnchor] = useState<{ bottom: number; left: number } | null>(null);
  const connectorsButtonRef = useRef<HTMLButtonElement>(null);

  // The connector shortcuts live behind one compact «الموصلات» button.
  // The menu opens upward in a portal (the composer clips overflow), so it
  // is anchored by distance from the viewport bottom, above its own button.
  function toggleConnectorsMenu() {
    if (showConnectorsMenu) {
      setShowConnectorsMenu(false);
      return;
    }
    const rect = connectorsButtonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 208; // w-52
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      setConnectorsAnchor({ bottom: window.innerHeight - rect.top + 6, left });
    }
    setShowConnectorsMenu(true);
  }

  useEffect(() => {
    if (!showConnectorsMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowConnectorsMenu(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showConnectorsMenu]);

  // Open the runtime menu beneath its own button. Measured once per open:
  // the popover lives in a portal, outside the clipped header row.
  function toggleOpsMenu() {
    if (showOpsMenu) {
      setShowOpsMenu(false);
      return;
    }
    const rect = opsButtonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 256; // w-64
      // RTL: anchor the menu's right edge to the button's right edge.
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      setOpsAnchor({ top: rect.bottom + 6, left });
    }
    setShowOpsMenu(true);
  }
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const launcherFocusedRef = useRef(false);

  // On the launcher the composer is the primary action, so it starts focused:
  // desktop pointers only (never open a mobile keyboard unasked) and only once,
  // so the page never steals focus back from the user.
  useEffect(() => {
    if (launcherFocusedRef.current || messages.length > 0) return;
    launcherFocusedRef.current = true;
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(pointer: fine)').matches && window.innerWidth >= 1024) {
      composerRef.current?.focus({ preventScroll: true });
    }
  }, [messages.length]);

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

  const voiceStatusId = useId();
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const stopVoiceInput = () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop?.();
      } catch {
        // The browser may already have ended recognition.
      }
    }
    setIsListening(false);
  };

  const startVoiceInput = () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }
    if (recognitionRef.current) return;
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
    recognitionRef.current = recognition;
    recognition.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setInput((current) => `${current}${current ? ' ' : ''}${transcript}`);
    };
    recognition.onerror = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setIsListening(false);
      setAttachError(
        lang === 'ar'
          ? 'تعذّر التقاط الصوت. تحقق من إذن الميكروفون وحاول مرة أخرى.'
          : 'Could not capture voice input. Check microphone permission and try again.'
      );
    };
    recognition.onend = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setIsListening(false);
    };
    setAttachError(null);
    setIsListening(true);
    try {
      recognition.start();
    } catch {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setIsListening(false);
      setAttachError(
        lang === 'ar'
          ? 'تعذّر بدء الإدخال الصوتي. حاول مرة أخرى.'
          : 'Could not start voice input. Please try again.'
      );
    }
  };

  useEffect(() => {
    return () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          recognition.stop?.();
        } catch {
          // Recognition is already stopping or unavailable.
        }
      }
    };
  }, []);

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

  // UI-2 — Manus order in the empty state: hero title, then the task editor,
  // then the starter chips directly beneath it. The same dock renders back at
  // the bottom of the section the moment messages exist. One definition in
  // two homes: test ids, labels, RTL/LTR behaviour, and focus handling are
  // shared, so nothing can drift between the empty and conversation states.
  const promptDock = (
    <div className={`relative px-3 md:px-6 ${launcher ? 'brand-rise brand-rise-4 mt-6 w-full pb-3 md:pb-5' : 'z-20 shrink-0 border-t border-zinc-200 bg-white py-3 dark:border-brand-silver-800 dark:bg-[#0f0f12]'}`}>
      {planCard && (
        <div className="mx-auto mb-3 w-full max-w-4xl">
          <PlanApprovalCard {...planCard} />
        </div>
      )}
      <form
        data-testid="prompt-dock"
        onSubmit={handleSubmit}
        className="prompt-dock mx-auto w-full max-w-4xl overflow-hidden"
      >
        {launcher && (
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-3.5 py-2 dark:border-brand-silver-800">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-medium text-brand-silver-500">
              <span className="brand-spark text-[6px] text-brand-red-500" aria-hidden="true" />
              <span className={lang === 'ar' ? '' : 'font-mono uppercase tracking-[0.14em]'}>
                {lang === 'ar' ? 'مهمتك' : 'Your task'}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-medium text-zinc-500 dark:text-brand-silver-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-500" />
              {lang === 'ar' ? 'خاصة بحسابك' : 'Private to your account'}
            </span>
          </div>
        )}
        {!launcher && (
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-3.5 py-2 dark:border-brand-silver-800">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              <FolderKanban className="h-3.5 w-3.5 shrink-0 text-brand-red-500" aria-hidden="true" />
              <span className="max-w-[12rem] truncate font-medium text-zinc-700 dark:text-zinc-200">{repoName}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-500" />
              {lang === 'ar' ? 'سحابة خاصة' : 'Private cloud'}
            </span>
          </div>
        )}

        {attachError && (
          <p role="alert" className="px-4 pt-2.5 text-[11px] text-amber-600 dark:text-amber-400">
            {attachError}
          </p>
        )}
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-4 pt-2.5">
            {pendingFiles.map((file, idx) => (
              <span key={file.name} className="inline-flex items-center gap-1.5 rounded bg-brand-red-500/10 px-2.5 py-1 font-mono text-xs text-brand-red-700 dark:text-brand-red-300">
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
          ref={composerRef}
          rows={launcher ? 1 : 2}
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
          className={`w-full resize-none bg-transparent px-4 pb-1.5 pt-2.5 text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-600 ${launcher ? 'text-[15px] leading-6 md:px-4 md:pt-3' : 'text-sm'}`}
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
              className="grid h-8 w-8 place-items-center rounded-md border border-zinc-200 text-zinc-500 transition hover:border-zinc-300 hover:text-brand-red-500 dark:border-brand-silver-800 dark:text-zinc-400 dark:hover:border-brand-silver-700"
            >
              <Plus className="h-4 w-4" />
            </button>

            {shortcutConnectors.length > 0 && (
              <div data-testid="connector-shortcuts" className="flex items-center gap-1">
                <button
                  ref={connectorsButtonRef}
                  type="button"
                  data-testid="connectors-menu-button"
                  aria-haspopup="menu"
                  aria-expanded={showConnectorsMenu}
                  onClick={toggleConnectorsMenu}
                  title={lang === 'ar' ? 'اختصارات التطبيقات المتصلة' : 'Connected app shortcuts'}
                  className="relative inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:border-brand-silver-700 dark:hover:text-white"
                >
                  <Blocks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{lang === 'ar' ? 'الموصلات' : 'Connectors'}</span>
                  {shortcutConnectors.some((connector) => connector.connected) && (
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                  )}
                  <ChevronDown className={`h-3 w-3 shrink-0 opacity-70 transition-transform ${showConnectorsMenu ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {showConnectorsMenu && connectorsAnchor && createPortal(
                  <div
                    data-testid="connectors-menu"
                    role="menu"
                    style={{ bottom: connectorsAnchor.bottom, left: connectorsAnchor.left, width: 208 }}
                    className="fixed z-50 w-52 rounded-lg border border-zinc-200 bg-white p-1.5 shadow-2xl dark:border-brand-silver-800 dark:bg-[#12151c]"
                  >
                    {shortcutConnectors.map((connector) => (
                      <button
                        key={connector.slug}
                        type="button"
                        onClick={() => {
                          setShowConnectorsMenu(false);
                          onOpenConnectors();
                        }}
                        aria-label={`${connector.name} — ${lang === 'ar' ? 'فتح مركز الربط' : 'open connection center'}`}
                        title={`${connector.name} · ${connector.connected ? (lang === 'ar' ? 'متصل' : 'connected') : (lang === 'ar' ? 'إعداد الربط' : 'set up connection')}`}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-start text-[11px] font-medium text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/[.06]"
                      >
                        <span>{connectorLabels[connector.slug] || connector.name}</span>
                        {connector.connected && (
                          <span
                            aria-label={lang === 'ar' ? 'متصل' : 'connected'}
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                          />
                        )}
                      </button>
                    ))}
                  </div>,
                  document.body
                )}
              </div>
            )}

            <button
              type="button"
              onClick={startVoiceInput}
              aria-pressed={isListening}
              aria-describedby={voiceStatusId}
              aria-label={isListening
                ? lang === 'ar' ? 'إيقاف الإدخال الصوتي' : 'Stop voice input'
                : lang === 'ar' ? 'إدخال صوتي' : 'Voice input'}
              title={isListening
                ? lang === 'ar' ? 'إيقاف الاستماع' : 'Stop listening'
                : lang === 'ar' ? 'تحدث لكتابة طلبك' : 'Speak to write your request'}
              className={`grid h-8 w-8 place-items-center rounded-md border transition ${isListening ? 'border-brand-red-500/60 text-brand-red-500' : 'border-zinc-200 text-zinc-500 hover:border-zinc-300 hover:text-brand-red-500 dark:border-brand-silver-800 dark:text-zinc-400 dark:hover:border-brand-silver-700'}`}
            >
              {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <span id={voiceStatusId} role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {isListening
                ? lang === 'ar' ? 'جارٍ الاستماع لإدائك الصوتي' : 'Listening to your voice input'
                : ''}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            <select
              data-testid="mode-select"
              value={mode}
              onChange={(event) => onChangeMode(event.target.value as AgentMode)}
              aria-label={lang === 'ar' ? 'اختيار أسلوب العمل' : 'Choose working mode'}
              title={modeHelp[mode][lang]}
              className="max-w-[9.5rem] rounded-md border border-zinc-200 bg-transparent px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 outline-none transition hover:border-zinc-300 focus:border-brand-red-500/60 dark:border-brand-silver-800 dark:bg-white/[.03] dark:text-zinc-200 dark:hover:border-brand-silver-700 sm:max-w-none"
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
                className="hidden max-w-[9rem] rounded-md border border-zinc-200 bg-transparent px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 outline-none dark:border-brand-silver-800 dark:bg-white/[.03] dark:text-zinc-300 md:block"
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
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-zinc-800 px-3 text-xs font-medium text-white hover:bg-zinc-700 dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-white"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'إيقاف' : 'Stop'}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label={lang === 'ar' ? 'إرسال المهمة' : 'Send task'}
                className={`celasay-send-button inline-flex items-center justify-center gap-1.5 text-white disabled:cursor-not-allowed ${
                  launcher
                    ? 'h-9 rounded-md px-3.5 text-xs font-semibold'
                    : 'h-9 w-9'
                }`}
              >
                <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
                {launcher && (
                  <span className="hidden sm:inline">{lang === 'ar' ? 'إرسال' : 'Send'}</span>
                )}
              </button>
            )}
          </div>
        </div>
      </form>
      {launcher && (
        <div
          data-testid="starter-suggestions"
          role="group"
          aria-label={lang === 'ar' ? 'اقتراحات لبدء مهمة' : 'Suggestions to start a task'}
          className="mx-auto mt-3 flex w-full max-w-4xl flex-wrap items-center justify-center gap-1.5"
        >
          {t.starterChips.map((chip, idx) => {
            const Icon = quickActionIcons[idx] ?? Sparkles;
            // The first pill opens the Research workspace instead of
            // sending a prompt when navigation is available (production
            // always passes onSelectNav). Its visible text and title must
            // say so; otherwise the label reads like the other pills,
            // which do send their prompt. All starter chips keep their
            // prompts — only the heavy card chrome is gone.
            const opensResearchWorkspace = idx === 0 && Boolean(onSelectNav);
            const researchWorkspaceHint =
              lang === 'ar'
                ? 'يفتح مساحة البحث الواسع المتوازي'
                : 'Opens the Wide Research workspace';
            return (
              <button
                key={chip.label}
                type="button"
                data-testid="quick-action-card"
                onClick={() => {
                  if (opensResearchWorkspace) {
                    onSelectNav?.('research');
                  } else {
                    onSendPrompt(chip.prompt);
                  }
                }}
                className="group inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white/70 px-3 py-1.5 text-[11.5px] font-medium text-zinc-700 transition hover:border-brand-red-500/50 hover:text-brand-red-600 dark:border-brand-silver-800 dark:bg-white/[.03] dark:text-zinc-200 dark:hover:border-brand-red-500/60 dark:hover:text-brand-red-300"
                title={
                  opensResearchWorkspace
                    ? lang === 'ar'
                      ? 'يفتح مساحة البحث الواسع المتوازي — لا يرسل رسالة'
                      : 'Opens the Wide Research workspace — does not send a prompt'
                    : chip.prompt
                }
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition group-hover:text-brand-red-500" strokeWidth={1.75} aria-hidden="true" />
                <span>{chip.label}</span>
                {opensResearchWorkspace && (
                  <span className="text-[10px] font-normal text-zinc-500 dark:text-zinc-400">
                    · {researchWorkspaceHint}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <section
      data-testid="agent-chat-panel"
      className={`relative flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden text-zinc-900 dark:text-zinc-100 ${
        launcher ? 'launcher-surface launcher-hero-field' : 'bg-zinc-50 dark:bg-[#0c0e13]'
      }`}
    >
      {/* Calm global toolbar: task context stays available without dominating the launcher. */}
      <header className={`h-14 px-3 md:px-5 flex items-center justify-between gap-3 shrink-0 ${launcher ? 'border-b border-transparent' : 'border-b border-zinc-200 dark:border-brand-silver-800 bg-white dark:bg-[#0f0f12]'}`}>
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
          {!launcher && (
            <span className="inline-flex min-w-0 max-w-full shrink items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 text-xs font-medium">
              <GitBranch className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              <span className="min-w-0 truncate font-mono">{repoName}</span>
              <span className="text-zinc-400">·</span>
              <span className="text-brand-red-600 dark:text-brand-red-400 font-mono truncate max-w-[140px]">
                {branchName}
              </span>
            </span>
          )}
          <button
            type="button"
            data-testid="header-new-task"
            onClick={onNewSession}
            title={lang === 'ar' ? 'العودة إلى شاشة الترحيب وبدء مهمة جديدة' : 'Return home and start a new task'}
            className="shrink-0 rounded-md border border-zinc-200 px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-brand-red-500/50 hover:text-zinc-950 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:border-brand-red-500/60 dark:hover:text-white"
          >
            {lang === 'ar' ? 'الرئيسية / مهمة جديدة' : 'Home / New task'}
          </button>

          {/* Operational status: one small button, the same facts one click away.
              The header keeps task controls; telemetry lives here. */}
          <div className="relative hidden shrink-0 items-stretch sm:inline-flex">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={showRoutingModal}
              data-testid="model-routing-badge"
              onClick={() => setShowRoutingModal((prev) => !prev)}
              title={lang === 'ar' ? 'حالة التشغيل والتوجيه' : 'Runtime status'}
              className="inline-flex items-center gap-1.5 rounded-s-md border border-zinc-200 px-2 py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-brand-red-500/50 hover:text-zinc-950 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:border-brand-red-500/60 dark:hover:text-white"
            >
              <Zap className="h-3.5 w-3.5 text-brand-red-500" />
              <span className="hidden sm:inline">
                {selectedModelId === 'claude-sonnet-5-5'
                  ? lang === 'ar' ? 'استدلال فائق' : 'Frontier'
                  : selectedModelId === 'gpt-6-luna'
                  ? lang === 'ar' ? 'متوازن · Luna' : 'Balanced · Luna'
                  : selectedModelId === 'gemini-3.6-flash'
                  ? lang === 'ar' ? 'سريع · Flash' : 'Fast · Flash'
                  : lang === 'ar' ? 'التوجيه التكيفي · 3 طبقات' : 'Adaptive 3-Tier Router'}
              </span>
            </button>
            <button
              ref={opsButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={showOpsMenu}
              aria-label={lang === 'ar' ? 'حالة التشغيل والبيئة' : 'Runtime and sandbox status'}
              onClick={toggleOpsMenu}
              className="-ms-px inline-flex items-center rounded-md border border-zinc-200 px-1.5 py-1.5 text-zinc-500 transition hover:border-brand-red-500/50 hover:text-zinc-950 dark:border-brand-silver-800 dark:text-zinc-400 dark:hover:border-brand-red-500/60 dark:hover:text-white"
            >
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
            {showOpsMenu && opsAnchor && createPortal(
              <div
                role="menu"
                style={{ top: opsAnchor.top, left: opsAnchor.left, width: 256 }}
                className="fixed z-50 w-64 rounded-lg border border-zinc-200 bg-white p-1.5 shadow-2xl dark:border-brand-silver-800 dark:bg-[#12151c]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => { setShowOpsMenu(false); setShowRoutingModal(true); }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-start transition hover:bg-zinc-100 dark:hover:bg-white/[.06]"
                >
                  <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-red-500" />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-medium text-zinc-800 dark:text-zinc-100">
                      {lang === 'ar' ? 'سياسة التوجيه' : 'Routing policy'}
                    </span>
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      {lang === 'ar' ? 'المقاييس والوفر لكل دورة' : 'Per-turn telemetry'}
                    </span>
                  </span>
                </button>
                <div className="flex items-start gap-2.5 px-2.5 py-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-medium text-zinc-800 dark:text-zinc-100">
                      {lang === 'ar' ? 'بيئة معزولة' : 'Isolated sandbox'}
                    </span>
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      {lang === 'ar' ? 'تشغيل حتمي مع توثيق SHA-256' : 'Deterministic, SHA-256 attested'}
                    </span>
                  </span>
                </div>
              </div>,
              document.body
            )}
          </div>
        </div>

        {/* Technical Details Popover */}
        {showRoutingModal && createPortal(
          <div
            className="fixed top-16 start-4 z-50 max-h-[70vh] w-80 overflow-y-auto rounded-lg border border-brand-red-500/40 bg-white p-4 text-xs text-zinc-900 shadow-2xl dark:bg-[#12151C] dark:text-zinc-100 sm:start-20"
            role="dialog"
            aria-label={lang === 'ar' ? 'سياسة التوجيه والقياس الفعلي' : 'Model routing and telemetry'}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-[#1E232F] pb-2">
              <span className="font-bold flex items-center gap-1.5 text-brand-red-600 dark:text-brand-red-400">
                <Zap className="w-4 h-4" />
                <span>{lang === 'ar' ? 'سياسة التوجيه والقياس الفعلي' : 'Model Routing & Telemetry'}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowRoutingModal(false)}
                aria-label={lang === 'ar' ? 'إغلاق تفاصيل التوجيه' : 'Close routing details'}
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
                <span className="text-brand-red-600 dark:text-brand-red-300 font-semibold">
                  {lang === 'ar' ? 'يطابق النموذج المستدعى فعلاً' : 'Matches actual provider call'}
                </span>
              </div>
              <div className="flex justify-between border-t border-zinc-200 dark:border-[#1E232F] pt-2">
                <span className="text-zinc-500 dark:text-zinc-400">{lang === 'ar' ? 'التوثيق المشفر:' : 'Cryptographic Proof:'}</span>
                <span className="text-cyan-600 dark:text-cyan-400 font-mono text-[10px]">ExecutionProof SHA-256</span>
              </div>
            </div>
          </div>,
          document.body
        )}

        <div className="flex items-center gap-2">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label={lang === 'ar' ? 'فتح الأوامر السريعة' : 'Open quick commands'}
              className="inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-transparent px-2 py-1.5 text-[11px] text-zinc-500 transition hover:border-zinc-300 hover:text-zinc-900 dark:border-brand-silver-800 dark:text-zinc-400 dark:hover:border-brand-silver-700 sm:px-3"
            >
              <Command className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'أوامر سريعة' : 'Quick commands'}</span>
              <kbd className="hidden text-[9px] opacity-60 sm:inline">⌘ K</kbd>
            </button>
          )}
          <button
            type="button"
            data-testid="workspace-toggle"
            onClick={onToggleWorkspace}
            aria-expanded={workspaceOpen}
            aria-controls={workspaceOpen ? 'workspace-studio' : undefined}
            aria-pressed={workspaceOpen}
            aria-label={workspaceOpen
              ? lang === 'ar' ? 'إخفاء الملفات والمعاينة والأدوات المتقدمة' : 'Hide files, preview, and advanced tools'
              : lang === 'ar' ? 'إظهار الملفات والمعاينة والأدوات المتقدمة' : 'Show files, preview, and advanced tools'}
            title={workspaceOpen
              ? lang === 'ar' ? 'إخفاء الاستوديو' : 'Hide workspace'
              : lang === 'ar' ? 'إظهار الملفات والمعاينة والأدوات المتقدمة' : 'Show files, preview, and advanced tools'}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border transition ${
              workspaceOpen
                ? 'border-brand-red-500/50 text-brand-red-600 dark:text-brand-red-400'
                : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:text-zinc-950 dark:border-brand-silver-800 dark:text-zinc-300 dark:hover:border-brand-silver-700 dark:hover:text-white'
            }`}
          >
            {workspaceOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            <span className="hidden sm:inline">{launcher && lang === 'ar' ? 'المساحة المتقدمة' : launcher ? 'Advanced workspace' : t.workspaceToggle}</span>
          </button>
        </div>
      </header>

      {isRunning && (
        <span
          data-testid="execution-status"
          role="status"
          aria-live="polite"
          className="sr-only"
        >
          {lang === 'ar'
            ? 'الوكيل يعمل الآن؛ لا يوجد تقدم مؤكد بعد.'
            : 'The agent is running; no confirmed progress yet.'}
        </span>
      )}

      {telemetry && (
        <div
          data-testid="turn-telemetry-strip"
          aria-label={lang === 'ar' ? 'قياسات الدورة الأخيرة' : 'Latest turn telemetry'}
          aria-live="polite"
          className="shrink-0 border-b border-zinc-200 dark:border-brand-silver-800 bg-zinc-50 dark:bg-[#0f0f12] px-4 md:px-5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-400 overflow-x-auto"
        >
          <span data-testid="telemetry-latency" className="font-mono whitespace-nowrap" dir="ltr">
            {telemetry.lastTurnMs != null && Number.isFinite(telemetry.lastTurnMs)
              ? `⏱ ${Math.round(telemetry.lastTurnMs)}ms`
              : '⏱ —'}
          </span>
          <span data-testid="telemetry-providers" className="whitespace-nowrap">
            {lang === 'ar' ? 'المزوّدون: ' : 'Providers: '}
            <span dir="ltr">
              {telemetry.providers.length > 0 ? telemetry.providers.join(' · ') : '—'}
            </span>
          </span>
          <span data-testid="telemetry-cache" className="whitespace-nowrap" dir="ltr">
            {lang === 'ar' ? 'المقاييس: ' : 'Metrics: '}
            {telemetry.metricsSource ?? '—'}
          </span>
        </div>
      )}

      {/* Main Scrollable Stream */}
      <div
        ref={scrollRef}
        aria-busy={isRunning}
        role={launcher ? undefined : 'log'}
        aria-label={lang === 'ar' ? 'رسائل المحادثة' : 'Conversation messages'}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${launcher ? 'px-4 md:px-8' : 'px-4 md:px-8 py-6'}`}
      >
        {launcher ? (
          <div
            data-testid="launcher-home"
            className="launcher-home relative z-10 mx-auto flex min-h-full w-full max-w-[88rem] flex-col items-center justify-center pb-10"
          >
            {/* Hero lockup. The mark is the anchor; the rule below it is the
                orbit fragment taken from the mark itself, not a divider. */}
            <div className="brand-rise brand-rise-1 flex w-full justify-center">
              {/*
                Full-bleed mark. The artwork has no alpha channel, so instead of
                cutting it or faking transparency with an edited file, the black
                in the artwork is dissolved into the surface with screen blending:
                black contributes nothing, the silver and red stay exact. The
                file itself is untouched.
              */}
              <div className="brand-bleed-mark relative w-[8.5rem] sm:w-[10rem] md:w-[11rem]">
                <span className="brand-bleed-halo" aria-hidden="true" />
                <Image
                  src="/celasay-logo.webp"
                  alt="Celasay — شعار العلامة"
                  width={600}
                  height={400}
                  priority
                  sizes="(max-width: 640px) 240px, (max-width: 768px) 304px, 400px"
                  className="brand-bleed-image relative aspect-[3/2] h-auto w-full object-contain"
                />
              </div>
            </div>

            <div className="brand-rise brand-rise-3 mt-4 w-full text-center">
              <h1 className="mx-auto max-w-3xl text-balance font-display text-[1.35rem] font-semibold leading-[1.35] tracking-[-0.015em] text-zinc-950 dark:text-white sm:text-[1.6rem] md:text-[1.85rem] md:leading-[1.25]">
                {t.heroTitle}
              </h1>
              <p className="mx-auto mt-2.5 max-w-xl text-pretty text-[13px] leading-6 text-zinc-500 dark:text-zinc-400">
                {t.heroSubtitle}
              </p>
            </div>
            {/* UI-2: the task editor sits directly beneath the hero title —
                Manus order: title, composer, quick suggestions. The dock is
                shared with the bottom of the section, so the moment messages
                exist it returns to its natural place with no layout drift. */}
            {promptDock}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg, messageIndex) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-brand-red-500 text-white shadow-sm">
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
                      <div className="w-6 h-6 rounded-lg bg-brand-red-500/12 text-brand-red-500 flex items-center justify-center">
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
                        type="button"
                        aria-expanded={showThinking}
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
                    <div className="px-3.5 py-2.5 rounded-xl bg-zinc-100/80 dark:bg-zinc-900/90 border-s-2 border-brand-red-500 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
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
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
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
                              <span className="text-xs font-bold text-brand-red-500">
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
                            className="px-3.5 py-1.5 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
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
                            className="px-3.5 py-1.5 rounded-xl bg-brand-red-500 hover:bg-brand-red-400 text-white text-xs font-semibold transition"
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
                          className="text-xs px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800/80 hover:bg-brand-red-500/15 hover:text-brand-red-500 dark:hover:text-brand-red-300 transition"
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

      {/* The unified prompt dock (shared `promptDock`): inside the empty
          state it renders beneath the hero title; here it is the fixed
          bottom dock of the conversation view. */}
      {!launcher && promptDock}
    </section>
  );
}
