/**
 * Runs `task` on every item, at most `lanes` at once, starting them in order. Waits for every started task, then
 * rejects with the first failure if there was one; no item is started after a failure.
 */
export async function forEachInLanes<T>(
  items: readonly T[],
  lanes: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | null = null;
  const lane = async () => {
    while (!failure && next < items.length) {
      const item = items[next++]!;
      try {
        await task(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, items.length) }, lane));
  if (failure) throw (failure as { error: unknown }).error;
}

/** Lets at most `size` calls run at once; the others wait their turn, first come first served. */
export function createGate(size: number) {
  let open = size;
  const waiting: Array<() => void> = [];
  return async function through<T>(run: () => Promise<T>): Promise<T> {
    if (open > 0) open -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await run();
    } finally {
      const turn = waiting.shift();
      if (turn) turn();
      else open += 1;
    }
  };
}
