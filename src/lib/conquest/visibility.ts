export type ProfileVisibility = "private" | "public";

export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = "private";

export function parseProfileVisibility(value: unknown): ProfileVisibility | null {
  return value === "public" || value === "private" ? value : null;
}

/**
 * City stats of someone else: the viewer, their rivals on that city, and public profiles.
 * A private Founder still holds the title; strangers just don't see the name.
 */
export function canSeeRunner(input: {
  viewerId: string;
  targetId: string;
  rivalIds: ReadonlySet<string>;
  visibility: ProfileVisibility;
}): boolean {
  if (input.viewerId === input.targetId) return true;
  if (input.rivalIds.has(input.targetId)) return true;
  return input.visibility === "public";
}

/** Stable pair so (A,B) and (B,A) are the same rivalry row. */
export function orderedUserPair(userA: string, userB: string): { userLow: string; userHigh: string } {
  return userA < userB ? { userLow: userA, userHigh: userB } : { userLow: userB, userHigh: userA };
}

/** Which ranking a city opens on: everyone ranked there, or only the viewer's rivals on that city. */
export type RankingScope = "everyone" | "rivals";

export const DEFAULT_RANKING_SCOPE: RankingScope = "everyone";

export function parseRankingScope(value: unknown): RankingScope | null {
  return value === "everyone" || value === "rivals" ? value : null;
}

/** Who is missing from rankings: nobody sees the first, only themselves and their rivals see the second (ADR 0111). */
export type RankingAbsences = {
  /** Left every ranking, or held out of them by an admin. */
  optedOut: ReadonlySet<string>;
  /** Ranked for themselves only: an anonymous profile. */
  anonymous: ReadonlySet<string>;
};

/**
 * Whose rows a viewer's ranking leaves out. An anonymous viewer finds themselves at the place they would hold, which
 * nobody else sees. Without a viewer: what everyone may see, and who may hold a title.
 */
export function hiddenFrom(
  { optedOut, anonymous }: RankingAbsences,
  viewerId?: string,
  rivalIds: Iterable<string> = [],
): Set<string> {
  const hidden = new Set(anonymous);
  if (viewerId !== undefined) hidden.delete(viewerId);
  for (const rivalId of rivalIds) hidden.delete(rivalId);
  for (const userId of optedOut) hidden.add(userId);
  return hidden;
}

/** Rows of runners who appear in a ranking: a hidden runner counts for nobody's rank or title. */
export function withoutHidden<Row extends { userId: string }>(
  rows: readonly Row[],
  hiddenIds: ReadonlySet<string>,
): Row[] {
  return rows.filter((row) => !hiddenIds.has(row.userId));
}
