import { WorkspaceFile } from '@/types/arena';

/**
 * Strict Content Security Policy enforced inside the sandboxed preview.
 * - Opaque origin (iframe sandbox without allow-same-origin).
 * - Zero external network: no fetch/XHR/WebSocket/EventSource/beacon, no
 *   external scripts, stylesheets, fonts, frames, workers, or form posts.
 * - Only data:/blob: images & media so self-contained SVG/emoji/charts work.
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
].join('; ');

/** Iframe sandbox flags: scripts run in an opaque origin, never same-origin. */
export const PREVIEW_SANDBOX = 'allow-scripts';
export const PREVIEW_HANDOFF_KEY = 'celasay_preview_handoff_v1';
export const PREVIEW_HANDOFF_CHANNEL = 'celasay_preview_handoff';
export const PREVIEW_HANDOFF_MAX_CHARS = 2_000_000;

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Neutralize sequences that would prematurely close an inline <script> or
 * <style> block when file content is inlined into the preview document.
 */
function escapeClosingTag(content: string, tag: 'script' | 'style'): string {
  return content.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);
}

function baseName(path: string): string {
  return path.split('/').pop() || path;
}

function injectBefore(doc: string, anchor: string, block: string): string {
  const idx = doc.toLowerCase().indexOf(anchor);
  if (idx >= 0) {
    return doc.slice(0, idx) + block + doc.slice(idx);
  }
  return doc + block;
}

const PREVIEW_ERROR_GUARD = `<script>
(function(){
  if (window.__celasayErrorGuard) return;
  window.__celasayErrorGuard = true;
  function showErr(msg) {
    var id = '__celasay_preview_err';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;z-index:2147483647;background:#7f1d1d;color:#fecaca;border:1px solid #ef4444;border-radius:10px;padding:10px 14px;font:12px/1.5 ui-monospace,monospace;box-shadow:0 8px 24px rgba(0,0,0,0.4);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;';
      var text = document.createElement('span');
      text.id = id + '_txt';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '✕';
      btn.style.cssText = 'background:none;border:none;color:#fecaca;cursor:pointer;font-size:14px;padding:0 4px;';
      btn.onclick = function(){ el.remove(); };
      el.appendChild(text);
      el.appendChild(btn);
      (document.body || document.documentElement).appendChild(el);
    }
    var t = document.getElementById(id + '_txt');
    if (t) t.textContent = 'Preview Error: ' + msg;
  }
  window.addEventListener('error', function(e) {
    showErr(e.message || String(e.error || 'Unknown error'));
  });
  window.addEventListener('unhandledrejection', function(e) {
    showErr(e.reason && e.reason.message ? e.reason.message : String(e.reason || 'Unhandled promise rejection'));
  });
})();
</script>`;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function detectUnsupportedOnlyWorkspace(files: WorkspaceFile[]): boolean {
  const hasHtml = files.some((f) => /\.html?$/i.test(f.path));
  const hasTsOrReact = files.some((f) => /\.(tsx?|jsx)$/i.test(f.path));
  return !hasHtml && hasTsOrReact;
}

