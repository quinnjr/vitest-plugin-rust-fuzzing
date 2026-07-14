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
