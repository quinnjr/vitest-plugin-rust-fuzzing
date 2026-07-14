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
