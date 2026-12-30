-- Menu quiz levels (Chloe, 30 Dec 2026). Additive only: one new column with
-- a default, so every quiz already kept is level 1 (Beginner).
-- AlterTable
ALTER TABLE "menu_quiz_attempts" ADD COLUMN "level" INTEGER NOT NULL DEFAULT 1;
