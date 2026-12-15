import { NextResponse, type NextRequest } from "next/server";

import { hostRedirect } from "@/lib/hosts/host-routing";
import { visitorUrl } from "@/lib/hosts/visitor-url";

/** Splits the landing (bare domain) from the web app (`APP_HOST`); inert while `APP_HOST` is unset. */
export function proxy(request: NextRequest) {
  const target = hostRedirect(visitorUrl(request), process.env.APP_HOST);
  // Temporary: "unknown page, go home" must not stick in browsers once that page exists.
  return target ? NextResponse.redirect(target, 307) : NextResponse.next();
}

export const config = {
  // Pages only: API routes, Next assets and files with an extension never move.
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
