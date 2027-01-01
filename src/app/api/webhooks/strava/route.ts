import { after, type NextRequest } from "next/server";

import { getServerEnv } from "@/server/env";
import { getServices } from "@/server/services";
import { scheduleCityPipeline } from "@/server/services/city-pipeline";
import { isFromSubscription } from "@/server/services/strava-webhook-service";
import { parseStravaJson, stravaWebhookEventSchema } from "@/server/strava/strava-types";

/** Subscription validation handshake sent once by Strava when the webhook is registered. */
export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const isValid =
    params.get("hub.mode") === "subscribe" &&
    params.get("hub.verify_token") === getServerEnv().STRAVA_WEBHOOK_VERIFY_TOKEN;

  if (!isValid) return Response.json({ error: "Invalid verification request" }, { status: 403 });
  return Response.json({ "hub.challenge": params.get("hub.challenge") });
}

export async function POST(request: NextRequest) {
  // Not request.json(): owner_id / object_id are 64-bit and have no `_str` twin in webhook events.
  const body = await request
    .text()
    .then(parseStravaJson)
    .catch(() => null);
  const parsed = stravaWebhookEventSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Invalid event" }, { status: 400 });

  // Answered like a real event: a different status would tell a stranger when they guessed the subscription id.
  if (!isFromSubscription(parsed.data, getServerEnv().STRAVA_WEBHOOK_SUBSCRIPTION_ID)) {
    // Visible in the logs: forged traffic, or our own variable left behind after the subscription was re-created.
    console.warn("Dropped a Strava webhook event of subscription", parsed.data.subscription_id);
    return new Response(null, { status: 200 });
  }

  // Strava expects an acknowledgement within 2 seconds; processing continues after the response.
  after(async () => {
    try {
      const runnerId = await getServices().stravaWebhook.handleEvent(parsed.data);
      // A run from a watch only arrives here: without this, a city it opens waits for the next sync by hand.
      if (runnerId) scheduleCityPipeline(runnerId);
    } catch (error) {
      console.error("Failed to process Strava webhook event", error);
    }
  });

  return new Response(null, { status: 200 });
}
