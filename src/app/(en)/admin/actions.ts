"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { signOut } from "@/auth";
import { parseRankingStatus, type RankingStatus } from "@/lib/conquest/ranking-status";
import { parseProfileVisibility } from "@/lib/conquest/visibility";
import type { RunSyncActionResult } from "@/lib/runs/run-sync-result";
import { syncRunsNow } from "@/server/runs/sync-runs-now";
import { getServices } from "@/server/services";
import { requireAdmin } from "@/server/session";

export type AdminActionResult = { status: "success"; message: string } | { status: "error"; message: string };

const userIdSchema = z.uuid();

// Server Actions are public endpoints: every one re-checks the admin role and validates its input.
async function authorize(action: string, userId: unknown): Promise<string | null> {
  await requireAdmin();
  const parsed = userIdSchema.safeParse(userId);
  if (!parsed.success) return null;
  // Audit trail in the platform logs; no runner data beyond the internal id.
  console.info(JSON.stringify({ audit: "admin", action, userId: parsed.data, at: new Date().toISOString() }));
  return parsed.data;
}

const INVALID_ACCOUNT: AdminActionResult = { status: "error", message: "Unknown account." };

export async function adminSetVisibility(userId: string, visibility: string): Promise<AdminActionResult> {
  const id = await authorize("set-visibility", userId);
  const parsed = parseProfileVisibility(visibility);
  if (!id || !parsed) return INVALID_ACCOUNT;
  await getServices().users.updateVisibility(id, parsed);
  refresh();
  return { status: "success", message: parsed === "public" ? "Profile is now public" : "Profile is now private" };
}

const RANKING_STATUS_MESSAGE: Record<RankingStatus, string> = {
  ranked: "Back in rankings",
  held: "Held out of rankings",
  excluded: "Excluded from rankings",
};

/** Takes a runner off every board and title, or puts them back. Their runs, coverage and badges are untouched. */
export async function adminSetRankingStatus(userId: string, rankingStatus: string): Promise<AdminActionResult> {
  const id = await authorize("set-ranking-status", userId);
  const parsed = parseRankingStatus(rankingStatus);
  if (!id || !parsed) return INVALID_ACCOUNT;
  await getServices().users.updateRankingStatus(id, parsed, new Date());
  refresh();
  return { status: "success", message: RANKING_STATUS_MESSAGE[parsed] };
}

/** Ends every app and website session of a runner, for a lost phone or a leaked token. Nothing of theirs is deleted. */
export async function adminRevokeSessions(userId: string): Promise<AdminActionResult> {
  const id = await authorize("revoke-sessions", userId);
  if (!id) return INVALID_ACCOUNT;
  await getServices().users.revokeSessions(id, new Date());
  return { status: "success", message: "Signed out of the app and the website everywhere" };
}

export async function adminSyncRuns(userId: string): Promise<RunSyncActionResult> {
  const id = await authorize("sync-runs", userId);
  if (!id) return { status: "error", reason: "unknown", message: INVALID_ACCOUNT.message };
  const result = await syncRunsNow(id);
  refresh();
  return result;
}

export async function adminDeleteAccount(userId: string): Promise<AdminActionResult> {
  const id = await authorize("delete-account", userId);
  if (!id) return INVALID_ACCOUNT;
  // Same path as self-deletion: revoke Strava access first, then cascade every row.
  await getServices().accountDeletion.deleteAccount(id);
  refresh();
  return { status: "success", message: "Account deleted" };
}

const streetReportDecisionSchema = z.enum(["approved", "rejected"]);

export async function adminReviewStreetReport(reportId: string, decision: string): Promise<AdminActionResult> {
  await requireAdmin();
  const id = z.uuid().safeParse(reportId);
  const parsed = streetReportDecisionSchema.safeParse(decision);
  if (!id.success || !parsed.success) return { status: "error", message: "Unknown report." };
  console.info(
    JSON.stringify({ audit: "admin", action: `street-report-${parsed.data}`, reportId: id.data, at: new Date() }),
  );
  if (!(await getServices().streetReports.review(id.data, parsed.data))) {
    return { status: "error", message: "Unknown report." };
  }
  refresh();
  return { status: "success", message: parsed.data === "approved" ? "Street removed for everyone" : "Report rejected" };
}

export async function adminSignOut() {
  await signOut({ redirectTo: "/admin/login" });
}
