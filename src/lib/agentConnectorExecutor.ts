import { buildHeaders } from '@/app/api/supabase/route';
import { TASK_UUID } from '@/lib/agentTaskStore';
import { GOOGLE_DRIVE_SCOPE } from '@/lib/googleOAuthScopes';
import { DEFAULT_SUPABASE_URL } from '@/lib/supabaseConfig';
import { getDriveConnectorRecord, listDriveWorkspaceFiles, resolveValidDriveAccessToken, type DriveFileSummary } from '@/lib/googleDriveConnector';

export type DriveAgentResult =
  | { ok: true; files: DriveFileSummary[] }
  | { ok: false; code: 'PERMISSION_REQUIRED' | 'CONNECTOR_NOT_CONFIGURED' | 'NO_WORKSPACE_FOLDER' | 'CONNECTOR_ERROR'; provider: 'google_drive'; taskId: string; scopes: string[] };

/** Server-only choke point. No connector lookup, token refresh, or Google call before policy. */
export async function executeListDriveWorkspaceFilesForAgent(userId: string, taskId: string): Promise<DriveAgentResult> {
  const failure = (code: Extract<DriveAgentResult, { ok: false }>['code']): DriveAgentResult => ({
    ok: false, code, provider: 'google_drive', taskId, scopes: [GOOGLE_DRIVE_SCOPE],
  });
  if (!TASK_UUID.test(userId) || !TASK_UUID.test(taskId)) return failure('PERMISSION_REQUIRED');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) return failure('PERMISSION_REQUIRED');
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  try {
    const policy = await fetch(`${base}/rest/v1/rpc/can_run_google_drive_agent_tool`, {
      method: 'POST', headers: buildHeaders(key), body: JSON.stringify({ p_user_id: userId, p_task_id: taskId }),
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!policy.ok || await policy.json() !== true) return failure('PERMISSION_REQUIRED');
  } catch { return failure('PERMISSION_REQUIRED'); }
  try {
    const record = await getDriveConnectorRecord(userId);
    if (!record) return failure('CONNECTOR_NOT_CONFIGURED');
    if (!record.drive_folder_id) return failure('NO_WORKSPACE_FOLDER');
    const resolved = await resolveValidDriveAccessToken(userId);
    if (!resolved) return failure('CONNECTOR_NOT_CONFIGURED');
    // The account or folder may have changed while the token was refreshed.
    if (resolved.record.drive_folder_id !== record.drive_folder_id || resolved.record.account_email !== record.account_email) return failure('CONNECTOR_ERROR');
    const files = await listDriveWorkspaceFiles(resolved.accessToken, record.drive_folder_id);
    return { ok: true, files };
  } catch { return failure('CONNECTOR_ERROR'); }
}
