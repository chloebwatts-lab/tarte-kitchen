-- Ask me anything, in-app editing (4 Dec 2026). Additive only: two new
-- tables, then a one-time copy of the answers out of the newest ask_kb row.
-- ask_kb itself is not changed.
CREATE TABLE "ask_answer" (
    "id" TEXT NOT NULL,
    "src" TEXT NOT NULL DEFAULT '',
    "cat" TEXT NOT NULL DEFAULT 'General',
    "venue" TEXT NOT NULL DEFAULT 'Both',
    "q" TEXT NOT NULL,
    "kw" TEXT NOT NULL DEFAULT '',
    "a" TEXT NOT NULL,
    "who" TEXT NOT NULL DEFAULT '',
    "st" TEXT NOT NULL DEFAULT 'Draft',
    "rev" TEXT NOT NULL DEFAULT '',
    "open" TEXT NOT NULL DEFAULT '',
    "confirmedBy" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ask_answer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ask_answer_st_idx" ON "ask_answer"("st");

CREATE TABLE "ask_answer_log" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "by" TEXT NOT NULL DEFAULT '',
    "before" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ask_answer_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ask_answer_log_answerId_createdAt_idx" ON "ask_answer_log"("answerId", "createdAt");

-- One-time import: every answer in the live copy (the newest ask_kb row),
-- in file order. The items were checked by the page when they were loaded.
-- No ask_kb row (a fresh database) copies nothing.
INSERT INTO "ask_answer" ("id", "src", "cat", "venue", "q", "kw", "a", "who", "st", "rev", "open", "sort", "createdAt", "updatedAt")
SELECT
    e.item->>'id',
    COALESCE(e.item->>'src', ''),
    COALESCE(NULLIF(e.item->>'cat', ''), 'General'),
    COALESCE(NULLIF(e.item->>'venue', ''), 'Both'),
    e.item->>'q',
    COALESCE(e.item->>'kw', ''),
    e.item->>'a',
    COALESCE(e.item->>'who', ''),
    CASE WHEN e.item->>'st' IN ('Verified', 'Draft', 'Needs owner check') THEN e.item->>'st' ELSE 'Draft' END,
    COALESCE(e.item->>'rev', ''),
    COALESCE(e.item->>'open', ''),
    e.n::int,
    k."createdAt",
    k."createdAt"
FROM (SELECT "data", "createdAt" FROM "ask_kb" ORDER BY "createdAt" DESC LIMIT 1) k
CROSS JOIN LATERAL jsonb_array_elements(k."data"->'items') WITH ORDINALITY AS e(item, n)
WHERE COALESCE(e.item->>'id', '') <> '' AND COALESCE(e.item->>'q', '') <> '' AND COALESCE(e.item->>'a', '') <> ''
ON CONFLICT ("id") DO NOTHING;
