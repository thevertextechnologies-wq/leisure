/** Calendar days are "YYYY-MM-DD" strings in the API and UTC-midnight Dates in the database. */
import { z } from "zod";

export const daySchema = z.iso.date("Enter a valid date");

export const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const toDay = (date: Date) => date.toISOString().slice(0, 10);

/** Today's calendar day where the organization is. */
export const todayIn = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());

export function addDays(day: string, days: number) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

/** Last valid day of a period: 15 Jan + 1 month → 14 Feb; 31 Jan + 1 month → 28 Feb. */
export function periodEnd(start: string, months: number) {
  const [y, m, d] = start.split("-").map(Number);
  const daysInTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  if (d > daysInTarget) return toDay(new Date(Date.UTC(y, m - 1 + months, daysInTarget)));
  return addDays(toDay(new Date(Date.UTC(y, m - 1 + months, d))), -1);
}
