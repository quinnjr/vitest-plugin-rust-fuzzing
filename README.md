# vitest-plugin-rust-fuzzing

A Vitest fuzz-testing integration whose input generation is powered by Rust's
[`arbitrary`](https://docs.rs/arbitrary) crate via a native (napi-rs) addon.

Note: despite the package name, this is a test-authoring utility (in the
spirit of `@fast-check/vitest`) — not a Vite/Vitest config-level plugin.

## Usage

```ts
import { fuzz, arb } from 'vitest-plugin-rust-fuzzing';
import { expect } from 'vitest';

fuzz('addition is commutative', [arb.i32(), arb.i32()], (a, b) => {
  expect(a + b).toBe(b + a);
});
```

Failing inputs are shrunk and saved next to your test file under
`__fuzz_corpus__/`, and are replayed (and must keep passing) on every
subsequent run.

## Installation

On `npm install`/`pnpm install`, a `postinstall` script downloads the
prebuilt native addon for your platform from the matching GitHub Release
(built by `.github/workflows/release.yml` for linux-x64/arm64, macOS
x64/arm64, and Windows x64). If no prebuilt binary is available for your
platform, or the download fails, install still succeeds — it just prints a
warning and falls back to building from source:

```bash
pnpm run build:native   # requires a Rust toolchain (cargo/rustc)
```

## Scope (v1)

- Primitive arbitraries only: `i32`, `u8`, `u32`, `f64`, `bool`,
  `string`, `array`, `option`, `tuple`.

## Development

```bash
pnpm install
pnpm run build:native   # builds the Rust addon
pnpm test               # runs the full suite
```
