import { NextResponse } from "next/server";
import { z } from "zod";

import { getServerEnv } from "@/server/env";
import { isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { CODE_VERIFIER_PATTERN, redeemStravaLinkCode } from "@/server/mobile/session-token";
import { addStravaToAccount } from "@/server/mobile/strava-sign-in";
import { toStravaSignInFailure } from "@/server/mobile/strava-sign-in-failure";
import { getServices } from "@/server/services";

const bodySchema = z.object({
  code: z.string().min(1).max(3000),
  codeVerifier: z.string().regex(CODE_VERIFIER_PATTERN),
});

/** Finishes adding Strava to the signed-in account: 204, or 409 when that athlete or this account is already bound. */
export async function POST(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  const code = await redeemStravaLinkCode(parsed.data.code, parsed.data.codeVerifier, getServerEnv().AUTH_SECRET);
  if (!code) return NextResponse.json({ error: "invalid_grant" }, { status: 400 });

  try {
    const outcome = await addStravaToAccount(userOrError.id, code);
    if (outcome === "taken") return NextResponse.json({ error: "strava_account_taken" }, { status: 409 });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error("Adding Strava to an account failed", error);
    return NextResponse.json({ error: toStravaSignInFailure(error) }, { status: 502 });
  }
}

/** Takes Strava and its runs off the account: 204, or 409 when Strava is the only way to sign in to it. */
export async function DELETE(request: Request) {
  const userOrError = await requireMobileUser(request);
  if (isNextResponse(userOrError)) return userOrError;

  const outcome = await getServices().stravaDisconnect.disconnect(userOrError.id);
  if (outcome === "only_sign_in") return NextResponse.json({ error: "only_sign_in" }, { status: 409 });
  return new NextResponse(null, { status: 204 });
}
