import { after } from "next/server";

import { findBinding } from "@/server/hosts/cloudflare";

/** Work for later: an address of the application to request, in the background. */
export type Job = {
  path: string;
  /** Sent as a POST when there is one; a GET otherwise. */
  body?: string;
  /** `site`: as a visitor would, so a page is planned and kept where visitors find it. Default: in the job's own Worker. */
  through?: "site";
};

/** `cloudflare/jobs.mjs`: jobs given the same name run one after the other, others side by side. */
export type JobQueue = { add: (name: string, jobs: Job[]) => Promise<void> };

/** The queue bound to the Worker; undefined on any other host. */
export const findJobQueue = () => findBinding<JobQueue>("JOBS");

/** The pipeline's tick; `cloudflare/jobs.mjs` names its line after it. */
export const PIPELINE_TICK_PATH = "/api/internal/cron/pipeline";

/**
 * Runs the pipeline's tick now instead of at its next schedule, which may be hours away while it rests (ADR 0077):
 * runs a sync brought from Strava's list get their full trace while the runner is still in the app.
 */
export function runPipelineNow() {
  const jobs = findJobQueue();
  if (!jobs) return;
  after(() =>
    jobs
      .add(PIPELINE_TICK_PATH, [{ path: PIPELINE_TICK_PATH }])
      .catch((error: unknown) => console.error("Pipeline tick could not be queued", error)),
  );
}

/** Which delivery of a job this is, from 1. */
export const JOB_ATTEMPT_HEADER = "x-job-attempt";
