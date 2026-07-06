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
