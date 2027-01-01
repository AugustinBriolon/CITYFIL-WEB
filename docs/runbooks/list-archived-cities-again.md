# List archived cities again

When to use: once, to ship migration 0040 (ADR 0089, amendment of 25 December 2026). Cities archived before it have no
street count, so the hub, the sitemap, the département pages and the generator leave them out.

It adds one column and fills it. It deletes nothing, and archived streets stay archived.

## Before

Have `.env.prod` and `CRON_SECRET`. Note today's figures, to compare at the end:

```bash
curl -s https://cityfil.run/fr/courir | grep -oE '[0-9  ]+ villes cartographiées' | head -1
curl -s https://cityfil.run/fr/courir/sitemap/villes.xml | grep -o '<loc>' | wc -l
```

## Steps

1. **Backup.** Note the UTC time: Neon can go back to any moment of the last 7 days
   ([restore the database](restore-the-database.md)). In the Neon console, also create a branch from `production`, named
   `before-0040`.
2. **Migration, before the code.** The code reads the new column; the column alone changes nothing for the code already
   deployed. Check first that no other migration waits: `git diff --stat origin/main -- drizzle` must show only 0040.

   ```bash
   pnpm exec tsx --env-file=.env.prod scripts/migrate.ts
   ```

3. **Deploy.** Push to `main`. CI deploys and checks that production serves the new build. Do not archive any city until
   it is done: the old code would archive it without its count.
4. **Backfill, dry run.** Nothing is written without `write=1`.

   ```bash
   export CRON_SECRET=…   # from .env.prod
   backfill() { curl -s -H "authorization: Bearer $CRON_SECRET" \
     "https://app.cityfil.run/api/internal/cron/backfill-archived-street-counts?after=$1$2"; echo; }
   backfill 0
   ```

   It answers `{"write":false,"read":200,"counted":…,"stored":0,"unknown":[…],"next":…}`. `counted` should be close to
   `read`. **Stop if most cities are in `unknown`**: their frozen pages were not found.

5. **Backfill, for real.** Call it with `write=1`, then again with each `next`, until `next` is `null`:

   ```bash
   next=0
   while [ "$next" != "null" ]; do
     answer=$(backfill "$next" "&write=1"); echo "$answer"
     next=$(echo "$answer" | grep -oE '"next":(null|[0-9]+)' | cut -d: -f2)
     [ -n "$next" ] || { echo "stopped: no answer to go on from"; break; }
   done
   ```

   Safe to run again: only empty counts are filled. Cities in `unknown` are untouched and stay unlisted. They have no
   page, no kept page, or a page without a named street.

## Check

- Run the two commands of "Before" again: both figures must be higher.
- `https://cityfil.run/fr/courir/montpellier` answers 200, and its address is in the sitemap.
- `https://cityfil.run/fr/courir/departement/herault-34` answers 200. A département page visited between the deploy and
  the backfill may stay as it was for a day.
- In the database, archived cities still without a count, then archived cities that still hold streets. The first is the
  number of `unknown`, the second is 0:

  ```sql
  SELECT count(*) FROM areas WHERE streets_archived_at IS NOT NULL AND archived_street_count IS NULL;
  SELECT count(DISTINCT area_id) FROM street_segments
  JOIN areas ON osm_relation_id = area_id WHERE streets_archived_at IS NOT NULL;
  ```

- In Search Console, submit `https://cityfil.run/sitemap-index.xml` again.

## Going back

- **Code**: revert the commit and push. The column can stay: the older code does not read it.
- **Counts**: `UPDATE areas SET archived_street_count = NULL;` puts the lists back as they were, within a day.
- **Database**: only if something else was damaged, follow [restore the database](restore-the-database.md) from step 1's time.
- Delete the `before-0040` branch once all is confirmed.
