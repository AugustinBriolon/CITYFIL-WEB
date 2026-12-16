import { previousSeason } from "@/lib/conquest/city-titles";
import { isCronCall } from "@/server/cron/is-cron-call";
import { getServices } from "@/server/services";

export const maxDuration = 300;

/**
 * Just after midnight UTC on the 1st (see `cloudflare/wrangler.jobs.jsonc`): freezes the season board of the month that ended, so a
 * past month is read from the database and never computed again.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const season = previousSeason(new Date());
  const frozen = await getServices().runnerBoard.freezeSeason(season.id);
  return Response.json({ season: season.id, frozen });
}
