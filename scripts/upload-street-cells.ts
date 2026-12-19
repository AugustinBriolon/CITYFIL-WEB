// Copies the street cells built by build-street-cells into the production bucket (ADR 0087), with wrangler's login:
//   tsx scripts/upload-street-cells.ts <out-dir>
// Every file under <out-dir>/osm-cells goes to the `cityfil` bucket at the same key; a rebuilt cell replaces the old.
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { forEachInLanes } from "@/lib/in-lanes";

const BUCKET = "cityfil";
/** Uploads at once: each is a wrangler process. */
const UPLOADS_IN_FLIGHT = 16;
const ATTEMPTS = 3;

const run = promisify(execFile);
const out = process.argv[2] && resolve(process.argv[2]);
if (!out) throw new Error("usage: upload-street-cells <out-dir>");

const files = (readdirSync(join(out, "osm-cells"), { recursive: true }) as string[])
  .filter((path) => path.endsWith(".bin.gz"))
  .map((path) => join(out, "osm-cells", path));

async function upload(file: string): Promise<void> {
  const key = relative(out!, file);
  for (let attempt = 1; ; attempt++) {
    try {
      await run("pnpm", ["exec", "wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--file", file, "--remote"]);
      return;
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${key}: ${(error as Error).message.split("\n")[0]}`);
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
