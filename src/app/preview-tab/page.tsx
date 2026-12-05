'use client';

import { useEffect, useState } from 'react';
import {
  PREVIEW_HANDOFF_CHANNEL,
  PREVIEW_HANDOFF_KEY,
  PREVIEW_HANDOFF_MAX_CHARS,
  PREVIEW_SANDBOX,
} from '@/lib/previewBundle';

/**
 * Isolated host for Live Preview (both embedded in WorkspaceStudio via
 * `?embed=1` and "Open in New Tab").
 *
 * Separating this host route from `/` lets `/` enforce strict nonce-based CSP
 * (`script-src 'nonce-...' 'strict-dynamic'`) without breaking user-authored
 * HTML/JS inside the opaque-origin sandboxed `<iframe srcDoc>` (`sandbox="allow-scripts"`,
 * NO `allow-same-origin`) whose embedded PREVIEW_CSP blocks all network access.
 */
export default function PreviewTabPage() {
  const [doc, setDoc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const isEmbed =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('embed') === '1';

    if (isEmbed) {
      const onMessage = (ev: MessageEvent) => {
        if (
          ev.origin === window.location.origin &&
          ev.source === window.parent &&
          ev.data?.type === 'preview-doc' &&
          typeof ev.data.doc === 'string'
        ) {
          if (ev.data.doc.length > PREVIEW_HANDOFF_MAX_CHARS) {
            setError('Preview payload is too large.');
            return;
          }
          setError(null);
          setDoc(ev.data.doc);
        }
      };
      window.addEventListener('message', onMessage);
      window.parent.postMessage({ type: 'preview-embed-ready' }, window.location.origin);
      return () => window.removeEventListener('message', onMessage);
    }

    let settled = false;
    let bc: BroadcastChannel | null = null;

    const accept = (raw: string) => {
      if (settled) return;
      if (raw.length > PREVIEW_HANDOFF_MAX_CHARS) {
        settled = true;
        setError('Preview payload is too large.');
        return;
      }
      settled = true;
      setDoc(raw);
      bc?.close();
    };

    try {
      const raw = window.sessionStorage.getItem(PREVIEW_HANDOFF_KEY);
      if (raw) {
        window.sessionStorage.removeItem(PREVIEW_HANDOFF_KEY);
        accept(raw);
        return;
      }
    } catch {
      // Storage disabled — wait for BroadcastChannel handoff.
    }

    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(PREVIEW_HANDOFF_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'preview-doc' && typeof ev.data.doc === 'string') {
          accept(ev.data.doc);
        }
      };
      bc.postMessage({ type: 'preview-ready' });
    }

    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        setError('No preview payload found. Open the preview again from celasay.pro Workspace Studio.');
      }
    }, 3000);

    return () => {
      window.clearTimeout(timeout);
      bc?.close();
    };
  }, []);

  if (doc) {
    return (
      <iframe
        title="Isolated Workspace Preview"
        srcDoc={doc}
        sandbox={PREVIEW_SANDBOX}
        referrerPolicy="no-referrer"
        className="fixed inset-0 w-screen h-dvh border-0 bg-white"
      />
    );
  }

  return (
    <main className="min-h-dvh flex items-center justify-center bg-zinc-950 text-zinc-200 p-6">
      <div className="max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-sm leading-relaxed">
        {error || 'Loading isolated preview…'}
      </div>
    </main>
  );
}
