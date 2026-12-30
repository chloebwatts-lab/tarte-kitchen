-- When a person cancelled a function. Empty on rows cancelled before this: not known, so nothing is taken off by it.
ALTER TABLE "fn_function" ADD COLUMN "cancelledAt" TEXT;
