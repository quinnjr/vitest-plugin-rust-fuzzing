export type FailsPredicate = (bytes: Buffer) => Promise<boolean>;

export async function shrink(
  bytes: Buffer,
  fails: FailsPredicate,
  maxAttempts = 1000,
): Promise<Buffer> {
  let current = Buffer.from(bytes);
  let attempts = 0;

  // Binary-search the shortest prefix that still fails.
  let lo = 0;
  let hi = current.length;
  while (lo < hi && attempts < maxAttempts) {
    const mid = Math.floor((lo + hi) / 2);
    attempts++;
    if (mid < hi && (await fails(current.subarray(0, mid)))) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  current = Buffer.from(current.subarray(0, hi));

  // Binary-search each remaining byte down toward 0 while it still fails.
  for (let i = 0; i < current.length && attempts < maxAttempts; i++) {
    let loV = 0;
    let hiV = current[i];
    while (loV < hiV && attempts < maxAttempts) {
      const midV = Math.floor((loV + hiV) / 2);
      attempts++;
      const candidate = Buffer.from(current);
      candidate[i] = midV;
      if (await fails(candidate)) {
        hiV = midV;
      } else {
        loV = midV + 1;
      }
    }
    current[i] = hiV;
  }

  return current;
}
