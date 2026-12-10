-- Pastry Orders, suggest a change (Shawna, 9 Dec 2026). Additive only: one new table.
-- CreateTable
CREATE TABLE "pastry_suggestions" (
    "id" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "screen" TEXT NOT NULL DEFAULT '',
    "what" TEXT NOT NULL,
    "why" TEXT NOT NULL DEFAULT '',
    "urgency" TEXT NOT NULL DEFAULT 'NICE',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "statusBy" TEXT NOT NULL DEFAULT '',
    "statusAt" TIMESTAMP(3),
    "reply" TEXT NOT NULL DEFAULT '',
    "replyBy" TEXT NOT NULL DEFAULT '',
    "repliedAt" TIMESTAMP(3),
    "photo" TEXT,
    "photoType" TEXT NOT NULL DEFAULT '',
    "photoName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pastry_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pastry_suggestions_status_createdAt_idx" ON "pastry_suggestions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "pastry_suggestions_byId_createdAt_idx" ON "pastry_suggestions"("byId", "createdAt");

