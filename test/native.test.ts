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
