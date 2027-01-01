"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { parseProfileVisibility, type ProfileVisibility } from "@/lib/conquest/visibility";
import { getServices } from "@/server/services";
import { getCurrentUser } from "@/server/session";

export type SetVisibilityResult =
  { status: "success"; visibility: ProfileVisibility } | { status: "error"; message: string };

export async function setProfileVisibility(visibility: ProfileVisibility): Promise<SetVisibilityResult> {
  const parsed = parseProfileVisibility(visibility);
  if (!parsed) return { status: "error", message: "Invalid visibility." };

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  await getServices().conquest.setVisibility(user.id, parsed, true);
  refresh();
  return { status: "success", visibility: parsed };
}
