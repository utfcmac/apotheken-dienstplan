import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { api, requireMember, yearSchema } from "@/lib/api";

// GET /api/holidays - List holidays for the org
export async function GET(request: NextRequest) {
  return api(async () => {
    const member = await requireMember();
    const yearParam = request.nextUrl.searchParams.get("year"), year = yearParam ? yearSchema.parse(yearParam) : null;
    const holidays = await db.holiday.findMany({
      where: { organizationId: member.organizationId, ...(year ? { date: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } } : {}) },
      orderBy: { date: "asc" },
    });
    return { holidays };
  });
}
