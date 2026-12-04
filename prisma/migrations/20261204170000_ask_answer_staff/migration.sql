-- Ask me anything for all staff (Chloe, 4 Dec 2026). Additive: one column,
-- false by default so a new answer starts managers only.
ALTER TABLE "ask_answer" ADD COLUMN "staff" BOOLEAN NOT NULL DEFAULT false;

-- A reviewer read all 353 answers in the 4 Dec copy (ask_kb row
-- claude20261204brunch49) and kept 49 for managers only. Every other answer
-- is opened to staff, but only while its text is still the text that was
-- read: anything added or reworded since stays managers only until an owner
-- switches it on. No such copy (a fresh database) opens nothing. Ids only:
-- the answers are never in this repo.
UPDATE "ask_answer" AS a SET "staff" = true
FROM (
    SELECT e.item
    FROM "ask_kb" k
    CROSS JOIN LATERAL jsonb_array_elements(k."data"->'items') AS e(item)
    WHERE k."id" = 'claude20261204brunch49'
) AS r
WHERE r.item->>'id' = a."id"
  AND a."q" = r.item->>'q'
  AND a."a" = r.item->>'a'
  AND a."kw" = COALESCE(r.item->>'kw', '')
  AND a."who" = COALESCE(r.item->>'who', '')
  AND a."cat" = COALESCE(NULLIF(r.item->>'cat', ''), 'General')
  AND a."venue" = COALESCE(NULLIF(r.item->>'venue', ''), 'Both')
  AND a."id" NOT IN (
    'Q034', 'M018', 'M019', 'M031', 'M039', 'M040', 'M041', 'M042', 'M044', 'M045',
    'M047', 'M052', 'M061', 'M062', 'M098', 'M101', 'M131', 'M136', 'M140', 'M144',
    'M145', 'M146', 'M147', 'M148', 'M149', 'M151', 'M152', 'M155', 'M156', 'M157',
    'M159', 'M161', 'M164', 'M165', 'M174', 'M179', 'M182', 'M183', 'M184', 'M193',
    'M209', 'M217', 'M228', 'M229', 'M230', 'M231', 'M232', 'M240', 'P15'
  );
