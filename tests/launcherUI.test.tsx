// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AgentChatPanel from '@/components/AgentChatPanel';
import Sidebar from '@/components/Sidebar';
import { INITIAL_CONNECTORS } from '@/data/arenaData';
import type { AgentMode, ChatSession, Language } from '@/types/arena';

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
  it('keeps secondary details closed and lets the user reveal and hide the extra examples', () => {
    renderLauncher('ar');
    const details = screen.getByText('تفاصيل').closest('details')!;
    const apps = screen.getByText('التطبيقات').closest('details')!;
    expect(details.open).toBe(false);
    expect(apps.open).toBe(false);
    expect(screen.getAllByTestId('quick-action-card')).toHaveLength(2);
    const more = screen.getByRole('button', { name: 'المزيد من الأمثلة' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(screen.getAllByTestId('quick-action-card')).toHaveLength(4);
    const fewer = screen.getByRole('button', { name: 'أمثلة أقل' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fewer);
    expect(screen.getAllByTestId('quick-action-card')).toHaveLength(2);
    fireEvent.click(screen.getByText('تفاصيل'));
    expect(details.open).toBe(true);
    expect(screen.getByTestId('model-routing-badge')).toBeDefined();
  });

  it('shows suggestions that fill the composer without sending immediately', () => {
    const { onSendPrompt } = renderLauncher();

    expect(screen.getByTestId('launcher-home')).toBeTruthy();
    const actions = screen.getAllByTestId('quick-action-card');
    expect(actions).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'More examples' }));
    expect(screen.getAllByTestId('quick-action-card')).toHaveLength(4);
    fireEvent.click(actions[1]);
    expect(onSendPrompt).not.toHaveBeenCalled();
    const composer = screen.getByRole('textbox', { name: 'Describe the task you want completed' }) as HTMLTextAreaElement;
    expect(composer.value).toContain('research');
    fireEvent.click(screen.getByRole('button', { name: 'Send task' }));
    expect(onSendPrompt).toHaveBeenCalledOnce();
    expect(onSendPrompt.mock.calls[0][0]).toContain('research');
  });

  it('protects an existing draft before opening wide research', () => {
    const onSelectNav = vi.fn();
    renderLauncher('ar', { onSelectNav });
    const composer = screen.getByLabelText('صف المهمة التي تريد إنجازها');
    fireEvent.change(composer, { target: { value: 'مسودة مهمة' } });
    const research = screen.getAllByTestId('quick-action-card')[0] as HTMLButtonElement;
    expect(research.disabled).toBe(true);
    expect(screen.getByText('للحفاظ على المسودة، أرسلها أو أزل النص والمرفقات قبل فتح البحث الواسع.')).toBeDefined();
    fireEvent.click(research);
    expect(onSelectNav).not.toHaveBeenCalled();
    fireEvent.change(composer, { target: { value: '' } });
    expect(research.disabled).toBe(false);
    fireEvent.click(research);
    expect(onSelectNav).toHaveBeenCalledWith('research');
  });
  it('opens the real connection center from every app shortcut without implying all apps are connected', () => {
    const { onOpenConnectors } = renderLauncher();
    fireEvent.click(screen.getByText('Apps'));
    const github = screen.getByRole('button', { name: /GitHub.*connection center/i });
    const drive = screen.getByRole('button', { name: /Google Drive.*connection center/i });

    expect(github.getAttribute('title')).toContain('connected');
    expect(drive.getAttribute('title')).toContain('set up connection');
    fireEvent.click(drive);
    expect(onOpenConnectors).toHaveBeenCalledOnce();
  });

  it('shows clear connector names and a green connected indicator only when connected', () => {
    renderLauncher();

    fireEvent.click(screen.getByText('Apps'));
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
