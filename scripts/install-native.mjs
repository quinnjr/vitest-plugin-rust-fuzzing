#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, createWriteStream } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const nativeDir = join(rootDir, 'crates', 'fuzz-arbitrary');

function platformAsset() {
  const { platform, arch } = process;
  if (platform === 'linux' && arch === 'x64') return 'fuzz-arbitrary.linux-x64-gnu.node';
  if (platform === 'linux' && arch === 'arm64') return 'fuzz-arbitrary.linux-arm64-gnu.node';
  if (platform === 'darwin' && arch === 'x64') return 'fuzz-arbitrary.darwin-x64.node';
  if (platform === 'darwin' && arch === 'arm64') return 'fuzz-arbitrary.darwin-arm64.node';
  if (platform === 'win32' && arch === 'x64') return 'fuzz-arbitrary.win32-x64-msvc.node';
  return null;
}

function readPackageJson() {
  return JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'));
}

function repoSlug(pkg) {
  const url = pkg.repository?.url ?? '';
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/);
  if (!match) return null;
  const [, owner, name] = match;
  return { owner, name };
}

function warnFallback(reason) {
  console.warn(
    `[vitest-plugin-rust-fuzzing] ${reason} ` +
      'Falling back to building from source: run `pnpm run build:native` (requires cargo/rustc).',
  );
}

async function main() {
  // Running inside the package's own source checkout (dev/CI on this repo,
  // not as an installed dependency) — the dev workflow builds from source
  // explicitly via `pnpm run build:native`, so skip the network round trip.
  if (existsSync(join(rootDir, '.git'))) {
    console.log('[vitest-plugin-rust-fuzzing] Source checkout detected, skipping prebuilt addon download.');
    return;
  }

  const asset = platformAsset();
  if (!asset) {
    warnFallback(`No prebuilt native addon is available for ${process.platform}/${process.arch}.`);
    return;
  }

  const destPath = join(nativeDir, asset);
  if (existsSync(destPath)) {
    console.log(`[vitest-plugin-rust-fuzzing] Native addon already present at ${destPath}, skipping download.`);
    return;
  }

  const pkg = readPackageJson();
  const repo = repoSlug(pkg);
  if (!repo) {
    warnFallback('Could not determine the GitHub repository from package.json.');
    return;
  }

  const downloadUrl = `https://github.com/${repo.owner}/${repo.name}/releases/download/v${pkg.version}/${asset}`;
  console.log(`[vitest-plugin-rust-fuzzing] Downloading prebuilt native addon from ${downloadUrl}`);

  let response;
  try {
    response = await fetch(downloadUrl);
  } catch (err) {
    warnFallback(`Failed to download prebuilt addon (${err.message}).`);
    return;
  }

  if (!response.ok || !response.body) {
    warnFallback(`No prebuilt addon found for this version/platform (HTTP ${response.status} for ${downloadUrl}).`);
    return;
  }

  mkdirSync(nativeDir, { recursive: true });
  const tmpPath = `${destPath}.download`;
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(tmpPath));
    // Rename only after a fully successful download, so a partial file never
    // masquerades as a valid addon on a later run.
    renameSync(tmpPath, destPath);
    console.log(`[vitest-plugin-rust-fuzzing] Installed prebuilt native addon at ${destPath}`);
  } catch (err) {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
    warnFallback(`Failed to save prebuilt addon (${err.message}).`);
  }
}

await main();
