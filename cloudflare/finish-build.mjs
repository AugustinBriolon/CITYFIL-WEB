import { cpSync, writeFileSync } from "node:fs";

// Files the application reads from disk, attached to the Worker by `base_dir` in wrangler.jsonc.
for (const folder of ["content", "src/lib/og/fonts"]) cpSync(folder, `.open-next/files/${folder}`, { recursive: true });

// OpenNext writes every value of the local `.env*` files into the Worker's code. Secrets belong to the Worker's own
// settings, and a missing one must fail rather than fall back to a developer's value.
const modes = ["production", "development", "test"];
writeFileSync(".open-next/cloudflare/next-env.mjs", modes.map((mode) => `export const ${mode} = {};\n`).join(""));
