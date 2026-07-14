import { createRequire } from 'node:module';
import type { ArbSpec } from './arb.js';

const require = createRequire(import.meta.url);

function platformAsset(): string | null {
  const { platform, arch } = process;
  if (platform === 'linux' && arch === 'x64') return 'fuzz-arbitrary.linux-x64-gnu.node';
  if (platform === 'linux' && arch === 'arm64') return 'fuzz-arbitrary.linux-arm64-gnu.node';
  if (platform === 'darwin' && arch === 'x64') return 'fuzz-arbitrary.darwin-x64.node';
  if (platform === 'darwin' && arch === 'arm64') return 'fuzz-arbitrary.darwin-arm64.node';
  if (platform === 'win32' && arch === 'x64') return 'fuzz-arbitrary.win32-x64-msvc.node';
  return null;
}

type Addon = { generate(bytes: Buffer, specsJson: string): string };

let addon: Addon;
try {
  const asset = platformAsset();
  if (!asset) {
    throw new Error(`no prebuilt native addon is available for ${process.platform}/${process.arch}`);
  }
  addon = require(`../crates/fuzz-arbitrary/${asset}`) as Addon;
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  throw new Error(
    `vitest-plugin-rust-fuzzing: the Rust addon failed to load — ensure cargo/rustc are ` +
      `installed and that \`pnpm run build:native\` has been run (or that the postinstall ` +
      `prebuilt-binary download succeeded). Original error: ${message}`,
  );
}

export function generate(bytes: Buffer, specs: ArbSpec[]): unknown[] {
  const json = addon.generate(bytes, JSON.stringify(specs));
  return JSON.parse(json) as unknown[];
}
