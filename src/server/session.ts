import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { auth } from "@/auth";
import { adminSignInReason } from "@/lib/admin-sign-in-notice";
import type { User } from "@/server/db/schema";
import { isSessionRevoked } from "@/server/mobile/session-token";
import { getServices } from "@/server/services";

/**
 * Resolves the signed-in user from the session cookie AND the database, so a user deleted after a Strava
 * deauthorization, or signed out everywhere after this cookie was issued (ADR 0060), is treated as signed out.
 */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const user = await getServices().users.findById(userId);
  if (!user || isSessionRevoked(new Date(session.user.signedInAt), user.sessionsValidFrom)) return null;
  return user;
});

export async function requireCurrentUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function isAdminSession(): Promise<boolean> {
  return (await auth())?.user?.role === "admin";
}

/** Every admin page AND server action calls this: the role is re-checked on each request, not just on page load. */
export async function requireAdmin(): Promise<void> {
  const session = await auth();
  if (session?.user?.role === "admin") return;
  const reason = adminSignInReason(session?.user);
  redirect(reason ? `/admin/login?reason=${reason}` : "/admin/login");
}
