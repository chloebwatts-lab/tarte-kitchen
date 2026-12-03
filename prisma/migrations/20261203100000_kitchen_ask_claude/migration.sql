-- Ask Claude + changes (Shawna, 3 Dec 2026). Additive only: one enum, three new tables.
-- CreateEnum
CREATE TYPE "KitchenRequestStatus" AS ENUM ('ASKED', 'HELD', 'APPROVED', 'DECLINED', 'DONE', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "KitchenChangeRequest" (
    "id" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "screen" TEXT,
    "text" TEXT NOT NULL,
    "status" "KitchenRequestStatus" NOT NULL DEFAULT 'ASKED',
    "claudeNote" TEXT,
    "commit" TEXT,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "doneAt" TIMESTAMP(3),
    "questionId" TEXT,

    CONSTRAINT "KitchenChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenChangeRequestFile" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "dataUrl" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KitchenChangeRequestFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KitchenAskThread" (
    "id" TEXT NOT NULL,
    "askedById" TEXT NOT NULL,
    "askedByName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "messages" JSONB NOT NULL,
    "turns" INTEGER NOT NULL DEFAULT 0,
    "lastAnswer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KitchenAskThread_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KitchenChangeRequest_status_createdAt_idx" ON "KitchenChangeRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "KitchenChangeRequestFile_requestId_idx" ON "KitchenChangeRequestFile"("requestId");

-- CreateIndex
CREATE INDEX "KitchenAskThread_askedById_updatedAt_idx" ON "KitchenAskThread"("askedById", "updatedAt");

-- AddForeignKey
ALTER TABLE "KitchenChangeRequest" ADD CONSTRAINT "KitchenChangeRequest_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "KitchenAskThread"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KitchenChangeRequestFile" ADD CONSTRAINT "KitchenChangeRequestFile_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "KitchenChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

