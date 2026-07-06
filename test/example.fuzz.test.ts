import { expect } from 'vitest';
import { arb, fuzz } from '../src/index.js';

fuzz('reversing an array twice is the identity', [arb.array(arb.i32())], (xs) => {
  expect(xs.slice().reverse().reverse()).toEqual(xs);
});

fuzz('addition is commutative', [arb.i32(), arb.i32()], (a, b) => {
  expect(a + b).toBe(b + a);
});
