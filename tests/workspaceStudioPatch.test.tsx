// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import WorkspaceStudio from '@/components/WorkspaceStudio';
import { buildPendingPatch } from '@/lib/patchProposal';
import type { WorkspaceFile } from '@/types/arena';

const baseFiles: WorkspaceFile[] = [
  {
    path: 'index.html',
    content: ['<!doctype html>', '<html>', '<body>Old</body>', '</html>'].join('\n'),
    originalContent: ['<!doctype html>', '<html>', '<body>Old</body>', '</html>'].join('\n'),
    language: 'html',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        synced: true,
        fullName: 'celiaelazamey-arch/celasay',
        htmlUrl: 'https://github.com/celiaelazamey-arch/celasay',
        defaultBranch: 'main',
        commits: [],
      })
    )
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkspaceStudio — Pending Patch Reviewer & Atomic Diff UI', () => {
  it('renders atomic hunks and triggers Apply / Reject when Al-Jabr passes', () => {
    const patch = buildPendingPatch(baseFiles, [
      {
        path: 'index.html',
        content: ['<!doctype html>', '<html>', '<body>Updated</body>', '</html>'].join('\n'),
      },
    ]);
    const onApply = vi.fn();
    const onReject = vi.fn();

    render(
      <WorkspaceStudio
        lang="en"
        activeTab="diff"
        onSelectTab={vi.fn()}
        files={baseFiles}
        selectedFilePath="index.html"
        onSelectFile={vi.fn()}
        onUpdateFileContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCommitSnapshot={vi.fn()}
        terminalLogs={[]}
        onRunTerminalCommand={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        pendingPatch={patch}
        onApplyPendingPatch={onApply}
        onRejectPendingPatch={onReject}
      />
    );

    expect(screen.getByTestId('pending-patch-panel')).toBeTruthy();
    expect(screen.getByText(/Local Al-Jabr check passed/i)).toBeTruthy();
    expect(screen.getByText('<body>Updated</body>')).toBeTruthy();

    const applyBtn = screen.getByTestId('apply-pending-patch') as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(false);
    fireEvent.click(applyBtn);
    expect(onApply).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('reject-pending-patch'));
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('disables Apply and lists diagnostics when Al-Jabr detects broken JSON or missing local refs', () => {
    const brokenPatch = buildPendingPatch(baseFiles, [
      { path: 'config.json', content: '{invalid' },
      { path: 'index.html', content: '<script src="./missing.js"></script>' },
    ]);

    render(
      <WorkspaceStudio
        lang="ar"
        activeTab="diff"
        onSelectTab={vi.fn()}
        files={baseFiles}
        selectedFilePath="index.html"
        onSelectFile={vi.fn()}
        onUpdateFileContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCommitSnapshot={vi.fn()}
        terminalLogs={[]}
        onRunTerminalCommand={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        pendingPatch={brokenPatch}
        onApplyPendingPatch={vi.fn()}
        onRejectPendingPatch={vi.fn()}
      />
    );

    const applyBtn = screen.getByTestId('apply-pending-patch') as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('config.json');
    expect(screen.getByRole('alert').textContent).toContain('missing.js');
  });

  it('shows the cross-tab pending approval banner when viewing the code tab', () => {
    const patch = buildPendingPatch(baseFiles, [
      { path: 'app.js', content: 'console.log(1);' },
    ]);
    const onSelectTab = vi.fn();

    render(
      <WorkspaceStudio
        lang="en"
        activeTab="code"
        onSelectTab={onSelectTab}
        files={baseFiles}
        selectedFilePath="index.html"
        onSelectFile={vi.fn()}
        onUpdateFileContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCommitSnapshot={vi.fn()}
        terminalLogs={[]}
        onRunTerminalCommand={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        pendingPatch={patch}
        onApplyPendingPatch={vi.fn()}
        onRejectPendingPatch={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('Review Diff'));
    expect(onSelectTab).toHaveBeenCalledWith('diff');
  });

  it('disables Apply and renders missingNamedExports alert when importing an unexported symbol', () => {
    const brokenExportPatch = buildPendingPatch(baseFiles, [
      { path: 'src/math.ts', content: 'export function sum(a: number, b: number) { return a + b; }' },
      { path: 'src/index.ts', content: "import { sum, subtract } from './math';\nconsole.log(sum, subtract);" },
    ]);

    render(
      <WorkspaceStudio
        lang="ar"
        activeTab="diff"
        onSelectTab={vi.fn()}
        files={baseFiles}
        selectedFilePath="index.html"
        onSelectFile={vi.fn()}
        onUpdateFileContent={vi.fn()}
        onCreateFile={vi.fn()}
        onCommitSnapshot={vi.fn()}
        terminalLogs={[]}
        onRunTerminalCommand={vi.fn()}
        repoName="celiaelazamey-arch/celasay"
        branchName="main"
        pendingPatch={brokenExportPatch}
        onApplyPendingPatch={vi.fn()}
        onRejectPendingPatch={vi.fn()}
      />
    );

    const applyBtn = screen.getByTestId('apply-pending-patch') as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);
    const alertText = screen.getByRole('alert').textContent ?? '';
    expect(alertText).toContain('subtract');
    expect(alertText).toContain('src/math.ts');
  });
});
