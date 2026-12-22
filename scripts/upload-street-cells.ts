// Copies the street cells built by build-street-cells into the production bucket (ADR 0087), with wrangler's login:
//   pnpm osm:upload-street-cells <out-dir>
// Every file under <out-dir>/osm-cells goes to the `cityfil` bucket at the same key; a rebuilt cell replaces the old.
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

import { forEachInLanes } from "@/lib/in-lanes";

const BUCKET = "cityfil";
/** Uploads at once: each is a wrangler process. */
const UPLOADS_IN_FLIGHT = 12;
const ATTEMPTS = 6;
/** Cloudflare refuses for a while past its rate: the first pause, then twice as long each time. */
const RETRY_MS = 10_000;

const run = promisify(execFile);
const out = process.argv[2] && resolve(process.argv[2]);
if (!out) throw new Error("usage: upload-street-cells <out-dir>");

/** Keys already sent, beside the cells: a run after an interruption sends the rest. Building again starts over. */
const sentFile = join(out, "osm-cells", "sent.txt");
const sent = new Set(existsSync(sentFile) ? readFileSync(sentFile, "utf8").split("\n") : []);

const files = (readdirSync(join(out, "osm-cells"), { recursive: true }) as string[])
  .filter((path) => path.endsWith(".bin.gz"))
  .map((path) => join(out, "osm-cells", path))
  .filter((file) => !sent.has(relative(out, file)));

async function upload(file: string): Promise<void> {
  const key = relative(out!, file);
  for (let attempt = 1; ; attempt++) {
    try {
      await run("wrangler", ["r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--remote"]);
      appendFileSync(sentFile, `${key}\n`);
      return;
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${key}: ${(error as Error).message.split("\n")[0]}`);
      await setTimeout(RETRY_MS * 2 ** (attempt - 1));
    }
  }
}

async function main() {
  const started = performance.now();
  let done = 0;
  await forEachInLanes(files, UPLOADS_IN_FLIGHT, async (file) => {
    await upload(file);
    if (++done % 200 === 0) console.log(`${done}/${files.length}`);
  });
  console.log(`${files.length} cells in ${BUCKET} in ${Math.round((performance.now() - started) / 1000)} s`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
