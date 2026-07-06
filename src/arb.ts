export type ArbSpec =
  | { type: 'i32' }
  | { type: 'u8' }
  | { type: 'u32' }
  | { type: 'f64' }
  | { type: 'bool' }
  | { type: 'string' }
  | { type: 'array'; inner: ArbSpec }
  | { type: 'option'; inner: ArbSpec }
  | { type: 'tuple'; items: ArbSpec[] };

export const arb = {
  i32: () => ({ type: 'i32' as const }),
  u8: () => ({ type: 'u8' as const }),
  u32: () => ({ type: 'u32' as const }),
  f64: () => ({ type: 'f64' as const }),
  bool: () => ({ type: 'bool' as const }),
  string: () => ({ type: 'string' as const }),
  array: <I extends ArbSpec>(inner: I) => ({ type: 'array' as const, inner }),
  option: <I extends ArbSpec>(inner: I) => ({ type: 'option' as const, inner }),
  tuple: <Items extends ArbSpec[]>(...items: Items) => ({ type: 'tuple' as const, items }),
};

type InferValue<S> = S extends { type: 'i32' | 'u8' | 'u32' | 'f64' }
  ? number
  : S extends { type: 'bool' }
    ? boolean
    : S extends { type: 'string' }
      ? string
      : S extends { type: 'array'; inner: infer I }
        ? InferValue<I>[]
        : S extends { type: 'option'; inner: infer I }
          ? InferValue<I> | null
          : S extends { type: 'tuple'; items: infer Items extends ArbSpec[] }
            ? { [K in keyof Items]: InferValue<Items[K]> }
            : never;

export type InferValues<T extends readonly ArbSpec[]> = {
  -readonly [K in keyof T]: InferValue<T[K]>;
};
