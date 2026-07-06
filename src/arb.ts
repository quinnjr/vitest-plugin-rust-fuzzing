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
  i32: (): ArbSpec => ({ type: 'i32' }),
  u8: (): ArbSpec => ({ type: 'u8' }),
  u32: (): ArbSpec => ({ type: 'u32' }),
  f64: (): ArbSpec => ({ type: 'f64' }),
  bool: (): ArbSpec => ({ type: 'bool' }),
  string: (): ArbSpec => ({ type: 'string' }),
  array: (inner: ArbSpec): ArbSpec => ({ type: 'array', inner }),
  option: (inner: ArbSpec): ArbSpec => ({ type: 'option', inner }),
  tuple: (...items: ArbSpec[]): ArbSpec => ({ type: 'tuple', items }),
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
  [K in keyof T]: InferValue<T[K]>;
};
