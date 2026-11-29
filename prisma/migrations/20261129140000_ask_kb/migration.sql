-- Ask me anything (Georgia, 29 Nov 2026). Additive only: one new table.
CREATE TABLE "ask_kb" (
    "id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "built" TEXT NOT NULL DEFAULT '',
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "uploadedBy" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ask_kb_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ask_kb_createdAt_idx" ON "ask_kb"("createdAt");
