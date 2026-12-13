import { z } from "zod";

/** Where the website counts a tap on the App Store button (ADR 0061). */
export const STORE_TAP_PATH = "/api/store-tap";

/** The pages that show the button. A closed list, so the open endpoint cannot be made to store free text. */
export const STORE_TAP_SOURCES = [
  "landing",
  "signIn",
  "city",
  "route",
  "routeGenerator",
  "guide",
  "blog",
  "compare",
] as const;
export type StoreTapSource = (typeof STORE_TAP_SOURCES)[number];

export const storeTapSchema = z.object({ source: z.enum(STORE_TAP_SOURCES), locale: z.enum(["en", "fr"]) });
export type StoreTap = z.infer<typeof storeTapSchema>;

/** A valid tap is under 60 bytes; anything much longer is not one. */
export const MAX_STORE_TAP_BYTES = 200;

/** The tap in `text`, or null when it is not one. */
export function readStoreTap(text: string): StoreTap | null {
  if (text.length > MAX_STORE_TAP_BYTES) return null;
  try {
    return storeTapSchema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

/**
 * Tells the server about a tap without delaying the visit to the App Store: a beacon outlives the page it is
 * sent from. Sent as plain text so the browser needs no preflight.
 */
export function reportStoreTap(tap: StoreTap): void {
  navigator.sendBeacon?.(STORE_TAP_PATH, JSON.stringify(tap));
}
