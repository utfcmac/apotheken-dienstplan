-- Alle Mitarbeitenden sehen offene Schichten und Tauschangebote am eigenen Standort und koennen sie anfragen.
-- Eigener Standort: der einzige aktive, bei mehreren der mit den meisten Einteilungen der Person.
-- Wer schon eine Freigabe hat oder wem laut Protokoll eine entzogen wurde, bleibt unveraendert.
INSERT INTO "branch_access" ("id", "organizationId", "memberId", "branchId", "rights", "updatedAt")
SELECT 'eigen_' || m."id", m."organizationId", m."id", own."id", ARRAY['REQUEST_SHIFTS']::"BranchRight"[], CURRENT_TIMESTAMP
FROM "organization_members" m
JOIN "users" u ON u."id" = m."userId"
CROSS JOIN LATERAL (
    SELECT b."id"
    FROM "branches" b
    LEFT JOIN LATERAL (
        SELECT count(*) AS "count"
        FROM "bookings" k
        JOIN "shifts" s ON s."id" = k."shiftId" AND s."deletedAt" IS NULL
        JOIN "schedules" p ON p."id" = s."scheduleId" AND p."deletedAt" IS NULL
        WHERE k."userId" = m."userId" AND p."branchId" = b."id"
    ) worked ON true
    WHERE b."organizationId" = m."organizationId" AND b."isActive"
      AND (worked."count" > 0 OR (SELECT count(*) FROM "branches" x WHERE x."organizationId" = m."organizationId" AND x."isActive") = 1)
    ORDER BY worked."count" DESC, b."createdAt", b."id"
    LIMIT 1
) own
WHERE m."role" = 'EMPLOYEE'
  AND NOT EXISTS (SELECT 1 FROM "branch_access" g WHERE g."memberId" = m."id")
  AND NOT EXISTS (
      SELECT 1 FROM "audit_entries" e
      WHERE e."organizationId" = m."organizationId" AND e."subject" = u."firstName" || ' ' || u."lastName"
        AND e."action" LIKE 'Rechte am Standort % entzogen'
  );
