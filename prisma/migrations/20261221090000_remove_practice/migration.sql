-- Practice is removed. Its threads go to the trash, and the normal 30-day purge erases them.

-- Debriefs quote the simulation's invented replies, so they go too: marked "rehearsal", which can't be restored.
-- A debrief whose practice thread was already purged lost its debriefOfId (ON DELETE SET NULL): it is known by its
-- title and by the message the app always sent first.
UPDATE "CoachThread" t SET "mode" = 'rehearsal'
WHERE t."mode" = 'coach' AND (
  t."debriefOfId" IS NOT NULL
  OR (t."title" LIKE 'Debrief: %' AND (
    SELECT m."parts"->0->>'text' FROM "CoachMessage" m WHERE m."threadId" = t."id" ORDER BY m."createdAt" LIMIT 1
  ) = 'How did I do?')
);

UPDATE "CoachThread" SET "deletedAt" = now() WHERE "mode" = 'rehearsal' AND "deletedAt" IS NULL;
