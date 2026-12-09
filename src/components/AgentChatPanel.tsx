'use client';

import React, { useRef, useState, useEffect } from 'react';
import {
  Send,
  Paperclip,
  Bot,
  Users,
  Swords,
  MessageCircle,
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
} from 'lucide-react';
import {
  AgentMode,
  ChatMessage,
  Language,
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
  onSendPrompt: (prompt: string, attachedFiles?: { name: string; content: string }[]) => void;
  onVoteBattle: (messageId: string, vote: 'A' | 'B' | 'tie') => void;
  workspaceOpen: boolean;
  onToggleWorkspace: () => void;
  onFocusFileInStudio: (filePath: string) => void;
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
  onSendPrompt,
  onVoteBattle,
  workspaceOpen,
  onToggleWorkspace,
  onFocusFileInStudio,
  repoName,
  branchName,
}: AgentChatPanelProps) {
  const t = UI_STRINGS[lang];
  const [input, setInput] = useState('');
  const [pendingFiles, setPendingFiles] = useState<{ name: string; content: string }[]>([]);
  const [openThinkingIds, setOpenThinkingIds] = useState<Record<string, boolean>>({});
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // Only follow new output when the user is already near the bottom; reading
  // earlier messages must never be hijacked by streaming chunks.
  useEffect(() => {
    if (stickToBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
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

  return (
    <section className="flex-1 flex flex-col min-w-0 bg-zinc-50 dark:bg-[#0c0e13] text-zinc-900 dark:text-zinc-100">
      {/* Top Toolbar */}
      <header className="h-14 px-4 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-3 bg-white/80 dark:bg-[#101217]/80 backdrop-blur shrink-0">
        <div className="flex items-center gap-2 overflow-hidden min-w-0">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={lang === 'ar' ? 'فتح القائمة والجلسات' : 'Open sessions menu'}
              className="p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:hidden shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 text-xs font-medium">
            <GitBranch className="w-3.5 h-3.5 text-emerald-500" />
            <span className="truncate font-mono">{repoName}</span>
            <span className="text-zinc-400">·</span>
            <span className="text-indigo-500 dark:text-indigo-400 font-mono truncate max-w-[140px]">
              {branchName}
            </span>
          </span>
        </div>

        <button
          onClick={onToggleWorkspace}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
            workspaceOpen
              ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300'
              : 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
          }`}
        >
          {workspaceOpen ? (
            <PanelRightClose className="w-4 h-4" />
          ) : (
            <PanelRightOpen className="w-4 h-4" />
          )}
          <span>{t.workspaceToggle}</span>
        </button>
      </header>

      {/* Main Scrollable Stream */}
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="flex-1 overflow-y-auto px-4 md:px-8 py-6 overscroll-contain"
      >
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto min-h-[68vh] flex flex-col items-center justify-center text-center">
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-zinc-950 dark:text-white mb-3">
              {t.heroTitle}
            </h1>
            <p className="text-sm md:text-base text-zinc-500 dark:text-zinc-400 max-w-xl leading-relaxed mb-8">
              {t.heroSubtitle}
            </p>

            {/* Quick Starter Chips */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              {t.starterChips.map((chip, idx) => (
                <button
                  key={idx}
                  onClick={() => onSendPrompt(chip.prompt)}
                  className="text-start px-4 py-3 rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#13161f] hover:border-indigo-500/60 dark:hover:border-indigo-500/60 hover:shadow-md transition group"
                >
                  <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-100 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition">
                    {chip.label}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {chip.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg) => {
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
                      {msg.simulated === true ? (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap"
                          title={
                            lang === 'ar'
                              ? 'رد من المحرك التجريبي المدمج — استدعاءات الأدوات محاكاة ولم تُنفَّذ اتصالات فعلية'
                              : 'Reply from the built-in demo engine — tool calls are simulated, no real calls were made'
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

                  {/* Battle Side-by-Side Comparison */}
                  {msg.council && <CouncilPanel council={msg.council} lang={lang} />}

                  {msg.battleCandidates && (
                    <div className="space-y-3 pt-2">
                      {msg.simulated !== false && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                          {lang === 'ar'
                            ? 'وضع تجريبي: المرشحان مولّدان من قوالب المحرك المدمج — ليسا استدعاءات فعلية لنماذج، والأسماء التي تظهر بعد التصويت رمزية.'
                            : 'Demo mode: both candidates are generated from built-in templates — not live model calls, and revealed names are illustrative.'}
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
              <div className="rounded-2xl border border-indigo-500/30 bg-white dark:bg-[#12151e] p-4 flex items-center gap-3 text-sm">
                <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" />
                <span className="text-zinc-600 dark:text-zinc-300">
                  {lang === 'ar'
                    ? 'الوكيل يفكر وينفذ الأدوات ويحدّث المعاينة الحية...'
                    : 'Agent is reasoning, running tools, and updating Live Preview...'}
                </span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Composer Box */}
      <div className="p-3 md:p-4 border-t border-zinc-200 dark:border-zinc-800/80 bg-white/90 dark:bg-[#101217]/90 backdrop-blur">
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl mx-auto rounded-2xl border border-zinc-300 dark:border-zinc-700/90 bg-zinc-50 dark:bg-[#161922] focus-within:border-indigo-500 transition shadow-sm"
        >
          {attachError && (
            <p role="alert" className="px-3 pt-2 text-[11px] text-amber-600 dark:text-amber-400">
              {attachError}
            </p>
          )}
          {pendingFiles.length > 0 && (
            <div className="px-3 pt-2.5 flex flex-wrap gap-1.5">
              {pendingFiles.map((f, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-mono"
                >
                  {f.name}
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="hover:text-red-400"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={t.composerPlaceholder}
            className="w-full px-4 pt-3 pb-2 bg-transparent resize-none focus:outline-none text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400"
          />

          {/* Bottom Composer Controls */}
          <div className="px-3 pb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Attach File */}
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
                className="p-2 rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition"
                title="Attach files into workspace"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              {/* Mode Switcher */}
              <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800/90 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => onChangeMode('agent')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
                    mode === 'agent'
                      ? 'bg-white dark:bg-zinc-950 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>Agent</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('battle')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
                    mode === 'battle'
                      ? 'bg-white dark:bg-zinc-950 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>Battle</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('council')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
                    mode === 'council'
                      ? 'bg-white dark:bg-zinc-950 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                  title={lang === 'ar' ? 'ثلاثة آراء ثم قرار واحد' : 'Three opinions, one decision'}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'مجلس' : 'Council'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('direct')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition ${
                    mode === 'direct'
                      ? 'bg-white dark:bg-zinc-950 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Direct</span>
                </button>
              </div>

              {/* Model Selector (in Battle mode, two distinct configured models compete) */}
              {mode === 'council' ? (
                <span className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium bg-zinc-200/70 dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300">
                  {lang === 'ar' ? '٣ مقاعد · قرار واحد' : '3 seats · 1 decision'}
                </span>
              ) : mode === 'battle' ? (
                <span className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium bg-zinc-200/70 dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300">
                  {lang === 'ar' ? 'نموذجان مختلفان (A vs B)' : '2 distinct models (A vs B)'}
                </span>
              ) : (
                <select
                  value={selectedModelId}
                  onChange={(e) => onChangeModel(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-zinc-200/70 dark:bg-zinc-800/90 text-zinc-800 dark:text-zinc-200 border-0 focus:outline-none cursor-pointer"
                >
                  {SELECTABLE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}

            </div>

            {isRunning ? (
              <button
                type="button"
                onClick={onStop}
                aria-label={lang === 'ar' ? 'إيقاف التوليد' : 'Stop generation'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition shadow-sm"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{lang === 'ar' ? 'إيقاف' : 'Stop'}</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold transition shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t.send}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
