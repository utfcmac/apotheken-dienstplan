-- Der feste Bereich "Alle" ist neutral statt violett. Selbst gewählte Farben bleiben.
ALTER TABLE "divisions" ALTER COLUMN "color" SET DEFAULT '#8a8d96';
UPDATE "divisions" SET "color" = '#8a8d96' WHERE "isSystem" AND "color" = '#6366f1';
