/** Phone numbers and the reminder text, used by the server and the portal. */

/** Digits with the country code, without "+", as WhatsApp wants them. Null when it cannot be a mobile number. */
export function whatsAppNumber(phone: string | null | undefined, country: string): string | null {
  const text = (phone ?? "").replace(/[^\d+]/g, "");
  const code = country === "PK" ? "92" : "971";
  // A mobile number without anything in front: 50 123 4567 in the Emirates, 300 1234567 in Pakistan.
  const mobile = country === "PK" ? /^3\d{9}$/ : /^5\d{8}$/;
  let digits = text.replace(/^(\+|00)/, "");
  const international = digits !== text;
  if (!international && digits.startsWith("0")) digits = code + digits.slice(1);
  else if (!international && mobile.test(digits)) digits = code + digits;
  // Often typed: +971 050 123 4567.
  if (digits.startsWith(`${code}0`)) digits = code + digits.slice(code.length + 1);
  if (digits.startsWith(code) && !mobile.test(digits.slice(code.length))) return null;
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}

export type Reminder = { name: string; organization: string; plan: string; currency: string; /** Minor units. */ amount: number; owed: number; /** The day it is due. */ on: string };
export const money = (minor: number, currency: string) => `${currency} ${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** 2026-12-25 → 25-Dec-2026 */
export const shortDate = (day: string) => `${day.slice(8)}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(day.slice(5, 7)) - 1]}-${day.slice(0, 4)}`;
export const reminderText = (r: Reminder) =>
  `Hello ${r.name.trim().split(/\s+/)[0]}, this is a reminder from ${r.organization}.\n\nYour payment of ${money(r.amount, r.currency)} for your membership (${r.plan}) is due tomorrow, ${shortDate(r.on)}.${r.owed > 0 ? `\n${money(r.owed, r.currency)} is also still open from before.` : ""}\n\nPlease pay at the front desk to continue your training. Thank you!`;

/** Reminders go out in the daytime only. */
export const reminderTimes = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00"] as const;
export const REMIND_UNTIL = "21:00";
