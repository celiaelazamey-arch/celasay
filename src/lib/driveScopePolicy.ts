import { GOOGLE_DRIVE_METADATA_SCOPE, GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';

/**
 * Policy for the scopes stored on a Google Drive connector row
 * (`user_connectors.scope`, space-separated, exactly as Google returns them).
 *
 * Why this exists: the route displayed `record.scope` but never enforced it.
 * A grant that only carried `drive.file` could still run the semantic index
 * action, which lists the workspace folder as metadata. The gate is fail-closed:
 * only the literal `drive.metadata.readonly` URI authorises metadata reads.
 * The broader `https://www.googleapis.com/auth/drive` scope is NOT accepted —
 * widening beyond metadata is an owner decision, not an implicit upgrade here.
 *
 * Pure functions on purpose: no `process.env`, no I/O, no dependency on the
 * workspace-scope module (`googleWorkspaceConnector.ts`).
 */

/** Splits the stored scope string on any whitespace run; non-strings yield an empty set. */
export function splitGrantedScopes(scope: string): Set<string> {
  return new Set(
    String(scope ?? '')
      .split(/\s+/)
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

export type DriveScopeMode = 'metadata' | 'file-only' | 'none';

/**
 * `'metadata'` only when `drive.metadata.readonly` was actually granted;
 * `'file-only'` when `drive.file` alone is present; `'none'` otherwise.
 */
export function driveScopeMode(scope: string): DriveScopeMode {
  const granted = splitGrantedScopes(scope);
  if (granted.has(GOOGLE_DRIVE_METADATA_SCOPE)) return 'metadata';
  if (granted.has(GOOGLE_DRIVE_SCOPE)) return 'file-only';
  return 'none';
}

/** Explicit authorisation for a metadata read; the default key denies. */
export function allowsDriveMetadataRead(scope: string): boolean {
  return driveScopeMode(scope) === 'metadata';
}

/** True when the stored grant lacks the metadata scope (one reconnect is required). */
export function driveMetadataRequired(scope: string): boolean {
  return !allowsDriveMetadataRead(scope);
}
