import { visitorUrl } from "@/lib/hosts/visitor-url";
import { MAX_CSP_REPORT_BYTES, readCspViolation } from "@/server/csp-report";

/**
 * Where browsers report what the content security policy refused, or would refuse while it is report-only.
 * Open to anyone by nature, so it only writes one short log line and never touches the database.
 */
export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (text.length <= MAX_CSP_REPORT_BYTES) {
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: not a report.
    }
    const violation = readCspViolation(body, [visitorUrl(request).host]);
    if (violation) console.warn(JSON.stringify({ csp: violation }));
  }
  return new Response(null, { status: 204 });
}
