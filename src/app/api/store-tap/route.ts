import { readStoreTap } from "@/lib/store-tap";
import { getServerEnv } from "@/server/env";
import { clientAddress, reviewClientKey } from "@/server/mobile/review-access";
import { getServices } from "@/server/services";

/**
 * Counts a tap on the App Store button (ADR 0061). Open to anyone by nature, so it accepts only a page and a
 * language from closed lists, is capped per caller, and always answers the same: the visitor is already leaving.
 */
export async function POST(request: Request) {
  const tap = readStoreTap(await request.text().catch(() => ""));
  if (tap) {
    const { consumeUsage, storeTaps } = getServices();
    const caller = `ip:${reviewClientKey(clientAddress(request), getServerEnv().AUTH_SECRET)}`;
    if ((await consumeUsage(caller, "storeTap")).ok) {
      await storeTaps.count(tap, new Date()).catch((error: unknown) => console.warn("Store tap not counted", error));
    }
  }
  return new Response(null, { status: 204 });
}
