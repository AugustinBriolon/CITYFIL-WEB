/** A job that hangs must not hold the others for ever; the longest real plan took 9 s (ADR 0072). */
const LONGEST_TURN_MS = 60_000;

/**
 * Runs jobs one after the other, in the order they came. Plans started together add up in memory, and their
 * computation counts against one limit.
 */
export function createTurns(longestTurnMs = LONGEST_TURN_MS) {
  let previous = Promise.resolve();

  /**
   * @template T
   * @param {() => Promise<T>} job
   * @returns {Promise<T>}
   */
  return function inTurn(job) {
    const result = previous.then(job);
    previous = previous.then(() => {
      let timer;
      const tooLong = new Promise((resolve) => (timer = setTimeout(resolve, longestTurnMs)));
      const over = result.then(
        () => undefined,
        () => undefined,
      );
      return Promise.race([over, tooLong]).finally(() => clearTimeout(timer));
    });
    return result;
  };
}
