import { getServerEnv } from "@/server/env";
import { withCallBudget } from "@/server/jobs/call-budget";
import { JOB_ATTEMPT_HEADER } from "@/server/jobs/job-queue";
import { openPipelineHop, retryPipelineHop } from "@/server/pipeline/pipeline-hop";
import { executePipelineHop } from "@/server/services/city-pipeline";

/**
 * One pipeline hop, delivered by the Cloudflare job queue (ADR 0073). The signature is the only lock: this address is
 * public. A hop that throws answers 503 with the wait before its next delivery.
 */
export async function POST(request: Request) {
  const message: unknown = await request.json().catch(() => null);
  const hop = openPipelineHop(getServerEnv().AUTH_SECRET, message, Date.now());
  if (!hop) return Response.json({ error: "forbidden" }, { status: 403 });

  try {
    await withCallBudget(() => executePipelineHop(hop));
    return new Response(null, { status: 204 });
  } catch (error) {
    const attempt = Number(request.headers.get(JOB_ATTEMPT_HEADER)) || 1;
    const decision = retryPipelineHop(attempt);
    if ("acknowledge" in decision) {
      console.error(`Pipeline hop given up after ${attempt} deliveries`, error);
      return new Response(null, { status: 204 });
    }
    console.error(`Pipeline hop "${hop.kind}" failed, delivery ${attempt}`, error);
    return new Response(null, { status: 503, headers: { "Retry-After": String(decision.afterSeconds) } });
  }
}
