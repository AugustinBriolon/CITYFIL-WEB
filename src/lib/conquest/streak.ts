const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** New streets a week must hold to count: a brush with a corner is not a new street. */
export const STREAK_MIN_NEW_METERS = 50;

/** Weeks in a row with a new street, ending at `lastWeek` (the UTC Monday of the last one that counts). */
export type StoredStreak = { weeks: number; lastWeek: string | null };

/** Monday of the week `date` is in, UTC, as "2026-12-21". */
export function weekOf(date: Date): string {
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - daysSinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** `weeks` are Mondays, in any order. */
export function streakOf(weeks: readonly string[]): StoredStreak {
  const latest = [...new Set(weeks)].sort().reverse();
  if (latest.length === 0) return { weeks: 0, lastWeek: null };
  let count = 1;
  while (count < latest.length && Date.parse(latest[count - 1]!) - Date.parse(latest[count]!) === WEEK_MS) count += 1;
  return { weeks: count, lastWeek: latest[0]! };
}

/**
 * The streak as it stands now. A week without a new street yet does not break it until the week is over: `doneThisWeek`
 * tells whether this one still has to be won.
 */
export function currentStreak(stored: StoredStreak, now: Date): { weeks: number; doneThisWeek: boolean } {
  if (!stored.lastWeek) return { weeks: 0, doneThisWeek: false };
  const weeksAgo = Math.round((Date.parse(weekOf(now)) - Date.parse(stored.lastWeek)) / WEEK_MS);
  if (weeksAgo > 1) return { weeks: 0, doneThisWeek: false };
  return { weeks: stored.weeks, doneThisWeek: weeksAgo <= 0 };
}
