import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getCallerFile } from '../src/fuzz.js';

describe('getCallerFile', () => {
  it('returns the file that directly called it, with skipFrames=0', () => {
    const result = getCallerFile(0);
    expect(result).toBe(fileURLToPath(import.meta.url));
  });
});
