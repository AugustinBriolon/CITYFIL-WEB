import { NextResponse } from "next/server";

import { routePath } from "@/components/city/route-copy";
import { GENERATOR_PATH } from "@/components/city/city-copy";
import { parseRouteSegment } from "@/lib/cities/city-routes";
import { visitorUrl } from "@/lib/hosts/visitor-url";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9-]{1,120}$/;

/** The generator form's target: sends the visitor to the loop they chose, or back to the form. */
export function GET(request: Request) {
  const url = visitorUrl(request);
  const slug = url.searchParams.get("ville") ?? "";
  const kilometres = parseRouteSegment(`parcours-${url.searchParams.get("distance") ?? ""}-km`);
  const target = SLUG.test(slug) && kilometres ? routePath(slug, kilometres) : GENERATOR_PATH;
  // Only a path of this site, built from validated parts: never an open redirect.
  return NextResponse.redirect(new URL(target, url), 303);
}
