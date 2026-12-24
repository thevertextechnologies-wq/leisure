/** Calendar days are "YYYY-MM-DD" strings in the API and UTC-midnight Dates in the database. */
import { z } from "zod";

export const daySchema = z.iso.date("Enter a valid date");

export const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const toDay = (date: Date) => date.toISOString().slice(0, 10);

/** Today's calendar day where the organization is. */
export const todayIn = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());

/** The instant a local wall-clock time happens in a timezone. */
export function zonedTime(day: string, time: string, timezone: string) {
  const guess = new Date(`${day}T${time}:00.000Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(guess)
      .map((p) => [p.type, p.value]),
  );
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() - (shown - guess.getTime()));
}

export const dayIn = (date: Date, timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(date);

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

/** A month such as "2026-12" (the current one if missing or wrong) with the moments where it starts and ends. */
export function monthRange(param: string | null, timezone: string) {
  const month = param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param) ? param : todayIn(timezone).slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const next = toDate(`${month}-01`);
  next.setUTCFullYear(y, m, 1);
  return { month, gte: zonedTime(`${month}-01`, "00:00", timezone), lt: zonedTime(next.toISOString().slice(0, 10), "00:00", timezone) };
}
