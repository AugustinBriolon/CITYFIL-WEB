// The admin and a runner share one session cookie, so signing in as a runner silently ends the admin session.
// The admin login page says why it was shown instead of looking like the last action's result.
export type AdminSignInReason = "runner" | "expired";

const NOTICES: Record<AdminSignInReason, string> = {
  runner:
    "You signed in as a runner in this browser, which ended the admin session. Nothing was changed. Use a private window for the admin.",
  expired: "Your admin session expired. Nothing was changed.",
};

/** Why a non-admin session was sent to sign in: a runner's session, an expired admin one, or none at all. */
export function adminSignInReason(user: { id: string } | undefined): AdminSignInReason | null {
  if (!user) return null;
  return user.id ? "runner" : "expired";
}

export function adminSignInNotice(reason: string | string[] | undefined): string | null {
  const value = Array.isArray(reason) ? reason[0] : reason;
  return value && Object.hasOwn(NOTICES, value) ? NOTICES[value as AdminSignInReason] : null;
}
