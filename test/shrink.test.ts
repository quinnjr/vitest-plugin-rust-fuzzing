import { describe, expect, it } from 'vitest';
import { shrink } from '../src/shrink.js';

describe('shrink', () => {
  it('minimizes length and byte value against a canned predicate', async () => {
    // Fails whenever the buffer is non-empty and its first byte is >= 5.
    const fails = async (bytes: Buffer) => bytes.length > 0 && bytes[0] >= 5;

    const result = await shrink(Buffer.from([9, 9, 9, 9, 9]), fails);

    expect(result.length).toBe(1);
    expect(result[0]).toBe(5);
  });

  it('respects the max attempts bound', async () => {
    let calls = 0;
    const fails = async () => {
      calls++;
      return true; // always "fails" so it would loop forever without a cap
    };

    const result = await shrink(Buffer.alloc(10_000, 7), fails, 10);

    expect(calls).toBeLessThanOrEqual(10);
    // With only 10 attempts allowed against a 10,000-byte buffer, the length
    // binary search alone can't fully converge, so meaningful shrinking
    // shouldn't have completed (proving the cap actually bit, not that the
    // algorithm just finished early on its own).
    expect(result.length).toBeGreaterThan(0);
  });
});
