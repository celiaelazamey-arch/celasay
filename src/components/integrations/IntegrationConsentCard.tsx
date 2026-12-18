'use client';

import { useState } from 'react';
import { googleConsentScopes } from '@/lib/integrationConsent';
import { GOOGLE_DRIVE_PROVIDER } from '@/lib/googleOAuthScopes';

type Decision = 'skip' | 'task_only' | 'always_allow';

/** Shows the requested OAuth grant, not a claim about the user's existing grant. */
export function IntegrationConsentCard({ grant = 'drive', taskId, onDecision }: {
  grant?: 'drive' | 'workspace';
  taskId?: string;
  onDecision?: (decision: Decision | 'cancel') => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const scopes = googleConsentScopes(grant);
  async function decide(decision: Decision) {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/integrations/permissions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: GOOGLE_DRIVE_PROVIDER, taskId, decision }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error === 'task-ownership-unavailable'
          ? 'Task approval is unavailable until task ownership can be verified.'
          : 'Could not save the decision. Please try again.');
      }
      onDecision?.(decision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the decision. Please try again.');
    } finally { setLoading(false); }
  }
  return <section aria-label="Google integration consent" className="rounded-xl border border-zinc-300 p-4">
    <h3 className="font-semibold">Google {grant === 'workspace' ? 'Workspace' : 'Drive'}</h3>
    <p>Requested OAuth access (separate from agent execution approval):</p>
    {(['readWrite', 'readOnly', 'unknown'] as const).map(kind => {
      const entries = scopes.filter(scope => scope.kind === kind);
      return entries.length ? <div key={kind} className="mt-2"><strong>{kind === 'readWrite' ? 'Read and write' : kind === 'readOnly' ? 'Read only' : 'Other scopes'}</strong><ul>{entries.map(entry => <li key={entry.scope}>{entry.label}</li>)}</ul></div> : null;
    })}
    <div className="mt-3 flex flex-wrap gap-2">
      <a href={`/api/connectors/google-drive/connect${grant === 'workspace' ? '?workspace=1' : ''}`}>Authorize Google</a>
      <button type="button" disabled={loading} onClick={() => onDecision?.('cancel')}>Cancel</button>
    </div>
    <p className="mt-3">Agent execution approval</p>
    <p>Policies are stored, but are not yet enforced by the agent.</p>
    {error && <p role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={loading} onClick={() => void decide('skip')}>Skip</button>
      <button type="button" disabled={loading} onClick={() => void decide('task_only')}>This task</button>
      <button type="button" disabled={loading} onClick={() => void decide('always_allow')}>Always allow globally</button>
    </div>
  </section>;
}
