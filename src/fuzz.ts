import { randomBytes as cryptoRandomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import type { ArbSpec, InferValues } from './arb.js';
import { getCorpusDir, listCorpus, saveCorpus } from './corpus.js';
import { generate } from './native.js';
import { shrink } from './shrink.js';

export function getCallerFile(skipFrames: number): string {
  const stack = new Error().stack?.split('\n') ?? [];
  // stack[0] = "Error", stack[1] = this function's own frame,
  // stack[2] = the direct caller, stack[2 + skipFrames] = the frame we want.
  const line = stack[2 + skipFrames];
  if (!line) throw new Error('getCallerFile: could not determine caller');
  const match =
    line.match(/\((.+):\d+:\d+\)$/) ?? line.match(/at (.+):\d+:\d+$/);
  if (!match) throw new Error(`getCallerFile: could not parse stack frame: ${line}`);
  const location = match[1];
  return location.startsWith('file://') ? fileURLToPath(location) : location;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBuffer(rand: (() => number) | undefined, length: number): Buffer {
  const bytes = Buffer.alloc(length);
  if (rand) {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(rand() * 256);
  } else {
    cryptoRandomBytes(length).copy(bytes);
  }
  return bytes;
}

export interface RunFuzzOptions {
  specs: ArbSpec[];
  callback: (...values: unknown[]) => void | Promise<void>;
  iterations: number;
  seed?: number;
  corpusDir: string;
  bufferSize?: number;
}

export async function runFuzz(opts: RunFuzzOptions): Promise<void> {
  const bufferSize = opts.bufferSize ?? 256;

  for (const bytes of listCorpus(opts.corpusDir)) {
    const values = generate(bytes, opts.specs);
    try {
      await opts.callback(...values);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`fuzz failed replaying persisted corpus input ${JSON.stringify(values)}: ${message}`);
    }
  }

  const rand = opts.seed !== undefined ? mulberry32(opts.seed) : undefined;

  for (let i = 0; i < opts.iterations; i++) {
    const bytes = randomBuffer(rand, bufferSize);
    try {
      const values = generate(bytes, opts.specs);
      await opts.callback(...values);
    } catch (err) {
      const shrunk = await shrink(bytes, async (candidate) => {
        try {
          const values = generate(candidate, opts.specs);
          await opts.callback(...values);
          return false;
        } catch {
          return true;
        }
      });
      const path = saveCorpus(opts.corpusDir, shrunk);
      const shrunkValues = generate(shrunk, opts.specs);
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(
        `fuzz failed for input ${JSON.stringify(shrunkValues)} (saved to ${path}): ${message}`,
      );
    }
  }
}

export interface FuzzOptions {
  iterations?: number;
  seed?: number;
  timeout?: number;
}

// InferValues<S> is a homomorphic mapped tuple type driven by a recursive
// conditional (InferValue). When S is an unresolved generic type parameter
// (as it is inside this function's own declaration), TypeScript can't always
// prove the result is array-shaped without help, which trips both an
// "excessively deep" instantiation error and "rest parameter must be an
// array type". Routing through this `extends infer V extends readonly
// unknown[]` alias gives the checker the array-shape witness it needs.
type ValuesOf<S extends readonly ArbSpec[]> =
  InferValues<S> extends infer V extends readonly unknown[] ? V : never;

export function fuzz<const S extends readonly ArbSpec[]>(
  name: string,
  specs: [...S],
  callback: (...values: ValuesOf<S>) => void | Promise<void>,
  options: FuzzOptions = {},
): void {
  if (options.iterations !== undefined && options.iterations <= 0) {
    throw new Error(`fuzz(): options.iterations must be > 0, got ${options.iterations}`);
  }
  const corpusDir = getCorpusDir(getCallerFile(1), name);
  test(
    name,
    async () => {
      await runFuzz({
        specs,
        callback: callback as unknown as (...values: unknown[]) => void | Promise<void>,
        iterations: options.iterations ?? 100,
        seed: options.seed,
        corpusDir,
      });
    },
    options.timeout,
  );
}
