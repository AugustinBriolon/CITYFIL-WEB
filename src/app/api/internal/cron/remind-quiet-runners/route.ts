import { isCronCall } from "@/server/cron/is-cron-call";
import { getServices } from "@/server/services";

/**
 * At 16:00 and 17:00 UTC (see `cloudflare/wrangler.jobs.jsonc`), one of which is 18:00 in Paris whatever the season:
 * reminds runners who stopped running (ADR 0076). Its own schedule, so the pipeline tick can sleep for hours.
 */
export async function GET(request: Request) {
  if (!isCronCall(request)) return Response.json({ error: "forbidden" }, { status: 403 });

  const reminded = await getServices().quietRunners.remindQuietRunners();
  return Response.json({ reminded });
}
