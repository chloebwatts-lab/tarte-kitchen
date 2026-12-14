-- Menu guide and quiz (Chloe, 14 Dec 2026). Additive only: two new tables.
-- CreateTable
CREATE TABLE "menu_quiz_attempts" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "missed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_quiz_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_guide_photos" (
    "slug" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL DEFAULT '',
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_guide_photos_pkey" PRIMARY KEY ("slug")
);

-- CreateIndex
CREATE INDEX "menu_quiz_attempts_personId_createdAt_idx" ON "menu_quiz_attempts"("personId", "createdAt");

-- CreateIndex
CREATE INDEX "menu_quiz_attempts_createdAt_idx" ON "menu_quiz_attempts"("createdAt");
