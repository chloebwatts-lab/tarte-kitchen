-- One-stop ordering made safe to rely on (audit, 10 Dec 2026). Additive,
-- except one index swap on DeptOrderLine that keeps the same guarantee for
-- lines still waiting to go.

-- A supplier is only ever emailed by the app once its cut-off and delivery
-- days are confirmed. Desk days: the weekdays its order desk reads email.
-- Closed dates: days it does not deliver (Christmas closures).
ALTER TABLE "Supplier"
  ADD COLUMN "orderConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "orderDeskDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "orderClosedDates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- What happened to each emailed order: tries, the last error, the Gmail
-- message and thread (to check it really went, and to catch a bounce or a
-- supplier's reply), and whether the kitchen has been told.
ALTER TABLE "PurchaseOrder"
  ADD COLUMN "account" TEXT,
  ADD COLUMN "outlet" TEXT,
  ADD COLUMN "trial" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "emailMessageId" TEXT,
  ADD COLUMN "emailGmailId" TEXT,
  ADD COLUMN "emailThreadId" TEXT,
  ADD COLUMN "emailAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "emailTriedAt" TIMESTAMP(3),
  ADD COLUMN "emailError" TEXT,
  ADD COLUMN "emailAlertedAt" TIMESTAMP(3),
  ADD COLUMN "emailBouncedAt" TIMESTAMP(3),
  ADD COLUMN "replyAt" TIMESTAMP(3),
  ADD COLUMN "replyFrom" TEXT,
  ADD COLUMN "replySnippet" TEXT,
  ADD COLUMN "replyCheckedAt" TIMESTAMP(3);

CREATE INDEX "PurchaseOrder_placedVia_emailSentAt_idx" ON "PurchaseOrder"("placedVia", "emailSentAt");

-- A section can add more after its order has gone: the lines already on an
-- order stay as they are and a new line carries the extra. Still only ONE
-- waiting line per item per request, so two iPads can never double a line.
-- The delivery date a person accepted after being told the email cut-off
-- had passed. Without it a late line is held, never quietly moved on.
ALTER TABLE "DeptOrderLine" ADD COLUMN "lateOkFor" TEXT;

DROP INDEX "DeptOrderLine_requestId_approvedItemId_key";
CREATE INDEX "DeptOrderLine_requestId_approvedItemId_idx" ON "DeptOrderLine"("requestId", "approvedItemId");
CREATE UNIQUE INDEX "DeptOrderLine_open_line_key" ON "DeptOrderLine"("requestId", "approvedItemId") WHERE "orderedAt" IS NULL;
