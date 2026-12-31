/** Messages between an organization and its clients. */
import { whatsAppNumber } from "../../shared/whatsapp.js";
import { db } from "../db.js";
import type { WhatsAppDelivery } from "../generated/prisma/client.js";
import { reminderIsForToday } from "./reminders.js";

/** The client with this number. A family may share one: then whoever was written to last, else the newest active client. */
export async function clientOf(companyId: string, number: string) {
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { country: true } });
  const clients = await db.client.findMany({ where: { companyId, phone: { not: null } }, select: { id: true, phone: true, status: true }, orderBy: { createdAt: "desc" } });
  const same = clients.filter((c) => whatsAppNumber(c.phone, company.country) === number);
  if (same.length < 2) return same[0]?.id ?? null;
  const last = await db.whatsAppMessage.findFirst({ where: { companyId, clientId: { in: same.map((c) => c.id) } }, orderBy: { at: "desc" }, select: { clientId: true } });
  return last?.clientId ?? (same.find((c) => c.status === "ACTIVE") ?? same[0]).id;
}

export type Arrived = { number: string; waId: string; fromMe: boolean; body: string; media: string | null; at: Date };
/** Saves what happened on the phone. False for people who are not clients: their messages are never kept. */
export async function saveArrived(companyId: string, m: Arrived) {
  const clientId = await clientOf(companyId, m.number);
  if (!clientId) return false;
  const { count } = await db.whatsAppMessage.createMany({
    data: [{ companyId, clientId, fromClient: !m.fromMe, body: m.body.replace(/\u0000/g, "").slice(0, 4000), media: m.media, waId: m.waId, at: m.at, delivery: m.fromMe ? "SENT" : null }],
    skipDuplicates: true,
  });
  // Answered on the phone, so it was read there too.
  if (count && m.fromMe) await markRead(companyId, clientId, m.at);
  return count === 1;
}
export const markRead = (companyId: string, clientId: string, until = new Date()) =>
  db.whatsAppMessage.updateMany({ where: { companyId, clientId, fromClient: true, readAt: null, at: { lte: until } }, data: { readAt: new Date() } });

const TOO_OLD_MS = 24 * 3_600_000;
/** What goes out next: what the owner wrote first, then the reminders. */
export async function nextMessage(companyId: string) {
  const { country, timezone } = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { country: true, timezone: true } });
  const fail = (ids: string[]) => db.whatsAppMessage.updateMany({ where: { id: { in: ids }, delivery: "PENDING" }, data: { delivery: "FAILED" } });
  const waiting = await db.whatsAppMessage.findMany({ where: { companyId, delivery: "PENDING" }, orderBy: { at: "asc" }, include: { client: { select: { phone: true } } } });
  const rows = waiting.map((m) => ({ id: m.id, body: m.body, waId: m.waId, reminder: m.reminderKey !== null, number: whatsAppNumber(m.client.phone, country), late: m.reminderKey ? !reminderIsForToday(m.reminderKey, timezone) : m.at.getTime() < Date.now() - TOO_OLD_MS }));
  // "Due tomorrow" is wrong a day later, and an old answer confuses more than it helps.
  const lost = rows.filter((m) => m.late || !m.number);
  if (lost.length) await fail(lost.map((m) => m.id));
  const good = rows.filter((m) => !lost.includes(m)) as (Omit<(typeof rows)[number], "number"> & { number: string })[];
  return good.find((m) => !m.reminder) ?? good[0] ?? null;
}
/** The id is saved before sending, so after a crash the same message goes out under the same id and arrives once. */
export const claim = async (id: string, waId: string) => (await db.whatsAppMessage.updateMany({ where: { id, delivery: "PENDING" }, data: { delivery: "SENDING", waId } })).count === 1;
export const settle = (id: string, delivery: "SENT" | "PENDING" | "FAILED") => db.whatsAppMessage.updateMany({ where: { id, delivery: "SENDING" }, data: { delivery } });
export const releaseStuck = (companyId: string) => db.whatsAppMessage.updateMany({ where: { companyId, delivery: "SENDING" }, data: { delivery: "PENDING" } });

const order: WhatsAppDelivery[] = ["SENDING", "SENT", "DELIVERED", "READ"];
/** News about a sent message. Late news never turns "read" back into "sent". */
export async function saveDelivery(companyId: string, waId: string, delivery: "SENT" | "DELIVERED" | "READ" | "FAILED") {
  const from: WhatsAppDelivery[] = delivery === "FAILED" ? ["SENDING", "SENT"] : order.slice(0, order.indexOf(delivery));
  await db.whatsAppMessage.updateMany({ where: { companyId, waId, fromClient: false, delivery: { in: from } }, data: { delivery } });
}
export const sentText = async (companyId: string, waId: string) => (await db.whatsAppMessage.findFirst({ where: { companyId, waId }, select: { body: true } }))?.body;
