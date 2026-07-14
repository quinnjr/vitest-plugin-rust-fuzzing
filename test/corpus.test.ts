import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getCorpusDir, listCorpus, saveCorpus } from '../src/corpus.js';

describe('corpus', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fuzz-corpus-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns an empty list for a directory that does not exist yet', () => {
    expect(listCorpus(join(dir, 'missing'))).toEqual([]);
  });

  it('saves and lists a buffer', () => {
    const path = saveCorpus(dir, Buffer.from([1, 2, 3]));
    expect(path).toMatch(/\.bin$/);
    const saved = listCorpus(dir);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(Buffer.from([1, 2, 3]));
  });

  it('is idempotent for identical buffers', () => {
    saveCorpus(dir, Buffer.from([9, 9, 9]));
    saveCorpus(dir, Buffer.from([9, 9, 9]));
    expect(listCorpus(dir)).toHaveLength(1);
  });

  it('derives a corpus directory from a test file path and test name', () => {
    const result = getCorpusDir('/repo/src/thing.test.ts', 'my cool test!');
    expect(result).toBe('/repo/src/__fuzz_corpus__/thing-test-ts/my-cool-test');
  });
});
