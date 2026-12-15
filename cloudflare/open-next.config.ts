import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

/** Pages and `unstable_cache` values live in R2. No tag cache: nothing in the application revalidates by tag. */
export default defineCloudflareConfig({ incrementalCache: r2IncrementalCache, queue: memoryQueue });
