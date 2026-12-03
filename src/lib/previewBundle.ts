import { WorkspaceFile } from '@/types/arena';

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

/**
 * Bundle workspace files into a single self-contained HTML document for the
 * sandboxed live preview (and for download / open-in-new-tab).
 *
 * Fixes over the previous implementation:
 * - Matches <link>/<script> tags against ANY workspace css/js file name
 *   (not just the literals `styles.css` / `app.js`).
 * - Inlines ALL css/js files, not only the first of each kind.
 * - Uses function replacers so `$&`-style patterns inside file content can
 *   never corrupt the document, and escapes `</script` / `</style`.
 * - Falls back to injecting before </head> / </body> when no tag matched,
 *   and never injects the same file twice.
 */
export function bundlePreviewHtml(files: WorkspaceFile[]): string {
  const htmlFile =
    files.find((f) => /\.html?$/i.test(f.path)) || files[0] || null;

  if (!htmlFile) {
    return '<html><body style="font-family:sans-serif;padding:24px">No HTML file in workspace.</body></html>';
  }

  const cssFiles = files.filter((f) => /\.css$/i.test(f.path));
  const jsFiles = files.filter((f) => /\.(?:js|mjs|cjs)$/i.test(f.path));

  let doc = htmlFile.content;
  const pendingCss = new Map<string, string>(cssFiles.map((f) => [f.path, f.content]));
  const pendingJs = new Map<string, string>(jsFiles.map((f) => [f.path, f.content]));

  for (const css of cssFiles) {
    const name = escapeRegExp(escapeClosingTag(baseName(css.path), 'style'));
    const linkRe = new RegExp(
      `<link\\b[^>]*href=["'][^"']*${name}["'][^>]*>`,
      'i'
    );
    if (linkRe.test(doc)) {
      doc = doc.replace(
        linkRe,
        () => `<style>\n${escapeClosingTag(css.content, 'style')}\n</style>`
      );
      pendingCss.delete(css.path);
    }
  }

  for (const js of jsFiles) {
    const name = escapeRegExp(escapeClosingTag(baseName(js.path), 'script'));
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

  return doc;
}