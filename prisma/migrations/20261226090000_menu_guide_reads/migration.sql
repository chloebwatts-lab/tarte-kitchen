-- Menu guide reading (Chloe, 26 Dec 2026). Additive only: one new table,
-- one row per person, nothing else touched.
-- CreateTable
CREATE TABLE "menu_guide_reads" (
    "personId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "seen" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_guide_reads_pkey" PRIMARY KEY ("personId")
);
