import { NextRequest } from "next/server";

import { handlers } from "@/auth";
import { visitorUrl } from "@/lib/hosts/visitor-url";

// Auth.js names its cookies and checks where it may send the runner back from the request's address, so it must see
// the visitor's, not the container's.
const asVisited = (request: NextRequest) => new NextRequest(visitorUrl(request), request);

export const GET = (request: NextRequest) => handlers.GET(asVisited(request));
export const POST = (request: NextRequest) => handlers.POST(asVisited(request));
