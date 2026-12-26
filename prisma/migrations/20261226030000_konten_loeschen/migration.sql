-- Konten endgueltig loeschen: Vergangene Schichten und Zeiten haengen danach an einem Platzhalter ohne Personaldaten.
ALTER TABLE "organization_members" ADD COLUMN "deactivatedAt" TIMESTAMP(3), ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Das Protokoll kennt die Beteiligten auch nach einer Namensaenderung.
ALTER TABLE "audit_entries" ADD COLUMN "actorId" TEXT, ADD COLUMN "subjectId" TEXT;

-- Fruehere Eintraege zuordnen, wo der Name im Betrieb eindeutig ist.
WITH names AS (
  SELECT m."organizationId", u."firstName" || ' ' || u."lastName" AS name, min(u.id) AS id
  FROM "organization_members" m JOIN "users" u ON u.id = m."userId"
  GROUP BY 1, 2 HAVING count(*) = 1
)
UPDATE "audit_entries" e SET
  "actorId" = (SELECT n.id FROM names n WHERE n."organizationId" = e."organizationId" AND n.name = e.actor),
  "subjectId" = (SELECT n.id FROM names n WHERE n."organizationId" = e."organizationId" AND n.name = e.subject);

UPDATE "organization_members" m SET "deactivatedAt" = (
  SELECT max(e."createdAt") FROM "audit_entries" e
  WHERE e."organizationId" = m."organizationId" AND e."subjectId" = m."userId" AND e.action = 'Konto deaktiviert'
) WHERE NOT m."isActive";
