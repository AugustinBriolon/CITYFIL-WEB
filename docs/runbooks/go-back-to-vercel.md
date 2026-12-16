# Go back to Vercel

For a failure of Cloudflare itself, not of a deployment (`wrangler rollback` undoes one). Possible while the Vercel
project exists: it is to be deleted about 2026-12-23. Both hosts use the same database and secrets, so nobody is signed
out and nothing is lost.

1. **Names.** Both were removed from Vercel on 2026-12-16: `vercel domains add cityfil.run cityfil`, then
   `vercel domains add app.cityfil.run cityfil`. Vercel may ask for a TXT record to prove ownership.
2. **Traffic, about 5 minutes.** Cloudflare → cityfil.run → DNS: put the A record `cityfil.run` and the CNAME `app` back
   to **DNS only** (grey cloud). Their values still name Vercel.
3. **Schedules.** Two hosts must not run them at once. Set `"crons": []` in `cloudflare/wrangler.jobs.jsonc` and run
   `wrangler deploy --config cloudflare/wrangler.jobs.jsonc`, then put the `crons` of `vercel.json` back (removed by the
   commit "serve cityfil.run and its schedules from cloudflare") and push.
4. **Check** <https://cityfil.run>, <https://app.cityfil.run/login>, and that answers carry `server: Vercel`.

Vercel may answer many requests from one address with a challenge (403): do not poll it to check.
