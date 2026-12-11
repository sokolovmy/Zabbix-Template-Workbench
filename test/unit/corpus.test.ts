import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSupportedVersion } from '../../src/core/versions';

const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const VERSIONS = ['6.0', '7.0', '7.4', '8.0', '8.2'];
const MUTATIONS = ['no-version', 'extra-tag', 'bad-const', 'bad-type'];

interface Expected {
  ok: boolean;
  error?: string;
}

function fixtures(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yaml')) : [];
}

function loadExpected(fixtureFile: string): Expected {
  const path = fixtureFile + '.expected.json';
  expect(existsSync(path), `missing ${path}`).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as Expected;
}

describe('corpus (test/fixtures/corpus)', () => {
  it('versions are supported', () => {
    for (const version of VERSIONS) {
      expect(isSupportedVersion(version), version).toBe(true);
    }
  });

  describe.each(VERSIONS)('%s', (version) => {
    const srcDir = join(CORPUS, version, 'src');
    const mutDir = join(CORPUS, version, 'mut');

    it('has exactly 4 sources', () => {
      expect(fixtures(srcDir).length).toBe(4);
    });

    it('originals pass validation', () => {
      for (const file of fixtures(srcDir)) {
        const result = loadExpected(join(srcDir, file));
        expect(result.ok, file).toBe(true);
      }
    });

    it('mutants fail validation with a non-empty error', () => {
      for (const file of fixtures(mutDir)) {
        const result = loadExpected(join(mutDir, file));
        expect(result.ok, file).toBe(false);
        expect(typeof result.error, file).toBe('string');
        expect((result.error ?? '').length, file).toBeGreaterThan(0);
      }
    });

    it('each source has all 4 mutations with expected files', () => {
      const mutFiles = new Set(fixtures(mutDir));
      for (const file of fixtures(srcDir)) {
        const base = file.slice(0, -'.yaml'.length);
        for (const mutation of MUTATIONS) {
          expect(mutFiles.has(`${base}.${mutation}.yaml`), `${base}.${mutation}.yaml`).toBe(true);
        }
      }
      expect(mutFiles.size).toBe(fixtures(srcDir).length * MUTATIONS.length);
    });
  });
});
