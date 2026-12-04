-- Ask me anything for all staff (Chloe, 4 Dec 2026). Additive: one column,
-- false by default so a new answer starts managers only.
ALTER TABLE "ask_answer" ADD COLUMN "staff" BOOLEAN NOT NULL DEFAULT false;

-- Every answer there today may be seen by staff, except the 49 a reviewer
-- kept for managers only. Ids only: the answers are never in this repo.
UPDATE "ask_answer" SET "staff" = true
WHERE "id" NOT IN (
    'Q034', 'M018', 'M019', 'M031', 'M039', 'M040', 'M041', 'M042', 'M044', 'M045',
    'M047', 'M052', 'M061', 'M062', 'M098', 'M101', 'M131', 'M136', 'M140', 'M144',
    'M145', 'M146', 'M147', 'M148', 'M149', 'M151', 'M152', 'M155', 'M156', 'M157',
    'M159', 'M161', 'M164', 'M165', 'M174', 'M179', 'M182', 'M183', 'M184', 'M193',
    'M209', 'M217', 'M228', 'M229', 'M230', 'M231', 'M232', 'M240', 'P15'
);
