/** The state of each organization's link, as the portal shows it. */
import { db } from "../db.js";
import type { WhatsAppStatus } from "../generated/prisma/client.js";
import { forgetKeys } from "./keys.js";

/** The newest server holds the links. An older one, still stopping during a deployment, must not connect again. */
export const takeOver = (instance: string) => db.whatsAppServer.upsert({ where: { id: 1 }, create: { id: 1, instance }, update: { instance } });
export const holdsLinks = async (instance: string) => (await db.whatsAppServer.findUnique({ where: { id: 1 } }))?.instance === instance;

/** The QR code never stays after its moment, and a link the owner is ending does not come back to life. */
export const setLink = (companyId: string, status: WhatsAppStatus, more: { qr?: string; problem?: string } = {}) =>
  db.whatsAppLink.updateMany({ where: { companyId, status: { not: "STOPPING" } }, data: { status, qr: null, problem: null, ...more } });

/** The phone is linked. Returns why not when the number cannot be used. */
export async function linked(companyId: string, number: string): Promise<string | null> {
  if (!number) return "WhatsApp did not give a phone number. Please try again.";
  const other = await db.whatsAppLink.findFirst({ where: { number, companyId: { not: companyId }, status: { not: "OFF" } } });
  if (other) return "This number is already linked to another organization.";
  const now = await db.whatsAppLink.findUnique({ where: { companyId } });
  // The same number coming back keeps its date, so messages from the time in between are still taken in.
  await db.whatsAppLink.updateMany({ where: { companyId }, data: { number, connectedAt: now?.number === number && now.connectedAt ? now.connectedAt : new Date() } });
  await setLink(companyId, "CONNECTED");
  return null;
}

/** The link is over: the login is deleted for good, and nothing waits to be sent any more. */
export async function unlinked(companyId: string, problem: string | null = null) {
  await forgetKeys(companyId);
  // Reminders that did not go out can still go when the phone is linked again today.
  await db.whatsAppMessage.deleteMany({ where: { companyId, delivery: "PENDING", reminderKey: { not: null } } });
  await db.whatsAppMessage.updateMany({ where: { companyId, delivery: { in: ["PENDING", "SENDING"] } }, data: { delivery: "FAILED" } });
  await db.whatsAppLink.updateMany({ where: { companyId }, data: { status: "OFF", qr: null, problem, number: null, connectedAt: null } });
}
