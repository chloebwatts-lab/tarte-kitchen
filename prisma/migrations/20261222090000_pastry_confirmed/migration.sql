-- Pastry Orders, pending orders out of the totals (Shawna, 22 Dec 2026).
-- Additive only: three new columns, no data changed. A null "confirmed"
-- reads by source (Squarespace and Manual confirmed, the rest pending).
ALTER TABLE "pastry_orders" ADD COLUMN "confirmed" BOOLEAN;
ALTER TABLE "pastry_orders" ADD COLUMN "confirmedBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "pastry_orders" ADD COLUMN "confirmedAt" TEXT NOT NULL DEFAULT '';
