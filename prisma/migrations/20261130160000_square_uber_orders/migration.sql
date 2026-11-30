-- Uber Eats orders that also reach Square (30 Nov 2026). Additive only: one new table.
CREATE TABLE "SquareUberOrder" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "venue" "Venue" NOT NULL,
    "orderId" TEXT NOT NULL,
    "placedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL,
    "menuIncGst" DECIMAL(12,2) NOT NULL,
    "salesIncGst" DECIMAL(12,2) NOT NULL,
    "paidIncGst" DECIMAL(12,2) NOT NULL,
    "paidExGst" DECIMAL(12,2) NOT NULL,
    "refunds" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquareUberOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SquareUberOrder_venue_date_orderId_key" ON "SquareUberOrder"("venue", "date", "orderId");

CREATE INDEX "SquareUberOrder_date_venue_idx" ON "SquareUberOrder"("date", "venue");
