import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BRANCH,
  DEFAULT_REPO,
  INITIAL_CONNECTORS,
  SELECTABLE_MODELS,
  UI_STRINGS,
  createInitialWorkspaceFiles,
} from '../src/data/arenaData';

/**
 * بيانات الواجهة الأولية: ليست زينة. الملفات المزروعة تُغذّي المعاينة الحية
 * والفرق (diff) و«الطرفية»، وأي انحراف بين `index.html` و`app.js` أو بين
 * محتوى الملف و`originalContent` يظهر للمستخدم كخطأ في أول ثانية.
 * الاختبارات هنا تثبّت هذه العقود، لا الشكل النصي للبيانات.
 */
describe('arenaData · createInitialWorkspaceFiles (seed for live preview)', () => {
  const files = createInitialWorkspaceFiles();

  it('seeds exactly the four preview files in a stable order', () => {
    expect(files.map((f) => f.path)).toEqual(['index.html', 'styles.css', 'app.js', 'README.md']);
    expect(new Set(files.map((f) => f.path)).size).toBe(files.length);
  });

  it('starts with a clean diff: content equals originalContent for every file', () => {
    for (const file of files) {
      expect(file.originalContent).toBe(file.content);
      expect(file.content.trim().length).toBeGreaterThan(0);
    }
  });

  it('tags each file with the editor language the studio switches on', () => {
    const byPath = Object.fromEntries(files.map((f) => [f.path, f.language]));
    expect(byPath).toEqual({
      'index.html': 'html',
      'styles.css': 'css',
      'app.js': 'javascript',
      'README.md': 'markdown',
    });
  });

  it('stamps every seeded file with one shared, parseable ISO timestamp', () => {
    const stamps = files.map((f) => f.updatedAt);
    expect(new Set(stamps).size).toBe(1);
    expect(Number.isNaN(Date.parse(stamps[0]))).toBe(false);
    expect(new Date(stamps[0]).toISOString()).toBe(stamps[0]);
  });

  it('wires index.html to the stylesheet, the script, and every id that app.js binds', () => {
    const html = files.find((f) => f.path === 'index.html')?.content ?? '';
    const js = files.find((f) => f.path === 'app.js')?.content ?? '';

    expect(html).toContain('dir="rtl"');
    expect(html).toContain('<link rel="stylesheet" href="styles.css" />');
    expect(html).toContain('<script src="app.js"></script>');

    // كل معرّف يستدعيه app.js يجب أن يكون موجوداً فعلاً في الصفحة، وإلا صامت الزر.
    for (const id of ['counterValue', 'incrementBtn', 'themeBtn']) {
      expect(js).toContain(`'${id}'`);
      expect(html).toContain(`id="${id}"`);
    }
  });

  it('defines in styles.css every class the seeded page actually renders', () => {
    const html = files.find((f) => f.path === 'index.html')?.content ?? '';
    const css = files.find((f) => f.path === 'styles.css')?.content ?? '';
    const rendered = [...html.matchAll(/class="([^"]+)"/g)]
      .flatMap((m) => m[1].split(/\s+/))
      .filter(Boolean);
    const required = ['shell', 'topbar', 'ghost-btn', 'action-btn', 'stat-value', 'stats-grid'];
    for (const cls of required) {
      expect(rendered).toContain(cls);
      expect(css).toContain(`.${cls}`);
    }
  });

  it('documents the real repo and branch in the seeded README', () => {
    const readme = files.find((f) => f.path === 'README.md')?.content ?? '';
    expect(readme).toContain(DEFAULT_REPO);
    expect(readme).toContain('AI Workspace');
    // الفرع الافتراضي عقد واجهة: أي تغيير صامت فيه يغيّر ما يعرضه المستخدم.
    expect(DEFAULT_BRANCH).toBe('main');
  });
});