function buildUnsupportedNotice(files: WorkspaceFile[]): string {
  const list = files.map((f) => `<li><code>${escapeHtml(f.path)}</code></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><style>
  body{font:14px/1.6 ui-sans-serif,system-ui,sans-serif;background:#0f1117;color:#e4e4e7;padding:32px;max-width:680px;margin:0 auto}
  .card{border:1px solid #3f3f46;border-radius:16px;padding:20px;background:#18181b}
  h1{font-size:18px;margin:0 0 8px;color:#fbbf24}code{background:#27272a;padding:2px 6px;border-radius:6px;color:#a5b4fc}
  </style></head><body><div class="card"><h1>⚠ TypeScript / React files need a bundler</h1>
  <p>The sandboxed Live Preview renders static <code>index.html</code> + CSS + vanilla JS directly (no network access by design). It does not run a TypeScript/JSX compiler.</p>
  <p>Files in this workspace:</p><ul>${list}</ul>
  <p>Export the ZIP and run <code>npm run build</code> locally, or ask the agent to emit a standalone <code>index.html</code> for instant preview.</p></div></body></html>`;
}

/**
 * Bundle workspace files into a single self-contained HTML document for the
 * sandboxed live preview (inline iframe, new-tab isolated host, or download).
 *
 * Security guarantees:
 * - Enforces PREVIEW_CSP as the very first <head> element (and strips any
 *   user-supplied <meta http-equiv="Content-Security-Policy"> that could try to
 *   weaken or conflict with it).
 * - Never shares an origin with the Celasay app (callers MUST render with
 *   `sandbox="allow-scripts"` and without `allow-same-origin`).
 */
export function bundlePreviewHtml(
  files: WorkspaceFile[],
  options?: { errorGuard?: boolean; standaloneDownload?: boolean }
): string {
  if (files.length > 0 && detectUnsupportedOnlyWorkspace(files)) {
    return buildUnsupportedNotice(files);
  }

  const htmlFile =
    files.find((f) => /(^|\/)index\.html?$/i.test(f.path)) ||
    files.find((f) => /\.html?$/i.test(f.path)) ||
    null;

  if (!htmlFile) {
    return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>body{font-family:sans-serif;padding:24px}</style></head><body>No HTML file in workspace.</body></html>';
  }

  const cssFiles = files.filter((f) => /\.css$/i.test(f.path));
  const jsFiles = files.filter((f) => /\.(?:js|mjs|cjs)$/i.test(f.path));

  let doc = htmlFile.content;
  const pendingCss = new Map<string, string>(cssFiles.map((f) => [f.path, f.content]));
  const pendingJs = new Map<string, string>(jsFiles.map((f) => [f.path, f.content]));

  for (const css of cssFiles) {
    const name = escapeRegExp(baseName(css.path));
    const linkRe = new RegExp(`<link\\b[^>]*href=["'][^"']*${name}["'][^>]*>`, 'i');
    if (linkRe.test(doc)) {
      doc = doc.replace(
        linkRe,
        () => `<style>\n${escapeClosingTag(css.content, 'style')}\n</style>`
      );
      pendingCss.delete(css.path);
    }
  }

  for (const js of jsFiles) {
    const name = escapeRegExp(baseName(js.path));
    const scriptRe = new RegExp(
      `<script\\b[^>]*src=["'][^"']*${name}["'][^>]*>\\s*</script>`,
      'i'
    );
    if (scriptRe.test(doc)) {
      doc = doc.replace(
        scriptRe,
        () => `<script>\n${escapeClosingTag(js.content, 'script')}\n</script>`
      );
      pendingJs.delete(js.path);
    }
  }

  if (pendingCss.size > 0) {
    const styleBlock = Array.from(pendingCss.values())
      .map((content) => `<style>\n${escapeClosingTag(content, 'style')}\n</style>`)
      .join('\n');
    doc = injectBefore(doc, '</head>', styleBlock);
  }

  if (pendingJs.size > 0) {
    const scriptBlock = Array.from(pendingJs.values())
      .map((content) => `<script>\n${escapeClosingTag(content, 'script')}\n</script>`)
      .join('\n');
    doc = injectBefore(doc, '</body>', scriptBlock);
  }

  if (options?.errorGuard) {
    doc = injectBefore(doc, '</head>', PREVIEW_ERROR_GUARD);
  }

  // Downloaded standalone files may load external assets on the user's own
  // machine; live previews always get the strict zero-network CSP.
  if (!options?.standaloneDownload) {
    // Strip any author-supplied CSP meta so ours is authoritative and unambiguous.
    doc = doc.replace(
      /<meta\b[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi,
      ''
    );
    const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
    if (/<head\b[^>]*>/i.test(doc)) {
      doc = doc.replace(/<head\b[^>]*>/i, (m) => `${m}\n${cspMeta}`);
    } else {
      doc = `<!doctype html><html><head>${cspMeta}</head><body>${doc}</body></html>`;
    }
  }

  return doc;
}
