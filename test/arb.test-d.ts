import { expectTypeOf } from 'vitest';
import { arb, type InferValues } from '../src/arb.js';

const specs = [arb.i32(), arb.string(), arb.array(arb.bool())] as const;
type Values = InferValues<typeof specs>;

expectTypeOf<Values>().toEqualTypeOf<[number, string, boolean[]]>();
