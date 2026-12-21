import { describe, expect, it } from 'vitest';
import {
  allowsDriveMetadataRead,
  driveMetadataRequired,
  driveScopeMode,
  splitGrantedScopes,
} from '@/lib/driveScopePolicy';
import { GOOGLE_DRIVE_METADATA_SCOPE, GOOGLE_DRIVE_SCOPE } from '@/lib/googleDriveConnector';

describe('Drive metadata scope policy (fail-closed)', () => {
  it('reports metadata mode for a grant carrying drive.metadata.readonly, with or without drive.file', () => {
    expect(driveScopeMode(`${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}`)).toBe('metadata');
    expect(driveScopeMode(GOOGLE_DRIVE_METADATA_SCOPE)).toBe('metadata');
  });

  it('reports file-only for drive.file alone and none for empty, whitespace, or unrelated scopes', () => {
    expect(driveScopeMode(GOOGLE_DRIVE_SCOPE)).toBe('file-only');
    expect(driveScopeMode('')).toBe('none');
    expect(driveScopeMode('   \n\t ')).toBe('none');
    expect(driveScopeMode('read:user user:email')).toBe('none');
  });

  it('splits the stored scope on any whitespace run and ignores duplicates and unknown tokens', () => {
    expect([...splitGrantedScopes(' a  b\nb\tc ')].sort()).toEqual(['a', 'b', 'c']);
    expect(splitGrantedScopes('').size).toBe(0);
  });

  it('fails closed: short names, prefixes, suffixes and case variants of the metadata scope are not accepted', () => {
    const variants = [
      'drive.metadata.readonly',
      ` ${GOOGLE_DRIVE_METADATA_SCOPE}x`,
      `prefix-${GOOGLE_DRIVE_METADATA_SCOPE}`,
      GOOGLE_DRIVE_METADATA_SCOPE.toUpperCase(),
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/drive.readonly',
    ];
    for (const scope of variants) {
      expect(driveScopeMode(scope), `must reject: ${scope}`).not.toBe('metadata');
    }
  });

  it('allowsDriveMetadataRead is true only in metadata mode', () => {
    expect(allowsDriveMetadataRead(`${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}`)).toBe(true);
    expect(allowsDriveMetadataRead(GOOGLE_DRIVE_SCOPE)).toBe(false);
    expect(allowsDriveMetadataRead('')).toBe(false);
    expect(allowsDriveMetadataRead('https://www.googleapis.com/auth/drive')).toBe(false);
  });

  it('driveMetadataRequired mirrors the absence of the metadata scope', () => {
    expect(driveMetadataRequired(GOOGLE_DRIVE_SCOPE)).toBe(true);
    expect(driveMetadataRequired('')).toBe(true);
    expect(driveMetadataRequired(`${GOOGLE_DRIVE_SCOPE} ${GOOGLE_DRIVE_METADATA_SCOPE}`)).toBe(false);
    expect(driveMetadataRequired(GOOGLE_DRIVE_METADATA_SCOPE)).toBe(false);
  });
});
