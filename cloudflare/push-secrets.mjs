import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { workerSecrets } from "./secrets.mjs";

// Sends one env file's secrets to the three Workers, which all run the application. Prints names, never values.
const [file] = process.argv.slice(2);
if (!file) throw new Error("Usage: pnpm cf:secrets <env file>");
const secrets = workerSecrets(parseEnv(readFileSync(file, "utf8")), () => randomBytes(24).toString("hex"));
const host = new URL(secrets.DATABASE_URL).hostname;
if (["localhost", "127.0.0.1"].includes(host)) throw new Error(`${file} points at a local database`);
console.log(`${Object.keys(secrets).sort().join(", ")}\ndatabase: ${host}`);

for (const config of ["wrangler.jsonc", "wrangler.plans.jsonc", "wrangler.jobs.jsonc"]) {
  const { status } = spawnSync("pnpm", ["exec", "wrangler", "secret", "bulk", "--config", `cloudflare/${config}`], {
    input: JSON.stringify(secrets),
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (status !== 0) throw new Error(`Secrets not sent for ${config}`);
}
