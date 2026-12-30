// Auth.js redirects to the sign-in page with an `error` code when OAuth fails. Strava's own reason is not in it, so
// every failure but a refusal also names the likely one: the number of athletes Strava lets an application connect.
const MESSAGES: Record<string, string> = {
  AccessDenied: "Strava access was declined. Cityfil needs read access to your activities.",
};

const FALLBACK_MESSAGE =
  "We couldn't connect to Strava. Please try again. Strava also limits how many runners can connect to Cityfil: if you are new here, every place may be taken.";

export function getSignInErrorMessage(errorCode: string | string[] | undefined): string | null {
  if (!errorCode) return null;
  const code = Array.isArray(errorCode) ? errorCode[0] : errorCode;
  return (code && MESSAGES[code]) ?? FALLBACK_MESSAGE;
}
