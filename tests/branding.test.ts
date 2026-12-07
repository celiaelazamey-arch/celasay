import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INITIAL_CONNECTORS, SELECTABLE_MODELS, UI_STRINGS, createInitialWorkspaceFiles } from '../src/data/arenaData';
import { OWNER_TOKEN_KEY, STORAGE_KEY } from '../src/lib/storage';
import { GOOGLE_DRIVE_WORKSPACE_FOLDER } from '../src/lib/googleDriveConnector';

describe('Celasay branding and compatibility', () => {
  it('uses Celasay branding in metadata, initial workspace and visible connector copy', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toContain('celasay.pro · AI Workspace');
    expect(layout).not.toMatch(/arena/i);
    const copy = [
      ...createInitialWorkspaceFiles().map(file => file.content),
      ...INITIAL_CONNECTORS.flatMap(c => [c.name, c.description, c.descriptionAr, ...c.tools.map(t => t.description)]),
      ...SELECTABLE_MODELS.map(model => model.provider),
      JSON.stringify(UI_STRINGS),
    ];
    for (const text of copy) expect(text ?? '').not.toMatch(/arena/i);
  });

  it('keeps legacy storage and Drive folder identifiers so existing data is still found', () => {
    expect(STORAGE_KEY).toBe('celasay_arena_state_v1');
    expect(OWNER_TOKEN_KEY).toBe('celasay_arena_owner_v1');
    expect(GOOGLE_DRIVE_WORKSPACE_FOLDER).toBe('Celasay Arena Workspace');
  });
});
