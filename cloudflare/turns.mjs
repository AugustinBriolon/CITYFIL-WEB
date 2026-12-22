/** A job that hangs must not hold the others for ever; the longest real plan took 9 s (ADR 0072). */
const LONGEST_TURN_MS = 25_000;

const abandoned = () => new DOMException("The visitor left", "AbortError");

/**
 * Runs jobs one at a time. Plans started together add up in memory, and their computation counts against one limit.
 * The lowest `rank` goes first, then the first to come. A job whose `signal` aborts gives its turn back at once:
 * Cloudflare stops a request its visitor left, and what it was waiting for then never settles (ADR 0096).
 */
export function createTurns(longestTurnMs = LONGEST_TURN_MS) {
  /** @type {{ rank: number, start: () => Promise<void> }[]} */
  const waiting = [];
  let isBusy = false;

  async function next() {
    if (isBusy) return;
    const first = waiting.reduce((best, turn) => (best && best.rank <= turn.rank ? best : turn), waiting[0]);
    if (!first) return;
    waiting.splice(waiting.indexOf(first), 1);
    isBusy = true;
    await first.start();
    isBusy = false;
    void next();
  }

  /**
   * @template T
   * @param {() => Promise<T>} job
   * @param {{ rank?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<T>}
   */
  return function inTurn(job, { rank = 0, signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abandoned());
      const turn = {
        rank,
        start: () =>
          new Promise((over) => {
            const timer = setTimeout(over, longestTurnMs);
            const end = () => {
              clearTimeout(timer);
              over(undefined);
            };
            signal?.addEventListener("abort", end, { once: true });
            Promise.resolve().then(job).then(resolve, reject).finally(end);
          }),
      };
      signal?.addEventListener(
        "abort",
        () => {
          const place = waiting.indexOf(turn);
          if (place >= 0) waiting.splice(place, 1);
          reject(abandoned());
        },
        { once: true },
      );
      waiting.push(turn);
      void next();
    });
  };
}
