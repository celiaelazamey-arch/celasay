// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import Sidebar from '@/components/Sidebar';
import { INITIAL_CONNECTORS } from '@/data/arenaData';
import type { AgentMode, ChatSession, Language } from '@/types/arena';

const defaultInnerWidth = window.innerWidth;

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: defaultInnerWidth });
});

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
}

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
    expect(screen.getByRole('heading', { name: 'Choose a starting path' })).toBeTruthy();
    expect(screen.getByText(/Cards send a prepared prompt/)).toBeTruthy();
    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions).toHaveLength(4);
    expect(actions[1].textContent).toContain('Turn a topic into a concise brief');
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
    const github = screen.getByRole('button', { name: /GitHub.*connection center/i });
    const drive = screen.getByRole('button', { name: /Google Drive.*connection center/i });

    expect(github.getAttribute('title')).toContain('connected');
    expect(drive.getAttribute('title')).toContain('set up connection');
    fireEvent.click(drive);
    expect(onOpenConnectors).toHaveBeenCalledOnce();
  });

  it('shows clear connector names and a green connected indicator only when connected', () => {
    renderLauncher();

    for (const label of ['Drive', 'Gmail', 'GitHub', 'Notion']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getAllByLabelText('connected')).toHaveLength(1);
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
    expect(screen.getByRole('heading', { name: 'اختر مسارًا للبدء' })).toBeTruthy();
    expect(screen.getByText(/المسارات ترسل طلبًا جاهزًا/)).toBeTruthy();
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
  it('keeps New Task prominent and routes library, connectors, and quick exploration', () => {
    const { onNewSession, onOpenConnectors, onOpenWorkspace, onStartTemplate } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Library and files' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connectors and skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Build an app or website' }));

    expect(onNewSession).toHaveBeenCalledOnce();
    expect(onOpenWorkspace).toHaveBeenCalledOnce();
    expect(onOpenConnectors).toHaveBeenCalledOnce();
    expect(onStartTemplate).toHaveBeenCalledWith(expect.stringContaining('build'));
  });

  it('provides an accessible modal navigation drawer with focus management and keyboard dismissal', () => {
    const { onCloseMobile } = renderSidebar('ar', { mobileOpen: true });
    const drawer = screen.getByTestId('sidebar');

    expect(drawer.className).toContain('translate-x-0');
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: 'إغلاق القائمة' })[1]);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseMobile).toHaveBeenCalledOnce();
  });

  it('closes the mobile navigation drawer with its close button', () => {
    setViewportWidth(768);
    const { onCloseMobile } = renderSidebar('ar', { mobileOpen: true });
    const closeButtons = screen.getAllByRole('button', { name: 'إغلاق القائمة' });
    expect(closeButtons).toHaveLength(2);
    fireEvent.click(closeButtons[1]);
    expect(onCloseMobile).toHaveBeenCalledOnce();
  });

  it('collapses the desktop sidebar instead of closing mobile navigation', () => {
    setViewportWidth(1280);
    const { onCloseMobile } = renderSidebar('ar', { mobileOpen: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'إغلاق القائمة' })[1]);
    expect(onCloseMobile).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus inside the mobile navigation drawer', () => {
    renderSidebar('en', { mobileOpen: true });
    const drawer = screen.getByTestId('sidebar');
    const focusable = drawer.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    first.focus();
    fireEvent.keyDown(drawer, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    last.focus();
    fireEvent.keyDown(drawer, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });
});

it('voice input reports an unsupported browser without submitting a prompt', () => {
  const { onSendPrompt } = renderLauncher();
  fireEvent.click(screen.getByRole('button', {name: 'Voice input'}));
  expect(screen.getByText(/Voice input is not supported/)).toBeTruthy();
  expect(onSendPrompt).not.toHaveBeenCalled();
});
