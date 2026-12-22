-- Pastry Orders, pending orders out of the totals (Shawna, 22 Dec 2026).
-- Additive only: three new columns, no data changed. A null "confirmed"
-- reads by source (Squarespace and Manual confirmed, the rest pending).
ALTER TABLE "pastry_orders" ADD COLUMN "confirmed" BOOLEAN;
ALTER TABLE "pastry_orders" ADD COLUMN "confirmedBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "pastry_orders" ADD COLUMN "confirmedAt" TEXT NOT NULL DEFAULT '';

-- Backfill (23 Dec 2026), mirrored and unit tested in backfillConfirmed in
-- src/lib/pastry-orders/shared.ts. A line whose order (or the line itself)
-- the activity log says was "Confirmed" is confirmed at the latest such
-- entry; a paid website order is confirmed at its "Added" entry, or else its
-- last update. Marked confirmedBy 'backfill', so the scan never undoes it.
-- Everything else is left alone: Manual lines count anyway, the rest wait.
UPDATE "pastry_orders" AS p
SET "confirmed" = true, "confirmedBy" = 'backfill', "confirmedAt" = c."at"
FROM (
  SELECT o."id", MAX(l."at") AS "at"
  FROM "pastry_orders" o
  JOIN "pastry_log" l ON l."action" = 'Confirmed' AND l."at" <> '' AND (l."order" = o."order" OR l."order" = o."id")
  GROUP BY o."id"
) AS c
WHERE p."id" = c."id";

UPDATE "pastry_orders" AS p
SET "confirmed" = true, "confirmedBy" = 'backfill', "confirmedAt" = COALESCE(
  (SELECT MAX(l."at") FROM "pastry_log" l WHERE l."action" = 'Added' AND l."at" <> '' AND (l."order" = p."order" OR l."order" = p."id")),
  NULLIF(p."updatedAt", ''),
  to_char(now() AT TIME ZONE 'Australia/Brisbane', 'YYYY-MM-DD"T"HH24:MI:SS') || '+10:00'
)
WHERE p."confirmedAt" = '' AND p."source" = 'Squarespace' AND p."payment" IN ('', 'Paid');
