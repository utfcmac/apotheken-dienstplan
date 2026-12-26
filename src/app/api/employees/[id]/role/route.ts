import { z } from "zod";
import { api, body, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess, requireAdmin, requireManageAccount } from "@/lib/access";
import { audit } from "@/lib/audit";
import { normalizeBranchRights } from "@/lib/access-shared";
import { refreshRealtime } from "@/lib/emit";
import { grantOwnBranch } from "@/lib/own-branch";
import { notify } from "@/lib/planning";

const ROLE_NAMES = { OWNER: "Inhaber", ADMIN: "Administration", MANAGER: "Manager", EMPLOYEE: "Mitarbeiter" } as const;

// PATCH /api/employees/[id]/role - Rolle aendern (nur Admins). Freigaben, die
// die neue Rolle nicht erlaubt, werden dabei entfernt.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id } = await context.params;
    const { role } = await body(request, z.object({ role: z.enum(["ADMIN", "MANAGER", "EMPLOYEE"]) }));
    const target = await db.organizationMember.findFirst({ where: { id, organizationId: a.orgId, deletedAt: null }, include: { user: { select: { id: true, firstName: true, lastName: true } } } });
    if (!target) throw new ApiError("Nicht gefunden.", 404);
    if (target.role === "OWNER") throw new ApiError("Die Rolle des Inhabers lässt sich nicht ändern.");
    if (target.userId === a.userId) throw new ApiError("Die eigene Rolle lässt sich nicht ändern.");
    requireManageAccount(a, target);
    const updated = await db.$transaction(async (tx) => {
      const member = await tx.organizationMember.update({ where: { id }, data: { role } });
      for (const grant of await tx.branchAccess.findMany({ where: { memberId: id } })) {
        const rights = normalizeBranchRights(grant.rights, role);
        if (rights.length) await tx.branchAccess.update({ where: { id: grant.id }, data: { rights } });
        // Eine schon entzogene Freigabe bleibt als leerer Eintrag stehen.
        else if (grant.rights.length) await tx.branchAccess.delete({ where: { id: grant.id } });
      }
      if (role === "EMPLOYEE") await grantOwnBranch(tx, a.orgId, [target.userId]);
      if (role !== "MANAGER") await tx.staffAssignment.deleteMany({ where: { managerMemberId: id } });
      if (role === "ADMIN") await tx.staffAssignment.deleteMany({ where: { employeeMemberId: id } });
      if (role !== target.role) {
        await audit(tx, a, `Rolle geändert: ${ROLE_NAMES[target.role]} → ${ROLE_NAMES[role]}`, target.user);
        await notify(tx, a.orgId, a.userId, [target.userId], "Deine Rolle wurde geändert", `Neue Rolle: ${ROLE_NAMES[role]}.`);
      }
      return member;
    });
    await refreshRealtime([target.userId]);
    return { id: updated.id, role: updated.role };
  });
}
