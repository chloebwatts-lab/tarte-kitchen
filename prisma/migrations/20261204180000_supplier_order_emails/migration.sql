-- One-stop ordering (4 Dec 2026): the chef submits once and each supplier
-- that takes email gets its own order. Additive only.

ALTER TABLE "Supplier"
  ADD COLUMN "orderCc" TEXT,
  ADD COLUMN "orderCutoff" TEXT,
  ADD COLUMN "cutoffSameDay" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "orderSendMode" TEXT,
  ADD COLUMN "orderBatchAt" TEXT,
  ADD COLUMN "orderVenues" JSONB;

ALTER TABLE "ApprovedSupplierItem" ADD COLUMN "supplierCode" TEXT;

ALTER TABLE "PurchaseOrder" ADD COLUMN "emailCc" TEXT;

CREATE TABLE "OrderPushSub" (
  "id" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "venue" "Venue" NOT NULL,
  "label" TEXT,
  "person" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderPushSub_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrderPushSub_endpoint_key" ON "OrderPushSub"("endpoint");
CREATE INDEX "OrderPushSub_venue_idx" ON "OrderPushSub"("venue");

-- Invoice-priced rows already carry their code in invoiceKey ("code:X").
UPDATE "ApprovedSupplierItem" SET "supplierCode" = substring("invoiceKey" from 6)
  WHERE "priceSource" = 'INVOICE' AND "invoiceKey" LIKE 'code:%' AND "supplierCode" IS NULL;
-- Rows added from Bidfood quote 2167285 carry "Bidfood code N" in notes.
UPDATE "ApprovedSupplierItem" SET "supplierCode" = substring(notes from 'Bidfood code ([0-9]+)')
  WHERE notes ~ 'Bidfood code [0-9]+' AND "supplierCode" IS NULL;

-- Push keys are private: the read-only claude_ask login (Ask Claude) gets
-- only the plain columns, like the cake and GM alert tables.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claude_ask') THEN
    REVOKE SELECT ON public."OrderPushSub" FROM claude_ask;
    GRANT SELECT ("id", "venue", "label", "createdAt") ON public."OrderPushSub" TO claude_ask;
  END IF;
END $$;
