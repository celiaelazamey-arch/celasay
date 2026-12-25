// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import Sidebar from '@/components/Sidebar';
import { INITIAL_CONNECTORS } from '@/data/arenaData';
import type { AgentMode, ChatSession, Language } from '@/types/arena';
import type { PlanApprovalCardProps } from '@/components/PlanApprovalCard';

afterEach(() => cleanup());

function renderLauncher(
  lang: Language = 'en',
  overrides: Partial<React.ComponentProps<typeof AgentChatPanel>> = {}
) {
  const onSendPrompt = vi.fn().mockResolvedValue(undefined);
  const onOpenConnectors = vi.fn();
  const onChangeMode = vi.fn<(mode: AgentMode) => void>();
  const view = render(
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <AgentChatPanel
        lang={lang}
        mode="agent"
        onChangeMode={onChangeMode}
        selectedModelId="auto"
        onChangeModel={vi.fn()}
        messages={[]}
        isRunning={false}
        onStop={vi.fn()}
        onNewSession={vi.fn()}
        onSendPrompt={onSendPrompt}
        onVoteBattle={vi.fn()}
        connectors={INITIAL_CONNECTORS}
        onOpenConnectors={onOpenConnectors}
        workspaceOpen={false}
        onToggleWorkspace={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        {...overrides}
        onFocusFileInStudio={overrides.onFocusFileInStudio ?? vi.fn()}
      />
    </div>
  );
  return { ...view, onSendPrompt, onOpenConnectors, onChangeMode };
}

const session: ChatSession = {
  id: 'session-1',
  title: 'Launch plan',
  mode: 'agent',
  modelId: 'auto',
  repo: 'celasay',
  branch: 'main',
  createdAt: '2026-12-09T00:00:00.000Z',
  updatedAt: '2026-12-09T00:00:00.000Z',
  messages: [],
  files: [],
  terminalLogs: [],
};

function renderSidebar(
  lang: Language = 'en',
  overrides: Partial<React.ComponentProps<typeof Sidebar>> = {}
) {
  const onNewSession = vi.fn();
  const onOpenConnectors = vi.fn();
  const onOpenWorkspace = vi.fn();
  const onStartTemplate = vi.fn();
  const onCloseMobile = vi.fn();
  const view = render(
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <Sidebar
        lang={lang}
        onToggleLang={vi.fn()}
        darkMode
        onToggleDarkMode={vi.fn()}
        collapsed={false}
        onToggleCollapse={vi.fn()}
        activeNav="chat"
        onSelectNav={vi.fn()}
        sessions={[session]}
        activeSessionId={session.id}
        onSelectSession={vi.fn()}
        onNewSession={onNewSession}
        onDeleteSession={vi.fn()}
        enabledConnectorsCount={3}
        onOpenConnectors={onOpenConnectors}
        onOpenWorkspace={onOpenWorkspace}
        onStartTemplate={onStartTemplate}
        onOpenSettings={vi.fn()}
        accountLabel="user@example.com"
        onOpenAuth={vi.fn()}
        onCloseMobile={onCloseMobile}
        {...overrides}
      />
    </div>
  );
  return {
    ...view,
    onNewSession,
    onOpenConnectors,
    onOpenWorkspace,
    onStartTemplate,
    onCloseMobile,
  };
}

describe('beginner launcher', () => {
  it('shows four outcome-first starts and submits the selected task', () => {
    const { onSendPrompt } = renderLauncher();

    expect(screen.getByTestId('launcher-home')).toBeTruthy();
    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions).toHaveLength(4);
    fireEvent.click(actions[1]);
    expect(onSendPrompt).toHaveBeenCalledOnce();
    expect(onSendPrompt.mock.calls[0][0]).toContain('research');
  });

  it('opens the Research workspace from the first card when navigation is available, without sending its prompt', () => {
    const onSelectNav = vi.fn();
    const { onSendPrompt } = renderLauncher('en', { onSelectNav });

    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions).toHaveLength(4);
    // The card and its title say it opens the workspace — they must not
    // present the (unsent) prompt as the action, unlike the other cards.
    expect(actions[0].textContent).toContain('Opens the Wide Research workspace');
    expect(actions[0].getAttribute('title')).toContain('Opens the Wide Research workspace');
    expect(actions[0].getAttribute('title')).not.toContain('Run wide parallel research');

    fireEvent.click(actions[0]);
    expect(onSelectNav).toHaveBeenCalledOnce();
    expect(onSelectNav).toHaveBeenCalledWith('research');
    expect(onSendPrompt).not.toHaveBeenCalled();

    // The remaining cards keep sending their prompts as tasks.
    fireEvent.click(actions[1]);
    expect(onSendPrompt).toHaveBeenCalledOnce();
    expect(onSendPrompt.mock.calls[0][0]).toContain('research');
  });

  it('clarifies in Arabic that the first card opens the Research workspace instead of sending a prompt', () => {
    const onSelectNav = vi.fn();
    const { onSendPrompt } = renderLauncher('ar', { onSelectNav });

    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions[0].textContent).toContain('يفتح مساحة البحث الواسع المتوازي');
    expect(actions[0].getAttribute('title')).toContain('يفتح مساحة البحث الواسع المتوازي');

    fireEvent.click(actions[0]);
    expect(onSelectNav).toHaveBeenCalledWith('research');
    expect(onSendPrompt).not.toHaveBeenCalled();
  });

  it('sends the first card prompt when no navigation handler is provided', () => {
    const { onSendPrompt } = renderLauncher();

    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions[0].textContent).not.toContain('Opens the Wide Research workspace');
    expect(actions[0].getAttribute('title')).toContain('Run wide parallel research');

    fireEvent.click(actions[0]);
    expect(onSendPrompt).toHaveBeenCalledOnce();
    expect(onSendPrompt.mock.calls[0][0]).toContain('wide parallel research');
  });

  it('opens the real connection center from every app shortcut without implying all apps are connected', () => {
    const { onOpenConnectors } = renderLauncher();
    // Shortcuts now live behind one compact «Connectors» menu button.
    fireEvent.click(screen.getByTestId('connectors-menu-button'));
    const github = screen.getByRole('button', { name: /GitHub.*connection center/i });
    const drive = screen.getByRole('button', { name: /Google Drive.*connection center/i });

    expect(github.getAttribute('title')).toContain('connected');
    expect(drive.getAttribute('title')).toContain('set up connection');
    fireEvent.click(drive);
    expect(onOpenConnectors).toHaveBeenCalledOnce();
  });

  it('shows clear connector names and a green connected indicator only when connected', () => {
    renderLauncher();

    fireEvent.click(screen.getByTestId('connectors-menu-button'));
    for (const label of ['Drive', 'Gmail', 'GitHub', 'Notion']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getAllByLabelText('connected')).toHaveLength(1);
  });

  it('keeps connector shortcuts collapsed behind the single connectors button until opened', () => {
    const { onOpenConnectors } = renderLauncher('ar');

    const menuButton = screen.getByTestId('connectors-menu-button');
    expect(menuButton.textContent).toContain('الموصلات');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('connectors-menu')).toBeNull();
    expect(screen.queryByRole('button', { name: /GitHub.*فتح مركز الربط/ })).toBeNull();

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('connectors-menu')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /GitHub.*فتح مركز الربط/ }));
    expect(onOpenConnectors).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('connectors-menu')).toBeNull();
  });

  it('keeps the welcome screen calm: no hero badges, PATHS chrome, or security strip', () => {
    renderLauncher('ar');

    expect(screen.getByRole('heading', { name: 'ماذا تريد أن ننجز معاً اليوم؟' })).toBeTruthy();
    expect(screen.queryByTestId('hero-facts')).toBeNull();
    expect(screen.queryByText('تنفيذ معزول')).toBeNull();
    expect(screen.queryByText('أدوات قراءة فقط')).toBeNull();
    expect(screen.queryByText('04 / PATHS')).toBeNull();
    expect(screen.queryByText(/لن تنفّذ Celasay إجراءً خارجياً/)).toBeNull();
    // Starter suggestions survive as compact pills directly under the composer.
    expect(screen.getByTestId('starter-suggestions')).toBeTruthy();
    expect(screen.getAllByTestId('quick-action-card')).toHaveLength(4);
  });

  it('returns to a fresh welcome task from the project header', () => {
    const onNewSession = vi.fn();
    renderLauncher('ar', { onNewSession });

    fireEvent.click(screen.getByRole('button', { name: 'الرئيسية / مهمة جديدة' }));
    expect(onNewSession).toHaveBeenCalledOnce();
  });

  it('uses human-language mode names and exposes concise mode help', () => {
    const { onChangeMode } = renderLauncher();
    const mode = screen.getByRole('combobox', { name: 'Choose working mode' });

    expect(mode.getAttribute('title')?.toLowerCase()).toContain('plans and executes');
    expect(screen.getByRole('option', { name: 'Quick answer' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Compare two models' })).toBeTruthy();
    fireEvent.change(mode, { target: { value: 'council' } });
    expect(onChangeMode).toHaveBeenCalledWith('council');
  });

  it('renders the required Arabic RTL experience with accessible task controls', () => {
    const { container } = renderLauncher('ar');

    expect(container.firstElementChild?.getAttribute('dir')).toBe('rtl');
    expect(screen.getByRole('heading', { name: 'ماذا تريد أن ننجز معاً اليوم؟' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'صف المهمة التي تريد إنجازها' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'إرسال المهمة' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'إظهار الملفات والمعاينة والأدوات المتقدمة' })).toBeTruthy();
  });

  it('shows a concise fallback notice and retries without exposing a raw error code', () => {
    const messages: React.ComponentProps<typeof AgentChatPanel>['messages'] = [
      {
        id: 'user-1',
        role: 'user',
        content: 'Build a dashboard',
        timestamp: '2026-12-09T00:00:00.000Z',
      },
      {
        id: 'assistant-1',
        role: 'assistant',
        content: 'Here is a safe preview.',
        timestamp: '2026-12-09T00:00:01.000Z',
        simulated: true,
        liveFallback: true,
      },
    ];
    const { onSendPrompt, container } = renderLauncher('ar', { messages });

    expect(screen.getByText('تعذّر الاتصال الآن، لذا نعرض معاينة آمنة.')).toBeTruthy();
    expect(container.textContent).not.toContain('upstream-http');
    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة بمزوّد آخر' }));
    expect(onSendPrompt).toHaveBeenCalledWith('Build a dashboard', undefined, true);
  });
});

describe('responsive launcher sidebar', () => {
  it('keeps navigation and session controls prominent and semantically separate', () => {
    const onSelectSession = vi.fn();
    const onDeleteSession = vi.fn();
    const { onNewSession, onOpenConnectors, onOpenWorkspace, onStartTemplate } = renderSidebar('en', {
      sessions: [session, { ...session, id: 'session-2', title: 'Second task' }],
      onSelectSession,
      onDeleteSession,
    });

    fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Library and files' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connectors and skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Build an app or website' }));

    expect(onNewSession).toHaveBeenCalledOnce();
    expect(onOpenWorkspace).toHaveBeenCalledOnce();
    expect(onOpenConnectors).toHaveBeenCalledOnce();
    expect(onStartTemplate).toHaveBeenCalledWith(expect.stringContaining('build'));

    const selectSession = screen.getByRole('button', { name: 'Launch plan' });
    const deleteSession = screen.getByRole('button', { name: 'Delete Launch plan' });
    expect(selectSession.tagName).toBe('BUTTON');
    expect(deleteSession.tagName).toBe('BUTTON');
    expect(selectSession.contains(deleteSession)).toBe(false);
    fireEvent.click(selectSession);
    fireEvent.click(deleteSession);
    expect(onSelectSession).toHaveBeenCalledWith(session.id);
    expect(onDeleteSession).toHaveBeenCalledWith(session.id);
    expect(onSelectSession).toHaveBeenCalledTimes(1);
  });

  it('provides a mobile overlay and a direct accessible close control', () => {
    const { onCloseMobile } = renderSidebar('ar', { mobileOpen: true });

    expect(screen.getByTestId('sidebar').className).toContain('translate-x-0');
    fireEvent.click(screen.getByRole('button', { name: 'إغلاق القائمة' }));
    expect(onCloseMobile).toHaveBeenCalledOnce();
  });
});

