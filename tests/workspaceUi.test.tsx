// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PluginsView from '@/components/PluginsView';
import AutomationsView from '@/components/AutomationsView';
import LibraryView from '@/components/LibraryView';
import SandboxesView from '@/components/SandboxesView';
import WideResearchView from '@/components/WideResearchView';
import AgentChatPanel from '@/components/AgentChatPanel';
import { INITIAL_CONNECTORS } from '@/data/arenaData';

afterEach(() => cleanup());

describe('Celasay Workspace UI (Manus-grade Dark Mode + RTL First)', () => {
  describe('PluginsView', () => {
    it('renders category tabs, search input, and connectors grid in Arabic RTL', () => {
      const onOpenConnectorsModal = vi.fn();
      const onBackToChat = vi.fn();

      render(
        <PluginsView
          lang="ar"
          connectors={INITIAL_CONNECTORS}
          onOpenConnectorsModal={onOpenConnectorsModal}
          onBackToChat={onBackToChat}
        />
      );

      expect(screen.getByTestId('plugins-view')).toBeDefined();
      expect(screen.getByText('الإضافات والمهارات (Plugins & Skills)')).toBeDefined();
      expect(screen.getByText('الكل')).toBeDefined();
      expect(screen.getByText('الإنتاجية والمستندات')).toBeDefined();
      expect(screen.getByText('البرمجة والتطوير')).toBeDefined();

      const searchInput = screen.getByPlaceholderText('بحث في الإضافات والمهارات...');
      expect(searchInput).toBeDefined();

      // Trigger search filter
      fireEvent.change(searchInput, { target: { value: 'github' } });
      expect(screen.getAllByText(/GitHub/i).length).toBeGreaterThan(0);
    });
  });

  describe('AutomationsView', () => {
    it('renders the 3 Manus-style paths: Schedule, Trigger, and Natural Language', () => {
      const onBackToChat = vi.fn();

      render(
        <AutomationsView
          lang="ar"
          onBackToChat={onBackToChat}
        />
      );

      expect(screen.getByTestId('automations-view')).toBeDefined();
      expect(screen.getByText('جدولة زمنية (Schedule)')).toBeDefined();
      expect(screen.getByText('مشغّل أحداث (Trigger)')).toBeDefined();
      expect(screen.getByText('أتمتة ذكية متقدمة')).toBeDefined();

      // Check active local queue indicator (NO MIGRATION)
      expect(screen.getByText('طابور المهام المحلي جاهز')).toBeDefined();
    });
  });

  describe('LibraryView', () => {
    it('renders files bucketed chronologically with filters and studio open button', () => {
      const onOpenFileInStudio = vi.fn();
      const onBackToChat = vi.fn();

      render(
        <LibraryView
          lang="ar"
          files={[
            {
              path: 'src/index.ts',
              content: 'console.log("hello");',
              originalContent: '',
              language: 'typescript',
              updatedAt: new Date().toISOString(),
            },
          ]}
          onOpenFileInStudio={onOpenFileInStudio}
          onBackToChat={onBackToChat}
        />
      );

      expect(screen.getByTestId('library-view')).toBeDefined();
      expect(screen.getByText('مكتبة الملفات والمخرجات (Library)')).toBeDefined();
      expect(screen.getByText('index.ts')).toBeDefined();

      const openButton = screen.getByText('فتح في الاستوديو');
      fireEvent.click(openButton);
      expect(onOpenFileInStudio).toHaveBeenCalledWith('src/index.ts');
    });
  });

  describe('SandboxesView', () => {
    it('renders virtual execution environment metrics and outbound firewall', () => {
      const onBackToChat = vi.fn();

      render(
        <SandboxesView
          lang="ar"
          onBackToChat={onBackToChat}
        />
      );

      expect(screen.getByTestId('sandboxes-view')).toBeDefined();
      expect(screen.getByText('بيئات التنفيذ المعزولة (Sandboxed Computers)')).toBeDefined();
      expect(screen.getByText('github.com')).toBeDefined();
      expect(screen.getByText('registry.npmjs.org')).toBeDefined();
    });
  });

  describe('AgentChatPanel Model Routing Badge & Security Guard', () => {
    it('displays human-friendly summary badge with click-to-expand modal', () => {
      render(
        <AgentChatPanel
          lang="ar"
          mode="agent"
          onChangeMode={vi.fn()}
          selectedModelId="auto"
          onChangeModel={vi.fn()}
          messages={[]}
          isRunning={false}
          onStop={vi.fn()}
          onNewSession={vi.fn()}
          connectors={[]}
          onOpenConnectors={vi.fn()}
          onSendPrompt={vi.fn()}
          onVoteBattle={vi.fn()}
          workspaceOpen={false}
          onToggleWorkspace={vi.fn()}
          onFocusFileInStudio={vi.fn()}
          repoName="celasay"
          branchName="main"
        />
      );

      const badge = screen.getByTestId('model-routing-badge');
      expect(badge).toBeDefined();
      expect(badge.textContent).toContain('التوجيه التكيفي · 3 طبقات');

      // Click to open technical details popover
      fireEvent.click(badge);
      expect(screen.getByText('سياسة التوجيه والقياس الفعلي')).toBeDefined();
      expect(screen.getByText('مقيس لكل دورة (بلا نسب ثابتة)')).toBeDefined();
      expect(screen.getByText('يطابق النموذج المستدعى فعلاً')).toBeDefined();
    });

    it('renders the interactive 4-step live execution stepper when isRunning is true', () => {
      render(
        <AgentChatPanel
          lang="ar"
          mode="agent"
          onChangeMode={vi.fn()}
          selectedModelId="auto"
          onChangeModel={vi.fn()}
          messages={[
            {
              id: '1',
              role: 'user',
              content: 'hello',
              timestamp: new Date().toISOString(),
            },
          ]}
          isRunning={true}
          onStop={vi.fn()}
          onNewSession={vi.fn()}
          connectors={[]}
          onOpenConnectors={vi.fn()}
          onSendPrompt={vi.fn()}
          onVoteBattle={vi.fn()}
          workspaceOpen={false}
          onToggleWorkspace={vi.fn()}
          onFocusFileInStudio={vi.fn()}
          repoName="celasay"
          branchName="main"
        />
      );

      const stepper = screen.getByTestId('live-execution-stepper');
      expect(stepper).toBeDefined();
      expect(screen.getByText('فهم النوايا والحراس')).toBeDefined();
      expect(screen.getByText('التوجيه التكيفي المقيس')).toBeDefined();
      expect(screen.getByText('التنفيذ المعزول')).toBeDefined();
      expect(screen.getByText('المعاينة الحية')).toBeDefined();
    });

    it('navigates directly to wide research view when the first quick card is clicked', () => {
      const onSelectNav = vi.fn();

      render(
        <AgentChatPanel
          lang="ar"
          mode="agent"
          onChangeMode={vi.fn()}
          selectedModelId="auto"
          onChangeModel={vi.fn()}
          messages={[]}
          isRunning={false}
          onStop={vi.fn()}
          onNewSession={vi.fn()}
          connectors={[]}
          onOpenConnectors={vi.fn()}
          onSendPrompt={vi.fn()}
          onVoteBattle={vi.fn()}
          workspaceOpen={false}
          onToggleWorkspace={vi.fn()}
          onFocusFileInStudio={vi.fn()}
          onSelectNav={onSelectNav}
          repoName="celasay"
          branchName="main"
        />
      );

      const cards = screen.getAllByTestId('quick-action-card');
      expect(cards.length).toBe(4);
      fireEvent.click(cards[0]);
      expect(onSelectNav).toHaveBeenCalledWith('research');
    });
  });

  describe('WideResearchView', () => {
    it('renders topic, batch input, templates, and comparison matrix', () => {
      const onBackToChat = vi.fn();
      const onSaveArtifactToLibrary = vi.fn();

      render(
        <WideResearchView
          lang="ar"
          onBackToChat={onBackToChat}
          onSaveArtifactToLibrary={onSaveArtifactToLibrary}
        />
      );

      expect(screen.getByTestId('wide-research-view')).toBeDefined();
      expect(screen.getByText('البحث الواسع المتوازي (Wide Research)')).toBeDefined();
      expect(screen.getByText('مصفوفة المقارنة الموحدة:')).toBeDefined();

      // Phase 4 (§10): no fabricated results — an honest empty state first,
      // then an empty scaffold (user-named rows, blank fields, unlinked tag).
      expect(screen.getByTestId('wide-research-evidence-notice')).toBeDefined();
      expect(screen.getByTestId('wide-research-empty-state')).toBeDefined();
      expect(document.body.textContent || '').not.toContain('9.8');
      const textarea = document.querySelector('textarea');
      expect(textarea).toBeTruthy();
      fireEvent.change(textarea as HTMLTextAreaElement, { target: { value: 'Supabase' } });
      fireEvent.click(screen.getByText('إنشاء هيكل المقارنة'));
      const evidenceTags = screen.getAllByTestId('wide-research-evidence-tag');
      expect(evidenceTags.length).toBeGreaterThan(0);
      expect(evidenceTags[0].getAttribute('data-evidence-tag')).toBe('unlinked');
      expect(screen.queryByTestId('wide-research-empty-state')).toBeNull();
      expect(document.body.textContent || '').not.toContain('⭐');
      // Wave 2: real tree paths are offered as candidates — explicitly not evidence.
      const candidateSources = screen.getAllByTestId('wide-research-candidate-sources');
      expect(candidateSources.length).toBeGreaterThan(0);
      expect(candidateSources[0].textContent).toContain('supabase/');
      expect(candidateSources[0].textContent).toContain('ليست أدلة');

      const copyBtn = screen.getByText('نسخ كـ Markdown');
      expect(copyBtn).toBeDefined();

      const saveBtn = screen.getByText('حفظ في المكتبة');
      fireEvent.click(saveBtn);
      expect(onSaveArtifactToLibrary).toHaveBeenCalled();
    });
  });
});
