import { NextResponse } from "next/server";
import { z } from "zod";

import { getServerEnv } from "@/server/env";
import { bearerTokenFromRequest, isNextResponse, requireMobileUser } from "@/server/mobile/request-auth";
import { signMobileSessionToken } from "@/server/mobile/session-token";
import { getServices } from "@/server/services";

const NO_STORE = { "Cache-Control": "no-store" };

const bodySchema = z.object({
  identityToken: z.string().min(1).max(5000),
  authorizationCode: z.string().min(1).max(2000),
  nonce: z.string().min(16).max(200),
  displayName: z.string().trim().max(80).optional(),
});

/**
 * Sign in with Apple. Signed out: opens the runner's account, created on first use, and answers a session.
 * With a session: adds Apple as a second way into that account (204), or 409 when either side already has another.
 */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const { appleSignIn } = getServices();

  if (bearerTokenFromRequest(request)) {
    const userOrError = await requireMobileUser(request);
    if (isNextResponse(userOrError)) return userOrError;
    const outcome = await appleSignIn.link(userOrError.id, parsed.data);
    if (outcome === "linked") return new NextResponse(null, { status: 204, headers: NO_STORE });
    // 400, not 401: the session is fine, and the app signs out on a 401.
    if (outcome === "invalid") return NextResponse.json({ error: "invalid_identity" }, { status: 400 });
    return NextResponse.json({ error: "apple_account_taken" }, { status: 409 });
  }

  const userId = await appleSignIn.signIn(parsed.data);
  if (!userId) return NextResponse.json({ error: "invalid_identity" }, { status: 400 });
  return NextResponse.json(
    { token: await signMobileSessionToken(userId, getServerEnv().AUTH_SECRET) },
    { headers: NO_STORE },
  );
}
