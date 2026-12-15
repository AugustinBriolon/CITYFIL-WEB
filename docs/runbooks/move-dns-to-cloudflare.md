# Move the DNS of cityfil.run to Cloudflare

The site stays on Vercel and the mail at Infomaniak: only who answers for the name changes. Needed because a Worker can
only take a name whose DNS is on Cloudflare, and Strava only accepts cityfil.run ([ADR 0072](../adr/0072-run-the-application-in-two-durable-objects.md)).

Allow three days, nearly all of it waiting. Nothing is cut off if the order is kept.

**DNSSEC is on. Changing the name servers while it is makes the whole domain, site and mail, unreachable for up to two
days.** Step 3 comes before step 4, with the wait in between.

## 1. Complete the zone, at Infomaniak

`cityfil.run.zone` was read from outside, by asking for likely names: a record with an unusual name is not in it.

1. Manager → Domains → cityfil.run → DNS zone. Compare every line with the file.
2. Find the mail signing key: a TXT record named `<something>._domainkey`, whose value has `v=DKIM1` or `p=`. Keep its
   name and its whole value. Mail is refused by default (`p=reject`) when neither SPF nor this key vouches for it, so
   forwarded mail depends on it.

Any line that is not in the file goes into Cloudflare by hand in step 2.

## 2. Prepare the zone, at Cloudflare

1. Domains → Onboard a domain → `cityfil.run` → Free. **Do not change the name servers yet**, whatever the page says.
2. Delete the records Cloudflare found by itself, then DNS → Records → Import and Export → import `cityfil.run.zone`
   with **Proxy imported DNS records unticked**.
3. Add the signing key: type TXT, the name as at Infomaniak, the whole value.
4. Check that every line says **DNS only** (grey cloud) and count them: 12 from the file, plus the key, plus your own.
5. Note the two name servers Cloudflare gives.

## 3. Turn DNSSEC off, at Infomaniak, and wait

1. Manager → Domains → cityfil.run → dashboard → DNSSEC → off.
2. Wait until this prints nothing at all, then **48 hours more**. "Timed out" is not nothing: the network blocked the
   question, ask again from another one.

   ```bash
   dig +short DS cityfil.run
   ```

## 4. Change the name servers, at Infomaniak

1. Manager → Domains → cityfil.run → DNS servers → change → custom name servers → Cloudflare's two, exactly as given.
2. Leave the zone at Infomaniak as it is: it goes on answering during the change, and it is the way back.

It takes from an hour to two days. Cloudflare writes when the domain is active.

## 5. Check

```bash
dig +short NS cityfil.run     # Cloudflare's two
dig +short A cityfil.run      # 216.150.1.1
dig +short MX cityfil.run     # 5 mta-gw.infomaniak.ch.
```

Then: <https://cityfil.run>, <https://app.cityfil.run/login>, one mail received, and one sent to a Gmail address whose
"Show original" says SPF, DKIM and DMARC **PASS**.

Once all is well, DNSSEC can come back: Cloudflare → DNS → Settings → DNSSEC, then its values at Infomaniak.

## Way back

Before step 4, nothing to undo but DNSSEC, which Infomaniak turns on again. After it, put `ns11.infomaniak.ch` and
`ns12.infomaniak.ch` back, with DNSSEC still off everywhere.

## Sources

- https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/, https://developers.cloudflare.com/dns/dnssec/
- https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/
- https://faq.infomaniak.com/2208 (DNSSEC), https://faq.infomaniak.com/1798 (name servers), https://faq.infomaniak.com/1619 (DKIM with Cloudflare)
