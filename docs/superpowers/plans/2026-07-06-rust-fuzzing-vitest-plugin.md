# vitest-plugin-rust-fuzzing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Vitest fuzz-testing integration (`fuzz()` + `arb`) whose input generation is powered by Rust's `arbitrary` crate via a napi-rs native addon, with corpus-persisted regression replay and byte-level shrinking.

**Architecture:** A napi-rs addon (`crates/fuzz-arbitrary`) exposes `generate(bytes, specsJson) -> valuesJson`, wrapping `arbitrary::Unstructured` around raw bytes to produce primitive values (i32/u8/u32/f64/bool/string/array/option/tuple). The TS layer (`src/`) builds spec objects (`arb.*`), calls the addon, drives corpus replay + N random iterations + byte-buffer shrinking on failure, and registers everything as a normal Vitest `test()` via `fuzz()`.

**Tech Stack:** Rust (`arbitrary`, `napi`, `napi-derive`, `serde`/`serde_json`), TypeScript, Vitest, pnpm, `@napi-rs/cli`.

---

## Task 1: Project tooling scaffold

**Files:**
- Modify: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`

- [ ] **Step 1: Update root `package.json`**

```json
{
  "name": "vitest-plugin-rust-fuzzing",
  "version": "1.0.0",
  "description": "A Vitest fuzz-testing integration backed by Rust's arbitrary crate",
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "license": "ISC",
  "devEngines": {
    "packageManager": {
      "name": "pnpm",
      "version": "^11.9.0",
      "onFail": "download"
    }
  },
  "scripts": {
    "build:native": "pnpm --dir crates/fuzz-arbitrary install && pnpm --dir crates/fuzz-arbitrary run build",
    "build": "pnpm run build:native && tsc -p tsconfig.json",
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 2: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src",
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
```

- [ ] **Step 4: Create `.gitignore`**

```
node_modules/
dist/
target/
*.node
__fuzz_corpus__/
```

Note: `__fuzz_corpus__/` is ignored at the repo-tooling level for now (this plan's own test fixtures manage their temp corpora explicitly); real consumers of the published package will likely want to commit their corpus directories, but that's a decision for the package's README, not this `.gitignore`.

- [ ] **Step 5: Install dependencies and verify**

Run: `pnpm install`
Expected: lockfile created/updated, no errors.

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore pnpm-lock.yaml
git commit -m "chore: scaffold pnpm/typescript/vitest tooling"
```

---

## Task 2: Rust core generation logic (`Spec` + `generate_values`)

**Files:**
- Create: `crates/fuzz-arbitrary/Cargo.toml`
- Create: `crates/fuzz-arbitrary/src/lib.rs`

- [ ] **Step 1: Create the crate directory and `Cargo.toml`**

```bash
mkdir -p crates/fuzz-arbitrary/src
```

```toml
[package]
name = "fuzz-arbitrary"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
arbitrary = "1"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
```

- [ ] **Step 2: Write `src/lib.rs` with the `Spec` enum, a stubbed `generate_value`, and failing tests**

```rust
use arbitrary::{Arbitrary, Unstructured};
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Spec {
    I32,
    U8,
    U32,
    F64,
    Bool,
    String,
    Array { inner: Box<Spec> },
    Option { inner: Box<Spec> },
    Tuple { items: Vec<Spec> },
}

pub fn generate_value(_u: &mut Unstructured, _spec: &Spec) -> arbitrary::Result<Value> {
    unimplemented!("generate_value not yet implemented")
}

pub fn generate_values(bytes: &[u8], specs: &[Spec]) -> arbitrary::Result<Vec<Value>> {
    let mut u = Unstructured::new(bytes);
    specs.iter().map(|spec| generate_value(&mut u, spec)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_bool_from_bytes() {
        let bytes = [1u8];
        let values = generate_values(&bytes, &[Spec::Bool]).unwrap();
        assert_eq!(values, vec![Value::from(true)]);
    }

    #[test]
    fn generates_i32_and_string() {
        let bytes = [0u8; 32];
        let values = generate_values(&bytes, &[Spec::I32, Spec::String]).unwrap();
        assert_eq!(values.len(), 2);
        assert!(values[0].is_number());
        assert!(values[1].is_string());
    }

    #[test]
    fn generates_array_of_bool() {
        let bytes = [1u8; 16];
        let values =
            generate_values(&bytes, &[Spec::Array { inner: Box::new(Spec::Bool) }]).unwrap();
        assert!(values[0].is_array());
    }

    #[test]
    fn generates_option_and_tuple() {
        let bytes = [1u8; 16];
        let values = generate_values(
            &bytes,
            &[
                Spec::Option { inner: Box::new(Spec::U8) },
                Spec::Tuple { items: vec![Spec::Bool, Spec::I32] },
            ],
        )
        .unwrap();
        assert!(values[0].is_null() || values[0].is_number());
        assert!(values[1].is_array());
    }
}
```

- [ ] **Step 3: Run tests to verify they fail (panic on `unimplemented!`)**

Run: `cd crates/fuzz-arbitrary && cargo test`
Expected: FAIL — all 4 tests panic with "generate_value not yet implemented"

- [ ] **Step 4: Implement `generate_value`**

Replace the stub with:

```rust
pub fn generate_value(u: &mut Unstructured, spec: &Spec) -> arbitrary::Result<Value> {
    Ok(match spec {
        Spec::I32 => Value::from(i32::arbitrary(u)?),
        Spec::U8 => Value::from(u8::arbitrary(u)?),
        Spec::U32 => Value::from(u32::arbitrary(u)?),
        Spec::F64 => {
            let f = f64::arbitrary(u)?;
            serde_json::Number::from_f64(if f.is_finite() { f } else { 0.0 })
                .map(Value::Number)
                .unwrap_or(Value::from(0.0))
        }
        Spec::Bool => Value::from(bool::arbitrary(u)?),
        Spec::String => Value::from(String::arbitrary(u)?),
        Spec::Array { inner } => {
            let len = u.arbitrary_len::<u8>()?.min(32);
            let mut items = Vec::with_capacity(len);
            for _ in 0..len {
                items.push(generate_value(u, inner)?);
            }
            Value::from(items)
        }
        Spec::Option { inner } => {
            if bool::arbitrary(u)? {
                generate_value(u, inner)?
            } else {
                Value::Null
            }
        }
        Spec::Tuple { items } => {
            let mut values = Vec::with_capacity(items.len());
            for item in items {
                values.push(generate_value(u, item)?);
            }
            Value::from(values)
        }
    })
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd crates/fuzz-arbitrary && cargo test`
Expected: PASS — 4 passed; 0 failed

- [ ] **Step 6: Commit**

```bash
git add crates/fuzz-arbitrary/Cargo.toml crates/fuzz-arbitrary/src/lib.rs crates/fuzz-arbitrary/Cargo.lock
git commit -m "feat(rust): implement Spec generation over arbitrary::Unstructured"
```

---

## Task 3: napi-rs binding (`generate` exported to Node)

**Files:**
- Modify: `crates/fuzz-arbitrary/Cargo.toml`
- Create: `crates/fuzz-arbitrary/build.rs`
- Create: `crates/fuzz-arbitrary/package.json`
- Modify: `crates/fuzz-arbitrary/src/lib.rs`

- [ ] **Step 1: Add napi dependencies to `Cargo.toml`**

```toml
[package]
name = "fuzz-arbitrary"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib", "rlib"]

[dependencies]
arbitrary = "1"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
napi = { version = "2", default-features = false, features = ["napi4"] }
napi-derive = "2"

[build-dependencies]
napi-build = "2"
```

- [ ] **Step 2: Create `build.rs`**

```rust
fn main() {
    napi_build::setup();
}
```

- [ ] **Step 3: Create `package.json` for the addon**

```json
{
  "name": "fuzz-arbitrary",
  "version": "0.1.0",
  "private": true,
  "main": "index.js",
  "types": "index.d.ts",
  "napi": {
    "name": "fuzz-arbitrary",
    "triples": {
      "defaults": true
    }
  },
  "scripts": {
    "build": "napi build --platform --release"
  },
  "devDependencies": {
    "@napi-rs/cli": "^2.18.0"
  }
}
```

- [ ] **Step 4: Add the `#[napi]` wrapper function to `src/lib.rs`**

Add these lines near the top (after existing `use` statements) and the function at the end of the file (outside the `#[cfg(test)]` module):

```rust
use napi::bindgen_prelude::Buffer;
use napi_derive::napi;
```

```rust
#[napi]
pub fn generate(bytes: Buffer, specs_json: String) -> napi::Result<String> {
    let specs: Vec<Spec> = serde_json::from_str(&specs_json)
        .map_err(|e| napi::Error::from_reason(format!("invalid specs JSON: {e}")))?;
    let values = generate_values(bytes.as_ref(), &specs)
        .map_err(|e| napi::Error::from_reason(format!("arbitrary generation failed: {e}")))?;
    serde_json::to_string(&values)
        .map_err(|e| napi::Error::from_reason(format!("failed to serialize values: {e}")))
}
```

- [ ] **Step 5: Verify the crate still compiles with the napi additions**

Run: `cd crates/fuzz-arbitrary && cargo check`
Expected: compiles with no errors (the existing `cargo test` unit tests are unaffected, since `generate` is a thin new wrapper function).

- [ ] **Step 6: Commit**

```bash
git add crates/fuzz-arbitrary/Cargo.toml crates/fuzz-arbitrary/build.rs crates/fuzz-arbitrary/package.json crates/fuzz-arbitrary/src/lib.rs crates/fuzz-arbitrary/Cargo.lock
git commit -m "feat(rust): expose generate() as a napi binding"
```

---

## Task 4: Build the native addon and bridge it from TypeScript

**Files:**
- Create: `src/native.ts`
- Create: `test/native.test.ts`

- [ ] **Step 1: Build the native addon**

Run: `pnpm run build:native`
Expected: `crates/fuzz-arbitrary/index.js`, `crates/fuzz-arbitrary/index.d.ts`, and a `crates/fuzz-arbitrary/fuzz-arbitrary.<platform>.node` file are created with no errors.

- [ ] **Step 2: Write the failing test for the TS wrapper**

```ts
// test/native.test.ts
import { describe, expect, it } from 'vitest';
import { generate } from '../src/native.js';

describe('native generate()', () => {
  it('generates a bool from a single byte', () => {
    const values = generate(Buffer.from([1]), [{ type: 'bool' }]);
    expect(values).toEqual([true]);
  });

  it('generates i32 and string values', () => {
    const values = generate(Buffer.alloc(32), [{ type: 'i32' }, { type: 'string' }]);
    expect(values).toHaveLength(2);
    expect(typeof values[0]).toBe('number');
    expect(typeof values[1]).toBe('string');
  });
});
```

- [ ] **Step 3: Run the test to verify it fails (module doesn't exist yet)**

Run: `pnpm vitest run test/native.test.ts`
Expected: FAIL with a module-resolution error for `../src/native.js`

- [ ] **Step 4: Write `src/native.ts`**

```ts
import { createRequire } from 'node:module';
import type { ArbSpec } from './arb.js';

const require = createRequire(import.meta.url);

let addon: { generate(bytes: Buffer, specsJson: string): string };
try {
  addon = require('../crates/fuzz-arbitrary/index.js') as typeof addon;
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  throw new Error(
    `vitest-plugin-rust-fuzzing: the Rust addon failed to load — ensure cargo/rustc are ` +
      `installed and that \`pnpm run build:native\` has been run. Original error: ${message}`,
  );
}

export function generate(bytes: Buffer, specs: ArbSpec[]): unknown[] {
  const json = addon.generate(bytes, JSON.stringify(specs));
  return JSON.parse(json) as unknown[];
}
```

This imports a type from `./arb.js`, which doesn't exist yet — create a minimal placeholder so the wrapper compiles:

```ts
// src/arb.ts (placeholder — full implementation in Task 5)
export type ArbSpec = { type: string; [key: string]: unknown };
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm vitest run test/native.test.ts`
Expected: PASS — 2 passed

- [ ] **Step 6: Commit**

```bash
git add src/native.ts src/arb.ts test/native.test.ts
git commit -m "feat: bridge native addon into TypeScript via native.ts"
```

---

## Task 5: `arb.ts` spec builders and type inference

**Files:**
- Modify: `src/arb.ts`
- Create: `test/arb.test.ts`
- Create: `test/arb.test-d.ts`

- [ ] **Step 1: Write the failing runtime test**

```ts
// test/arb.test.ts
import { describe, expect, it } from 'vitest';
import { arb } from '../src/arb.js';

describe('arb', () => {
  it('builds primitive specs', () => {
    expect(arb.i32()).toEqual({ type: 'i32' });
    expect(arb.u8()).toEqual({ type: 'u8' });
    expect(arb.u32()).toEqual({ type: 'u32' });
    expect(arb.f64()).toEqual({ type: 'f64' });
    expect(arb.bool()).toEqual({ type: 'bool' });
    expect(arb.string()).toEqual({ type: 'string' });
  });

  it('builds composite specs', () => {
    expect(arb.array(arb.bool())).toEqual({ type: 'array', inner: { type: 'bool' } });
    expect(arb.option(arb.u8())).toEqual({ type: 'option', inner: { type: 'u8' } });
    expect(arb.tuple(arb.bool(), arb.i32())).toEqual({
      type: 'tuple',
      items: [{ type: 'bool' }, { type: 'i32' }],
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm vitest run test/arb.test.ts`
Expected: FAIL — `arb.u8 is not a function` (only the Task 4 placeholder type exists, no `arb` export yet)

- [ ] **Step 3: Replace `src/arb.ts` with the full implementation**

```ts
export type ArbSpec =
  | { type: 'i32' }
  | { type: 'u8' }
  | { type: 'u32' }
  | { type: 'f64' }
  | { type: 'bool' }
  | { type: 'string' }
  | { type: 'array'; inner: ArbSpec }
  | { type: 'option'; inner: ArbSpec }
  | { type: 'tuple'; items: ArbSpec[] };

export const arb = {
  i32: (): ArbSpec => ({ type: 'i32' }),
  u8: (): ArbSpec => ({ type: 'u8' }),
  u32: (): ArbSpec => ({ type: 'u32' }),
  f64: (): ArbSpec => ({ type: 'f64' }),
  bool: (): ArbSpec => ({ type: 'bool' }),
  string: (): ArbSpec => ({ type: 'string' }),
  array: (inner: ArbSpec): ArbSpec => ({ type: 'array', inner }),
  option: (inner: ArbSpec): ArbSpec => ({ type: 'option', inner }),
  tuple: (...items: ArbSpec[]): ArbSpec => ({ type: 'tuple', items }),
};

type InferValue<S> = S extends { type: 'i32' | 'u8' | 'u32' | 'f64' }
  ? number
  : S extends { type: 'bool' }
    ? boolean
    : S extends { type: 'string' }
      ? string
      : S extends { type: 'array'; inner: infer I }
        ? InferValue<I>[]
        : S extends { type: 'option'; inner: infer I }
          ? InferValue<I> | null
          : S extends { type: 'tuple'; items: infer Items extends ArbSpec[] }
            ? { [K in keyof Items]: InferValue<Items[K]> }
            : never;

export type InferValues<T extends readonly ArbSpec[]> = {
  [K in keyof T]: InferValue<T[K]>;
};
```

- [ ] **Step 4: Run to verify the runtime test passes**

Run: `pnpm vitest run test/arb.test.ts`
Expected: PASS — 2 passed

- [ ] **Step 5: Write a type-level test and verify it via Vitest's typecheck mode**

```ts
// test/arb.test-d.ts
import { expectTypeOf } from 'vitest';
import { arb, type InferValues } from '../src/arb.js';

const specs = [arb.i32(), arb.string(), arb.array(arb.bool())] as const;
type Values = InferValues<typeof specs>;

expectTypeOf<Values>().toEqualTypeOf<[number, string, boolean[]]>();
```

Run: `pnpm exec vitest typecheck`
Expected: PASS — no type errors reported for `arb.test-d.ts`

- [ ] **Step 6: Commit**

```bash
git add src/arb.ts test/arb.test.ts test/arb.test-d.ts
git commit -m "feat: implement arb spec builders with type inference"
```

---

## Task 6: `corpus.ts` — persist and replay failing byte buffers

**Files:**
- Create: `src/corpus.ts`
- Create: `test/corpus.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/corpus.test.ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm vitest run test/corpus.test.ts`
Expected: FAIL — module `../src/corpus.js` not found

- [ ] **Step 3: Write `src/corpus.ts`**

```ts
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function listCorpus(corpusDir: string): Buffer[] {
  if (!existsSync(corpusDir)) return [];
  return readdirSync(corpusDir)
    .filter((f) => f.endsWith('.bin'))
    .map((f) => readFileSync(join(corpusDir, f)));
}

export function saveCorpus(corpusDir: string, bytes: Buffer): string {
  mkdirSync(corpusDir, { recursive: true });
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  const path = join(corpusDir, `${hash}.bin`);
  if (!existsSync(path)) {
    writeFileSync(path, bytes);
  }
  return path;
}

function slug(input: string): string {
  return input
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

export function getCorpusDir(testFilePath: string, testName: string): string {
  return join(
    dirname(testFilePath),
    '__fuzz_corpus__',
    slug(basename(testFilePath)),
    slug(testName),
  );
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm vitest run test/corpus.test.ts`
Expected: PASS — 4 passed

- [ ] **Step 5: Commit**

```bash
git add src/corpus.ts test/corpus.test.ts
git commit -m "feat: persist and replay corpus buffers on disk"
```

---

## Task 7: `shrink.ts` — byte-buffer minimization

**Files:**
- Create: `src/shrink.ts`
- Create: `test/shrink.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/shrink.test.ts
import { describe, expect, it } from 'vitest';
import { shrink } from '../src/shrink.js';

describe('shrink', () => {
  it('minimizes length and byte value against a canned predicate', async () => {
    // Fails whenever the buffer is non-empty and its first byte is >= 5.
    const fails = async (bytes: Buffer) => bytes.length > 0 && bytes[0] >= 5;

    const result = await shrink(Buffer.from([9, 9, 9, 9, 9]), fails);

    expect(result.length).toBe(1);
    expect(result[0]).toBe(5);
  });

  it('respects the max attempts bound', async () => {
    let calls = 0;
    const fails = async () => {
      calls++;
      return true; // always "fails" so it would loop forever without a cap
    };

    await shrink(Buffer.from([1, 2, 3]), fails, 10);

    expect(calls).toBeLessThanOrEqual(10);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm vitest run test/shrink.test.ts`
Expected: FAIL — module `../src/shrink.js` not found

- [ ] **Step 3: Write `src/shrink.ts`**

```ts
export type FailsPredicate = (bytes: Buffer) => Promise<boolean>;

export async function shrink(
  bytes: Buffer,
  fails: FailsPredicate,
  maxAttempts = 1000,
): Promise<Buffer> {
  let current = Buffer.from(bytes);
  let attempts = 0;

  // Binary-search the shortest prefix that still fails.
  let lo = 0;
  let hi = current.length;
  while (lo < hi && attempts < maxAttempts) {
    const mid = Math.floor((lo + hi) / 2);
    attempts++;
    if (mid < hi && (await fails(current.subarray(0, mid)))) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  current = Buffer.from(current.subarray(0, hi));

  // Binary-search each remaining byte down toward 0 while it still fails.
  for (let i = 0; i < current.length && attempts < maxAttempts; i++) {
    let loV = 0;
    let hiV = current[i];
    while (loV < hiV && attempts < maxAttempts) {
      const midV = Math.floor((loV + hiV) / 2);
      attempts++;
      const candidate = Buffer.from(current);
      candidate[i] = midV;
      if (await fails(candidate)) {
        hiV = midV;
      } else {
        loV = midV + 1;
      }
    }
    current[i] = hiV;
  }

  return current;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm vitest run test/shrink.test.ts`
Expected: PASS — 2 passed

- [ ] **Step 5: Commit**

```bash
git add src/shrink.ts test/shrink.test.ts
git commit -m "feat: implement byte-buffer shrinking via binary search"
```

---

## Task 8: `fuzz.ts` — caller detection and the `runFuzz` core loop

**Files:**
- Create: `src/fuzz.ts`
- Create: `test/fuzz.getCallerFile.test.ts`

- [ ] **Step 1: Write the failing test for `getCallerFile`**

```ts
// test/fuzz.getCallerFile.test.ts
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getCallerFile } from '../src/fuzz.js';

describe('getCallerFile', () => {
  it('returns the file that directly called it, with skipFrames=0', () => {
    const result = getCallerFile(0);
    expect(result).toBe(fileURLToPath(import.meta.url));
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm vitest run test/fuzz.getCallerFile.test.ts`
Expected: FAIL — module `../src/fuzz.js` not found

- [ ] **Step 3: Write `src/fuzz.ts`**

```ts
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
  const match = line.match(/\((file:\/\/.*):\d+:\d+\)$/) ?? line.match(/at (file:\/\/.*):\d+:\d+$/);
  if (!match) throw new Error(`getCallerFile: could not parse stack frame: ${line}`);
  return fileURLToPath(match[1]);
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
    await opts.callback(...values);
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

export function fuzz<S extends ArbSpec[]>(
  name: string,
  specs: [...S],
  callback: (...values: InferValues<S>) => void | Promise<void>,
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
        callback: callback as (...values: unknown[]) => void | Promise<void>,
        iterations: options.iterations ?? 100,
        seed: options.seed,
        corpusDir,
      });
    },
    options.timeout,
  );
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm vitest run test/fuzz.getCallerFile.test.ts`
Expected: PASS — 1 passed

If the stack-frame regex doesn't match on your Node version, the test failure will print the actual `err.stack` via the thrown "could not parse stack frame" error — adjust the regex in `getCallerFile` to match the real format and re-run.

- [ ] **Step 5: Commit**

```bash
git add src/fuzz.ts test/fuzz.getCallerFile.test.ts
git commit -m "feat: implement runFuzz core loop and caller-based corpus dir detection"
```

---

## Task 9: Self-fuzzing integration test (failure → shrink → persist → replay)

**Files:**
- Create: `test/fuzz.runFuzz.test.ts`

- [ ] **Step 1: Write the test**

This exercises `runFuzz` directly (not the public `fuzz()` wrapper) against a real, deliberately-buggy function and a temp corpus directory, proving the full loop end to end.

```ts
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
```

Note: `iterations: 0` is used directly against `runFuzz` here to isolate corpus replay — the `iterations <= 0` guard in Task 8 lives in the public `fuzz()` wrapper, not in `runFuzz` itself, so this is valid.

- [ ] **Step 2: Run and verify both tests pass**

Run: `pnpm vitest run test/fuzz.runFuzz.test.ts`
Expected: PASS — 2 passed

If the first test is flaky (500 random i32 iterations with seed 42 not happening to hit a value `< -10`), widen `iterations` or adjust `buggyAbs`'s threshold so the bug is easy to hit — the point is determinism given the fixed seed, not the specific threshold.

- [ ] **Step 3: Commit**

```bash
git add test/fuzz.runFuzz.test.ts
git commit -m "test: prove fuzz→shrink→persist→replay loop end to end"
```

---

## Task 10: Public `fuzz()` happy-path example test

**Files:**
- Create: `test/example.fuzz.test.ts`

- [ ] **Step 1: Write a passing example test using the public API**

```ts
// test/example.fuzz.test.ts
import { expect } from 'vitest';
import { arb, fuzz } from '../src/index.js';

fuzz('reversing an array twice is the identity', [arb.array(arb.i32())], (xs) => {
  const arr = xs as number[];
  expect(arr.slice().reverse().reverse()).toEqual(arr);
});

fuzz('addition is commutative', [arb.i32(), arb.i32()], (a, b) => {
  expect((a as number) + (b as number)).toBe((b as number) + (a as number));
});
```

`src/index.js` doesn't exist yet — create it now (this is also needed for Task 11, but is required here to run this test):

```ts
// src/index.ts
export { fuzz } from './fuzz.js';
export type { FuzzOptions } from './fuzz.js';
export { arb } from './arb.js';
export type { ArbSpec, InferValues } from './arb.js';
```

- [ ] **Step 2: Run and verify both fuzz tests pass**

Run: `pnpm vitest run test/example.fuzz.test.ts`
Expected: PASS — 2 passed. No `__fuzz_corpus__` directory should be created next to `test/example.fuzz.test.ts` since neither property ever fails.

Run: `ls test/__fuzz_corpus__ 2>&1 || echo "no corpus dir (expected)"`
Expected: `no corpus dir (expected)`

- [ ] **Step 3: Commit**

```bash
git add src/index.ts test/example.fuzz.test.ts
git commit -m "feat: add src/index.ts public exports and a happy-path fuzz() example test"
```

---

## Task 11: Full suite verification and README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Run the complete test suite**

Run: `pnpm test`
Expected: PASS — all test files (native, arb, corpus, shrink, fuzz.getCallerFile, fuzz.runFuzz, example.fuzz) pass, 0 failed.

- [ ] **Step 2: Run typecheck**

Run: `pnpm run typecheck`
Expected: no type errors.

- [ ] **Step 3: Run the Rust test suite once more for good measure**

Run: `cd crates/fuzz-arbitrary && cargo test`
Expected: PASS — 4 passed.

- [ ] **Step 4: Write `README.md`**

```markdown
# vitest-plugin-rust-fuzzing

A Vitest fuzz-testing integration whose input generation is powered by Rust's
[`arbitrary`](https://docs.rs/arbitrary) crate via a native (napi-rs) addon.

Note: despite the package name, this is a test-authoring utility (in the
spirit of `@fast-check/vitest`) — not a Vite/Vitest config-level plugin.

## Usage

\`\`\`ts
import { fuzz, arb } from 'vitest-plugin-rust-fuzzing';
import { expect } from 'vitest';

fuzz('addition is commutative', [arb.i32(), arb.i32()], (a, b) => {
  expect(a + b).toBe(b + a);
});
\`\`\`

Failing inputs are shrunk and saved next to your test file under
\`__fuzz_corpus__/\`, and are replayed (and must keep passing) on every
subsequent run.

## Scope (v1)

- Primitive arbitraries only: \`i32\`, \`u8\`, \`u32\`, \`f64\`, \`bool\`,
  \`string\`, \`array\`, \`option\`, \`tuple\`.
- Native addon built for the host platform at install/build time — no
  prebuilt cross-platform binaries yet.

## Development

\`\`\`bash
pnpm install
pnpm run build:native   # builds the Rust addon
pnpm test               # runs the full suite
\`\`\`
```

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: add README covering usage and v1 scope"
```

---

## Post-plan notes (explicitly deferred, per spec)

- User-defined Rust `#[derive(Arbitrary)]` types generated from JS.
- Prebuilt cross-platform native binaries (optionalDependencies-per-arch).
- Detecting/flagging non-deterministic callbacks.
