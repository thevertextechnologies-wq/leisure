/** Calendar days are "YYYY-MM-DD" strings, in the portal and in the API. */
export const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const toDay = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(day: string, days: number) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);

/** Last valid day of a period: 15 Jan + 1 month → 14 Feb; 31 Jan + 1 month → 28 Feb. */
export function periodEnd(start: string, months: number) {
  const [y, m, d] = start.split("-").map(Number);
  const daysInTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  if (d > daysInTarget) return toDay(new Date(Date.UTC(y, m - 1 + months, daysInTarget)));
  return addDays(toDay(new Date(Date.UTC(y, m - 1 + months, d))), -1);
}

const english = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Reads what people type: 25-Dec-2026, 25/12/26, 25 december 2026. Day first. Null when it is not a real date. */
export function parseDay(text: string, monthNames: string[] = []): string | null {
  const value = text.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return realDay(value);
  const parts = value.split(/[\s\-/.,]+/).filter(Boolean);
  if (parts.length !== 3 || !/^\d{1,2}$/.test(parts[0]) || !/^(\d{2}|\d{4})$/.test(parts[2])) return null;
  const word = parts[1];
  const month = /^\d{1,2}$/.test(word) ? Number(word)
    : (monthNames.findIndex((n) => n.toLowerCase() === word) + 1) || (word.length >= 3 && english.findIndex((n) => word.startsWith(n)) + 1) || 0;
  const year = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
  return realDay(`${year}-${String(month).padStart(2, "0")}-${parts[0].padStart(2, "0")}`);
}
const realDay = (day: string) => {
  const date = toDate(day);
  return !Number.isNaN(date.getTime()) && toDay(date) === day && day >= "1900" && day < "2101" ? day : null;
};
