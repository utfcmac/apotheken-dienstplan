import { z } from "zod";
import { api, body, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { anyBranchIds, branchIds, requireAccess, requireAdmin } from "@/lib/access";
import { grantOwnBranch } from "@/lib/own-branch";
import { branchInput, branchPatch } from "@/lib/org-structure";
import { BRANCH_RIGHTS, type BranchRightKey } from "@/lib/access-shared";

const rightParam = z.enum(BRANCH_RIGHTS.map((r) => r.key) as [BranchRightKey, ...BranchRightKey[]]);

/** Sichtbare Standorte; mit ?right=... nur die, an denen dieses Recht besteht. */
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    const q = new URL(request.url).searchParams.get("right");
    const ids = q ? branchIds(a, rightParam.parse(q)) : anyBranchIds(a);
    const branches = await db.branch.findMany({
      where: { organizationId: a.orgId, ...(ids ? { id: { in: ids } } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true, address: true, meetingPoint: true, notes: true, positions: true, isActive: true, openingHours: true, staffingRules: { orderBy: { createdAt: "asc" }, select: { id: true, qualification: true, minCount: true, days: true, timeFrom: true, timeTo: true } } },
    });
    return { branches };
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { rules, ...data } = await body(request, branchInput);
    return db.$transaction(async (tx) => {
      const branch = await tx.branch.create({ data: { ...data, organizationId: a.orgId, staffingRules: { create: rules ?? [] } } });
      await grantOwnBranch(tx, a.orgId);
      return { branch };
    });
  });
}

export async function PATCH(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id, rules, ...data } = await body(request, branchPatch);
    await db.$transaction(async (tx) => {
      const result = await tx.branch.updateMany({ where: { id, organizationId: a.orgId }, data });
      if (!result.count) throw new ApiError("Standort nicht gefunden.", 404);
      if (!rules) return;
      await tx.staffingRule.deleteMany({ where: { branchId: id, organizationId: a.orgId } });
      await tx.staffingRule.createMany({ data: rules.map((r) => ({ ...r, branchId: id, organizationId: a.orgId })) });
    });
    return { success: true };
  });
}
