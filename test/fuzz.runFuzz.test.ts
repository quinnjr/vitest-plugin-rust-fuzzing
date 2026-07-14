// test/fuzz.runFuzz.test.ts
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runFuzz } from '../src/fuzz.js';

// Deliberately buggy: wrong for negative numbers.
function buggyAbs(n: number): number {
  return n < -10 ? n : Math.abs(n);
}

describe('runFuzz', () => {
  let corpusDir: string;

  beforeEach(() => {
    corpusDir = join(mkdtempSync(join(tmpdir(), 'fuzz-run-')), 'corpus');
  });

  afterEach(() => {
    rmSync(corpusDir, { recursive: true, force: true });
  });

  it('fails, shrinks, and persists a corpus file on first run', async () => {
    await expect(
      runFuzz({
        specs: [{ type: 'i32' }],
        callback: (n) => {
          const value = n as number;
          if (buggyAbs(value) < 0) throw new Error(`buggyAbs(${value}) returned negative`);
        },
        iterations: 500,
        seed: 42,
        corpusDir,
      }),
    ).rejects.toThrow(/buggyAbs/);

    expect(readdirSync(corpusDir).filter((f) => f.endsWith('.bin'))).toHaveLength(1);
  });

  it('replays the persisted corpus and fails immediately on a fresh run', async () => {
    // First run: discover and persist the failure.
    await expect(
      runFuzz({
        specs: [{ type: 'i32' }],
        callback: (n) => {
          const value = n as number;
          if (buggyAbs(value) < 0) throw new Error(`buggyAbs(${value}) returned negative`);
        },
        iterations: 500,
        seed: 42,
        corpusDir,
      }),
    ).rejects.toThrow();

    // Second run: 0 fresh iterations — only corpus replay should be able to fail it.
    await expect(
      runFuzz({
        specs: [{ type: 'i32' }],
        callback: (n) => {
          const value = n as number;
          if (buggyAbs(value) < 0) throw new Error(`buggyAbs(${value}) returned negative`);
        },
        iterations: 0,
        corpusDir,
      }),
    ).rejects.toThrow(/buggyAbs/);
  });
});