it('voice input reports an unsupported browser without submitting a prompt', () => {
  const { onSendPrompt } = renderLauncher();
  fireEvent.click(screen.getByRole('button', {name: 'Voice input'}));
  expect(screen.getByText(/Voice input is not supported/)).toBeTruthy();
  expect(onSendPrompt).not.toHaveBeenCalled();
});

describe('AgentChatPanel — بطاقة الخطة (المرحلة 2، اختيارية)', () => {
  const planCard: PlanApprovalCardProps = {
    lang: 'en',
    steps: [
      { stepId: 's1', toolName: 'read_file', params: { path: 'a.md' }, dependsOn: [] },
    ],
    state: 'pending',
    onApprove: vi.fn(),
    onCancel: vi.fn(),
  };

  it('بلا planCard: لا بطاقة — المسار الحالي حرفيًا', () => {
    renderLauncher('en');
    expect(screen.queryByTestId('plan-approval-card')).toBeNull();
    expect(screen.getByTestId('prompt-dock')).toBeTruthy();
  });

  it('مع planCard: تظهر البطاقة فوق حوض الإدخال دون إزاحته', () => {
    renderLauncher('en', { planCard });
    expect(screen.getByTestId('plan-approval-card')).toBeTruthy();
    expect(screen.getByTestId('prompt-dock')).toBeTruthy();
  });
});
