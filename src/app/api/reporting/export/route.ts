import { api, ApiError } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { csvFile, csvHours as hours } from "@/lib/csv";
import { monthlyReport, reportPeriod } from "@/lib/report";

/** CSV mit genau den Zeilen und Werten, die die Auswertung auch anzeigt. */
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    const { month, year, branchId } = reportPeriod(request);
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) throw new ApiError("Ungültiger Monat.");
    const report = await monthlyReport(a, month, year, { branchId });
    const headers = ["Nachname", "Vorname", "Sollstunden", "Geplante Stunden", "Iststunden", "Abweichung Ist/Plan", "Stundenkonto", "Schichten"];
    const rows = report.employees.map((e) => [e.lastName, e.firstName, hours(e.targetMinutes), hours(e.plannedMinutes), hours(e.totalMinutes), hours(e.deviationMinutes), hours(e.balanceMinutes), e.shiftCount]);
    return csvFile("Stunden_" + year + "-" + month + ".csv", [headers, ...rows]);
  });
}