describe('arenaData · UI_STRINGS (bilingual interface copy)', () => {
  const ar = UI_STRINGS.ar;
  const en = UI_STRINGS.en;

  it('exposes an identical key set in Arabic and English so no label falls back to undefined', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('never ships an empty label, subtitle, or placeholder in either language', () => {
    for (const locale of [ar, en]) {
      for (const [key, value] of Object.entries(locale)) {
        if (key === 'starterChips') continue;
        expect(typeof value).toBe('string');
        expect(String(value).trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('offers the same number of starter chips with non-empty label and prompt in both languages', () => {
    expect(ar.starterChips.length).toBe(en.starterChips.length);
    expect(ar.starterChips.length).toBe(4);
    for (const chip of [...ar.starterChips, ...en.starterChips]) {
      expect(chip.label.trim().length).toBeGreaterThan(0);
      expect(chip.prompt.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('arenaData · INITIAL_CONNECTORS (honest seed state)', () => {
  it('registers unique slugs with bilingual copy and at least one tool each', () => {
    const slugs = INITIAL_CONNECTORS.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const connector of INITIAL_CONNECTORS) {
      expect(connector.name.trim().length).toBeGreaterThan(0);
      expect(connector.nameAr.trim().length).toBeGreaterThan(0);
      expect(connector.description.trim().length).toBeGreaterThan(0);
      expect(connector.descriptionAr.trim().length).toBeGreaterThan(0);
      expect(['dev', 'cloud', 'productivity']).toContain(connector.category);
      expect(connector.badgeColor).toMatch(/^#[0-9a-f]{3,8}$/i);
      expect(connector.tools.length).toBeGreaterThan(0);
      for (const tool of connector.tools) {
        expect(tool.name.trim().length).toBeGreaterThan(0);
        expect(tool.description.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('advertises only implemented connector operations and keeps read-only services read-only', () => {
    const toolsBySlug = Object.fromEntries(
      INITIAL_CONNECTORS.map((connector) => [connector.slug, connector.tools.map((tool) => tool.name)])
    );
    expect(toolsBySlug.github).toEqual([
      'list_repositories',
      'get_repository',
      'create_repository',
      'update_repository',
      'list_branches',
      'create_branch',
      'list_commits',
      'list_pull_requests',
      'get_pull_request',
      'create_pull_request',
      'update_pull_request',
      'merge_pull_request',
      'list_issues',
      'get_issue',
      'create_issue',
      'update_issue',
      'comment_issue',
      'list_workflows',
      'list_workflow_runs',
      'get_workflow_run',
      'dispatch_workflow',
      'rerun_workflow',
      'cancel_workflow_run',
    ]);
    expect(toolsBySlug.vercel).toEqual([
      'get_deployment_status',
      'request_deploy_consent',
      'deploy_approved_commit',
    ]);
    expect(toolsBySlug.google_calendar).toEqual(['list_events']);
    expect(toolsBySlug.linear).toEqual(['list_assigned_issues']);
    expect(toolsBySlug.notion).toEqual(['get_connection_status']);
    expect(toolsBySlug.dropbox).toEqual(['get_account']);
    expect(toolsBySlug.gmail).toEqual(['list_messages', 'create_draft']);
    const nonGitHubTools = Object.fromEntries(
      Object.entries(toolsBySlug).filter(([slug]) => slug !== 'github')
    );
    expect(JSON.stringify(nonGitHubTools)).not.toMatch(/send|create_event|create_issue|create_page|execute_query|create_migration/);
  });

  it('pre-connects only GitHub public read — no other app pretends to be connected', () => {
    const connected = INITIAL_CONNECTORS.filter((c) => c.connected).map((c) => c.slug);
    expect(connected).toEqual(['github']);
  });

  it('exposes the shared model catalogue with unique ids', () => {
    expect(SELECTABLE_MODELS.length).toBeGreaterThan(0);
    const ids = SELECTABLE_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const model of SELECTABLE_MODELS) {
      expect(model.elo).toBeGreaterThan(0);
      expect(['Fast', 'Balanced', 'Deep']).toContain(model.speed);
    }
  });
});
