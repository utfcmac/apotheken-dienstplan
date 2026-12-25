import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { berlinDate } from "@/lib/berlin";
import { ownShifts } from "@/lib/own-shifts";

/**
 * Startdaten der Handy-App. Die Felder sind ein Vertrag mit bereits
 * installierten Apps: ergaenzen ist erlaubt, entfernen oder umdeuten nicht.
 */
export async function GET() {
  return api(async () => {
    const a = await requireAccess(), today = berlinDate();
    const shifts = await ownShifts(a, today);
    return {
      firstName: a.member.user.firstName, lastName: a.member.user.lastName, organization: a.member.organization.name, today,
      shifts: shifts.map((s) => ({
        id: s.id, date: s.date, from: s.shiftFrom, to: s.shiftTo, endsNextDay: s.endsNextDay, nightDuty: s.kind === "NIGHT_DUTY",
        title: s.title, notes: s.description,
        branch: s.branch && { name: s.branch.name, address: s.branch.address, meetingPoint: s.branch.meetingPoint },
        confirmed: s.bookings.some((b) => b.userId === a.userId && !!b.confirmedAt),
      })),
    };
  });
}
