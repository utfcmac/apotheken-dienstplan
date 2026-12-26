function cell(value: string | number) {
  const safe = /^-?\d+(,\d+)?$/.test(String(value)) ? String(value) : String(value).replace(/^[=+@\-\t\r]/, "'$&");
  return '"' + safe.replaceAll('"', '""') + '"';
}

/** Stunden mit zwei Nachkommastellen, wie Excel sie auf Deutsch erwartet. */
export const csvHours = (minutes: number | null) => minutes === null ? "–" : (minutes / 60).toFixed(2).replace(".", ",");

/** CSV zum Herunterladen, fuer Excel mit Kennung am Anfang. */
export const csvFile = (name: string, rows: (string | number)[][]) =>
  new Response("\uFEFF" + rows.map((row) => row.map(cell).join(";")).join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(name), "Cache-Control": "private, no-store" } });
