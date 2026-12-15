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

/** Which delivery of a job this is, from 1. */
export const JOB_ATTEMPT_HEADER = "x-job-attempt";
