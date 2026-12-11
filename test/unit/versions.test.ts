import { describe, expect, it } from 'vitest';
import { SUPPORTED_VERSIONS, isSupportedVersion } from '../../src/core/versions';

describe('SUPPORTED_VERSIONS', () => {
  it('contains all 11 versions in ascending order', () => {
    expect(SUPPORTED_VERSIONS).toEqual([
      '5.0',
      '5.2',
      '5.4',
      '6.0',
      '6.2',
      '6.4',
      '7.0',
      '7.2',
      '7.4',
      '8.0',
      '8.2',
    ]);
    expect(SUPPORTED_VERSIONS).toHaveLength(11);
  });

  it('accepts supported versions', () => {
    for (const version of SUPPORTED_VERSIONS) {
      expect(isSupportedVersion(version)).toBe(true);
    }
  });

  it('rejects unknown versions', () => {
    expect(isSupportedVersion('4.4')).toBe(false);
    expect(isSupportedVersion('8.4')).toBe(false);
    expect(isSupportedVersion('')).toBe(false);
    expect(isSupportedVersion('7')).toBe(false);
  });
});
