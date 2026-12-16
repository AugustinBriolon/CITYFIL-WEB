/**
 * The secrets of an env file the Workers need. A missing `CRON_SECRET` is made up: only the Workers use it, to ask
 * the application for its scheduled jobs.
 *
 * @param {Record<string, string | undefined>} values
 * @param {() => string} makeSecret
 */
export function workerSecrets(values, makeSecret) {
  const kept = Object.fromEntries(Object.entries(values).filter(([, value]) => value));
  return { CRON_SECRET: makeSecret(), ...kept };
}
