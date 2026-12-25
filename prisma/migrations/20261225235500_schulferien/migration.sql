-- Schulferien mehrerer Bundeslaender, automatisch geladen oder von Hand eingetragen.
ALTER TABLE "organizations" ADD COLUMN "schoolStates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "organizations" ADD COLUMN "schoolAutoLoad" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "organizations" ADD COLUMN "schoolLoadedAt" TIMESTAMP(3);
ALTER TABLE "organizations" ADD COLUMN "schoolFailedAt" TIMESTAMP(3);
ALTER TABLE "calendar_periods" ADD COLUMN "region" TEXT;
ALTER TABLE "calendar_periods" ADD COLUMN "automatic" BOOLEAN NOT NULL DEFAULT false;
