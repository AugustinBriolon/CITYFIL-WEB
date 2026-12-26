import { previousSeason } from "@/lib/conquest/city-titles";
import { isCronCall } from "@/server/cron/is-cron-call";
import { getServices } from "@/server/services";

/**
 * Twice a day from the 1st to the 9th (see `cloudflare/wrangler.jobs.jsonc`): writes the month that ended, with the
 * runs synced late, until it is final on the 8th (ADR 0102), then announces the month (ADR 0103). Readers never
 * compute a past month.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const season = previousSeason(new Date());
  const { runnerBoard, monthNotify } = getServices();
  const frozen = await runnerBoard.freezeSeason(season.id);
  const announced = await monthNotify.announceMonth();
  return Response.json({ season: season.id, frozen, announced });
}
