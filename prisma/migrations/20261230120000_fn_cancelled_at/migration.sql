-- When a person cancelled a function. "updatedAt" moves with every later edit, so it cannot say.
ALTER TABLE "fn_function" ADD COLUMN "cancelledAt" TEXT NOT NULL DEFAULT '';
UPDATE "fn_function" SET "cancelledAt" = "updatedAt" WHERE "status" = 'cancelled';
