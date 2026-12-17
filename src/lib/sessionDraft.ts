'use client';

import { useRef, useState, type Dispatch, type SetStateAction } from 'react';

type Attachment = { name: string; content: string };
type AttachmentError = { name: string; reason: 'limit' | 'size' | 'read' | 'name' | 'duplicate' | 'type' };
type Draft = {
  input: string;
  pendingFiles: Attachment[];
  encodingWarnings: Set<string>;
  attachErrors: AttachmentError[];
  noNewAttachments: boolean;
  voiceError: string | null;
  readingFiles: boolean;
  isListening: boolean;
};

function emptyDraft(): Draft {
  return { input: '', pendingFiles: [], encodingWarnings: new Set(), attachErrors: [], noNewAttachments: false,
    voiceError: null, readingFiles: false, isListening: false };
}

/** Ephemeral and account-scoped: callbacks retain the session where work started. */
export function useSessionDraft(sessionId: string) {
  const [drafts, setDrafts] = useState<Map<string, Draft>>(() => new Map());
  const readingSessions = useRef(new Set<string>());
  const draft = drafts.get(sessionId) ?? emptyDraft();
  function field<K extends keyof Draft>(key: K): Dispatch<SetStateAction<Draft[K]>> {
    return (value) => setDrafts((current) => {
      const previous = current.get(sessionId) ?? emptyDraft();
      const nextValue = typeof value === 'function'
        ? (value as (old: Draft[K]) => Draft[K])(previous[key]) : value;
      const next = new Map(current);
      next.set(sessionId, { ...previous, [key]: nextValue });
      return next;
    });
  }
  return {
    ...draft, readingSessions,
    setInput: field('input'), setPendingFiles: field('pendingFiles'),
    setEncodingWarnings: field('encodingWarnings'), setAttachErrors: field('attachErrors'),
    setNoNewAttachments: field('noNewAttachments'), setVoiceError: field('voiceError'),
    setReadingFiles: field('readingFiles'), setIsListening: field('isListening'),
  };
}
export type SessionDraft = ReturnType<typeof useSessionDraft>;
