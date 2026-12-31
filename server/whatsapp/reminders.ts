/** One message to each client on the day before their next payment. */
import { enabledModules } from "../../shared/config.js";
import { REMIND_UNTIL, reminderText, whatsAppNumber } from "../../shared/whatsapp.js";
import { db } from "../db.js";
import { accountOf, accountParts } from "../modules/accounts.js";
import { addDays, daysBetween, todayIn } from "../modules/dates.js";

const timeIn = (timezone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

/** The next payments that are due in the coming days, with the text each client gets the day before. */
export async function comingPayments(companyId: string, days: number) {
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!enabledModules(company.disabledModules, company.kind).includes("payments")) return [];
  const today = todayIn(company.timezone);
  const clients = await db.client.findMany({ where: { companyId, status: "ACTIVE", subscriptions: { some: {} } }, select: { id: true, name: true, phone: true, photoUrl: true, ...accountParts } });
  return clients.flatMap((c) => {
    const { next, balance, periods } = accountOf(c.subscriptions, c.payments, c.credits, today);
    if (!next || !next.amount) return [];
    const left = daysBetween(today, next.on);
    if (left < 1 || left > days) return [];
    const text = reminderText({ name: c.name, organization: company.name, plan: periods.at(-1)!.planName, currency: company.currency, amount: next.amount, owed: Math.max(0, balance), on: next.on });
    return [{ key: `${c.id}:${next.on}`, client: { id: c.id, name: c.name, photoUrl: c.photoUrl }, number: whatsAppNumber(c.phone, company.country), amount: next.amount, on: next.on, sendOn: addDays(next.on, -1), text }];
  }).sort((a, b) => a.on.localeCompare(b.on) || a.client.name.localeCompare(b.client.name));
}

/** A reminder says "tomorrow", so it is right on one day only. */
export const reminderIsForToday = (key: string, timezone: string) => daysBetween(todayIn(timezone), key.slice(key.lastIndexOf(":") + 1)) === 1;

/** Puts today's reminders in line, once the chosen hour has come. Asking again adds nothing twice. Returns how many are new. */
export async function queueReminders(companyId: string) {
  const link = await db.whatsAppLink.findUnique({ where: { companyId }, include: { company: { select: { timezone: true } } } });
  if (!link || link.status !== "CONNECTED" || !link.remindersOn) return 0;
  const now = timeIn(link.company.timezone);
  if (now < link.remindAt || now >= REMIND_UNTIL) return 0;
  const due = (await comingPayments(companyId, 1)).filter((r) => r.number);
  if (!due.length) return 0;
  return (await db.whatsAppMessage.createMany({ data: due.map((r) => ({ companyId, clientId: r.client.id, fromClient: false, body: r.text, delivery: "PENDING" as const, reminderKey: r.key })), skipDuplicates: true })).count;
}
export const isDaytime = (timezone: string) => { const now = timeIn(timezone); return now >= "08:00" && now < "22:00"; };
