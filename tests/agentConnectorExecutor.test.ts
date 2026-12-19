import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/googleDriveConnector', () => ({ getDriveConnectorRecord: vi.fn(), resolveValidDriveAccessToken: vi.fn(), listDriveWorkspaceFiles: vi.fn(), ensureWorkspaceFolder: vi.fn() }));
import { getDriveConnectorRecord, resolveValidDriveAccessToken, listDriveWorkspaceFiles, ensureWorkspaceFolder } from '@/lib/googleDriveConnector';
import { executeListDriveWorkspaceFilesForAgent } from '@/lib/agentConnectorExecutor';

const user = '11111111-1111-4111-8111-111111111111';
const task = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const record = { user_id: user, provider: 'google_drive', account_email: 'user@example.com', scope: '', encrypted_refresh_token: 'encrypted', encrypted_access_token: null, access_token_expires_at: null, drive_folder_id: 'saved-folder', updated_at: '' };
beforeEach(() => { vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example'); });
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('guarded Drive agent executor', () => {
  it.each([false, 'error', 'bad-response'] as const)('fails closed on policy %s before touching connector or token', async state => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      if (state === 'error') throw new Error('db unavailable');
      return Response.json(state === 'bad-response' ? {} : state);
    }));
    expect(await executeListDriveWorkspaceFilesForAgent(user, task)).toMatchObject({ ok: false, code: 'PERMISSION_REQUIRED', taskId: task });
    expect(getDriveConnectorRecord).not.toHaveBeenCalled();
    expect(resolveValidDriveAccessToken).not.toHaveBeenCalled();
    expect(listDriveWorkspaceFiles).not.toHaveBeenCalled();
  });
  it('requires a saved folder and never creates one or resolves a token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(true)));
    vi.mocked(getDriveConnectorRecord).mockResolvedValueOnce({ ...record, drive_folder_id: null });
    expect(await executeListDriveWorkspaceFilesForAgent(user, task)).toMatchObject({ code: 'NO_WORKSPACE_FOLDER' });
    expect(ensureWorkspaceFolder).not.toHaveBeenCalled();
    expect(resolveValidDriveAccessToken).not.toHaveBeenCalled();
  });
  it('lists only the saved folder after permission and connector checks', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(true)); vi.stubGlobal('fetch', fetcher);
    vi.mocked(getDriveConnectorRecord).mockResolvedValue(record);
    vi.mocked(resolveValidDriveAccessToken).mockResolvedValue({ accessToken: 'test-value', record });
    vi.mocked(listDriveWorkspaceFiles).mockResolvedValue([{ id: 'file-1', name: 'doc', mimeType: 'text/plain' }]);
    const result = await executeListDriveWorkspaceFilesForAgent(user, task);
    expect(result).toMatchObject({ ok: true, files: [{ id: 'file-1' }] });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ p_user_id: user, p_task_id: task });
    expect(listDriveWorkspaceFiles).toHaveBeenCalledWith('test-value', 'saved-folder');
    expect(ensureWorkspaceFolder).not.toHaveBeenCalled();
  });
});
