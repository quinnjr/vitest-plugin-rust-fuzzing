import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getCallerFile } from '../src/fuzz.js';

function wrapperOneLevelDeep(): string {
  return getCallerFile(1);
}

describe('getCallerFile', () => {
  it('returns the file that directly called it, with skipFrames=0', () => {
    const result = getCallerFile(0);
    expect(result).toBe(fileURLToPath(import.meta.url));
  });

  it('returns the original caller file when called one level deep, with skipFrames=1', () => {
    const result = wrapperOneLevelDeep();
    expect(result).toBe(fileURLToPath(import.meta.url));
  });
});
