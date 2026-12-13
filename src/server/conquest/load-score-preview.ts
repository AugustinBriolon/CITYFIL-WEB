import { unstable_cache } from "next/cache";

import { getServices } from "@/server/services";
import type { ScorePreview } from "@/server/services/conquest-service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Share links are public and each view reads the score up to three times (metadata, page, card image), each one a
 * city ranking. Five minutes keeps a link hammered by a chat preview or a script off the database, while a runner
 * who opts out of rankings or deletes their account leaves the card within minutes.
 */
export const SCORE_PREVIEW_REVALIDATE_SECONDS = 300;

const cachedScorePreview = unstable_cache(
  async (userId: string, areaId: number) => getServices().conquest.previewScore(userId, areaId),
  ["score-preview"],
  { revalidate: SCORE_PREVIEW_REVALIDATE_SECONDS },
);

/** Public share links carry raw path segments: anything malformed is simply "nothing to show". */
export async function loadScorePreview(areaParam: string, userId: string): Promise<ScorePreview | null> {
  const areaId = Number(areaParam);
  if (!Number.isSafeInteger(areaId) || areaId <= 0 || !UUID.test(userId)) return null;
  return cachedScorePreview(userId.toLowerCase(), areaId);
}
