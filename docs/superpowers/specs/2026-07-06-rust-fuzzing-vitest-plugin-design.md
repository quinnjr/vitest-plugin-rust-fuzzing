# vitest-plugin-rust-fuzzing — design

## Purpose

A Vitest test-authoring integration that lets JS/TS test authors write fuzz-style
property tests where structured input generation is powered by Rust's `arbitrary`
crate (via a native napi-rs addon), rather than a JS-native generator like
fast-check. Failing inputs are shrunk and persisted to a per-test corpus so they
are replayed (and must pass) on every subsequent run — this is what distinguishes
it from plain property-based testing.

## Scope (v1)

- Primitive arbitraries only: `i32`, `u8`, `u32`, `f64`, `bool`, `string`,
  `array(inner)`, `option(inner)`, `tuple(...)`. No user-defined Rust
  `#[derive(Arbitrary)]` structs/enums — that's a possible future extension,
  explicitly out of scope now.
- Native addon (napi-rs) built for the host platform at install/build time. No
  prebuilt binary matrix across OS/arch for v1.
- Package manager: **pnpm** throughout (build, test, scripts), matching the
  `devEngines.packageManager` pin already in `package.json`.

## Architecture

### Rust addon (`crates/fuzz-arbitrary`)

A napi-rs crate wrapping the `arbitrary` crate. Exposes one function:

```
generate(bytes: Buffer, specs: Json) -> Json
```

Given a raw byte buffer and a JSON-encoded array of specs (e.g.
`["i32", "string", {"array": "bool"}]`), wraps `bytes` in
`arbitrary::Unstructured` and consumes one value per spec entry in order,
returning the values as a JSON array that napi-rs marshals to native JS values
(numbers/strings/bools/arrays/tuples/nullable).

This is the only place generation logic lives — the JS `arb.*` builders never
generate values themselves, only describe the spec.

### JS package layout

```
vitest-plugin-rust-fuzzing/
  crates/
    fuzz-arbitrary/
      Cargo.toml
      src/lib.rs
  src/
    arb.ts        # arb.i32(), arb.string(), arb.array(), arb.option(), arb.tuple() — build ArbSpec objects
    fuzz.ts        # fuzz() — wraps vitest's test(), drives corpus replay + iterations + shrink loop
    corpus.ts      # read/write/list saved failing byte-buffers (content-hashed .bin files)
    shrink.ts      # byte-buffer minimization (truncate + minimize) given a "still fails?" predicate
    native.ts      # loads the compiled addon, typed wrapper around generate()
    index.ts       # public exports: fuzz, arb
  test/            # the plugin's own vitest tests (unit + a self-fuzzing example)
  package.json     # napi build wired into "build"/"prepare", pnpm scripts
```

### Corpus storage

Corpus lives next to the test file (mirrors cargo-fuzz's per-target `corpus/`
convention), not in a global directory:

```
my.test.ts
__fuzz_corpus__/
  my-test-ts/
    add-is-commutative/
      3f9a2b1c.bin   # raw shrunk byte buffer that reproduced a failure
```

Filenames are the first 8 hex chars of a SHA-256 of the buffer contents, so
re-saving an already-known failure is a no-op (idempotent, no duplicate files).
Directories are created lazily on first failure — nothing is written for tests
that never fail.

### `fuzz()` API

```ts
fuzz(
  name: string,
  specs: ArbSpec[],
  callback: (...values: InferValues<typeof specs>) => void | Promise<void>,
  options?: {
    iterations?: number   // default 100 — random iterations per run, after corpus replay
    seed?: number          // optional deterministic seed for the random iterations
    timeout?: number       // passed through to vitest's test() timeout
  }
): void
```

- Value types are inferred from `specs` (`arb.i32()` → `number`,
  `arb.array(arb.bool())` → `boolean[]`, etc.) so `callback` parameters don't
  need manual type annotations.
- Internally calls Vitest's `test(name, async () => { ... }, options?.timeout)`.
  This is a test-authoring utility (in the spirit of `@fast-check/vitest`), not
  a Vite config-level plugin with transform/build hooks, despite the npm
  package name. The README should describe it as a "Vitest fuzz-testing
  integration" so usage expectations match what actually ships.

### Run sequence inside `fuzz()`

1. **Corpus replay**: read every `.bin` file in
   `__fuzz_corpus__/<test-file>/<test-name>/`, run each through
   `generate()` + the callback. Any failure here fails the test immediately —
   it's a known regression, already shrunk, no re-shrinking needed.
2. **Random iterations**: run `options.iterations` (default 100) fresh
   iterations. Each draws a random byte buffer (seeded by `options.seed` if
   given, otherwise non-deterministic per run), passes it through `generate()`,
   and calls the callback with the resulting values.
3. **On failure** (callback throws or its returned promise rejects): run the
   shrink loop (see below) against the byte buffer that produced the failure,
   write the shrunk buffer to the corpus directory, then throw a new error
   that includes the original failure message, the generated values, and the
   corpus file path — so Vitest reports a readable failure and the user knows
   where the saved repro lives.

### Shrinking

`arbitrary` has no structural shrinking of its own — it only consumes bytes —
so shrinking operates on the byte buffer:

- Binary-search truncate the buffer length while it still reproduces the
  failure (via `generate()` + callback).
- Then attempt to minimize individual byte values (e.g. decrement towards 0 /
  zero out bytes) while the failure still reproduces.
- Bounded at a max attempt count (e.g. 1000); if the cap is hit, persist the
  smallest buffer found so far rather than looping indefinitely.

## Error handling & edge cases

- **Addon fails to build/load** (missing Rust toolchain): throw a clear error
  at import time ("Rust addon failed to build — ensure `cargo`/`rustc` are
  installed"), not a raw native-loading stack trace.
- **Async callbacks**: awaited; rejection treated identically to a thrown
  error.
- **Non-deterministic callbacks** (e.g. depending on wall-clock time or
  external state): out of scope — if corpus replay doesn't reproduce the
  original failure, that's an inherent limitation of fuzzing, not something
  this plugin tries to detect or fix.
- **`iterations <= 0`**: invalid; `fuzz()` throws synchronously at call time
  (a config error, not a fuzz-run failure).
- **Corpus directory absent**: fine, created lazily only when a failure needs
  to be persisted.

## Testing strategy (for the plugin itself)

- **Rust unit tests** (`cargo test` in `crates/fuzz-arbitrary`): fixed byte
  buffers + specs → exact expected output values, locking down byte-consumption
  behavior independent of the JS side.
- **JS unit tests** (plain Vitest `test()`, not `fuzz()`):
  - `corpus.ts`: write/read/hash round-trip, idempotent re-save.
  - `shrink.ts`: given a canned "still fails?" predicate, assert it converges
    on a known-minimal buffer, and respects the attempt cap.
- **Self-fuzzing integration test**: a real `fuzz()` test against a
  deliberately buggy toy function (e.g. an "add" that's wrong for negative
  numbers). Assert: first run fails and writes a corpus file; second run
  replays that corpus file and fails immediately, without needing new random
  iterations to rediscover the bug. This proves the full loop — generate → run
  → shrink → persist → replay — actually works end to end.

## Explicitly out of scope (v1)

- User-defined Rust `#[derive(Arbitrary)]` types generated from JS.
- Prebuilt cross-platform native binaries (optionalDependencies-per-arch).
- Structural (non-byte-level) shrinking.
- Detecting/flagging non-deterministic callbacks.
