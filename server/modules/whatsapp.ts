/** The owner's WhatsApp page: linking the phone, the chats with clients and the payment reminders. */
import { z } from "zod";
import { reminderTimes, whatsAppNumber } from "../../shared/whatsapp.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { markRead } from "../whatsapp/messages.js";
import { comingPayments } from "../whatsapp/reminders.js";
import { wakeWorker, workerProblem } from "../whatsapp/state.js";
import { audit } from "./audit.js";

const COMING_DAYS = 8;

export async function getWhatsApp({ companyId }: Session) {
  const [link, coming, serverProblem] = await Promise.all([db.whatsAppLink.findUnique({ where: { companyId } }), comingPayments(companyId, COMING_DAYS), workerProblem()]);
  const sent = await db.whatsAppMessage.findMany({ where: { companyId, reminderKey: { in: coming.map((r) => r.key) } }, select: { reminderKey: true, delivery: true } });
  const delivery = new Map(sent.map((m) => [m.reminderKey, m.delivery]));
  return {
    serverProblem, status: link?.status ?? "OFF", qr: link?.qr ?? null, problem: link?.problem ?? null, number: link?.number ?? null, connectedAt: link?.connectedAt ?? null,
    remindersOn: link?.remindersOn ?? true, remindAt: link?.remindAt ?? "10:00",
    coming: coming.map(({ key, number, ...r }) => ({ ...r, hasNumber: number !== null, delivery: delivery.get(key) ?? null })),
  };
}

/** For the button at the top of every page: only what the database knows, without asking the WhatsApp server. */
export async function isLinked({ companyId }: Session) {
  const link = await db.whatsAppLink.findUnique({ where: { companyId }, select: { status: true } });
  return { linked: link?.status === "CONNECTED" || link?.status === "RECONNECTING" };
}

const SENT_DAYS = 3;
/** What went out to clients lately, for the notifications of the owner's app. The app has no chats: those are on the website. */
async function sentFrom(companyIds: string[]) {
  const rows = await db.whatsAppMessage.findMany({
    where: { companyId: { in: companyIds }, fromClient: false, delivery: { in: ["SENT", "DELIVERED", "READ", "FAILED"] }, at: { gte: new Date(Date.now() - SENT_DAYS * 86_400_000) } },
    select: { id: true, body: true, media: true, delivery: true, reminderKey: true, at: true, client: { select: { id: true, name: true, photoUrl: true } } },
    orderBy: [{ at: "desc" }, { id: "desc" }], take: 60,
  });
  return rows.map(({ body, delivery, reminderKey, ...m }) => ({ ...m, body: body.slice(0, 300), reminder: reminderKey !== null, failed: delivery === "FAILED" }));
}
export const listSent = async ({ companyId }: Session) => ({ companyId, messages: await sentFrom([companyId]) });
/** The same from every organization this person owns: the phone tells it whichever of them is open. */
export async function listSentEverywhere({ userId }: Session) {
  const own = await db.organizationMember.findMany({ where: { userId, isActive: true, role: "OWNER", company: { NOT: { disabledModules: { has: "clients" } } } }, select: { companyId: true } });
  return { userId, messages: await sentFrom(own.map((m) => m.companyId)) };
}

const needWorker = async () => {
  const problem = await workerProblem();
  if (problem) throw new ApiError(409, problem);
};

export async function startLink(session: Session) {
  await needWorker();
  const { companyId } = session;
  await db.whatsAppLink.upsert({ where: { companyId }, create: { companyId }, update: {} });
  const { count } = await db.whatsAppLink.updateMany({ where: { companyId, status: "OFF" }, data: { status: "WAITING", qr: null, problem: null } });
  if (count) await audit(db, session, "whatsapp.link", companyId);
  await wakeWorker();
}

export async function endLink(session: Session) {
  await needWorker();
  const { companyId } = session;
  const { count } = await db.whatsAppLink.updateMany({ where: { companyId, status: { notIn: ["OFF", "STOPPING"] } }, data: { status: "STOPPING", qr: null, problem: null } });
  if (count) await audit(db, session, "whatsapp.unlink", companyId);
  await wakeWorker();
}

export const whatsAppSettingsInput = z.object({ remindersOn: z.boolean(), remindAt: z.enum(reminderTimes) });
export async function saveWhatsAppSettings(session: Session, input: z.infer<typeof whatsAppSettingsInput>) {
  const { companyId } = session;
  await db.whatsAppLink.upsert({ where: { companyId }, create: { companyId, ...input }, update: input });
  // Switched off means now: what is still in line does not go out either. Deleted, so it can be sent when switched on again.
  if (!input.remindersOn) await db.whatsAppMessage.deleteMany({ where: { companyId, reminderKey: { not: null }, delivery: "PENDING" } });
  await audit(db, session, "whatsapp.settings", companyId, input.remindersOn ? input.remindAt : undefined);
  await wakeWorker();
}

/** Clients with messages first, the newest on top; then everyone else who can be written to. */
export async function listWhatsAppChats({ companyId }: Session) {
  const [company, clients, last, unread] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { country: true } }),
    db.client.findMany({ where: { companyId }, select: { id: true, name: true, phone: true, photoUrl: true, status: true }, orderBy: { name: "asc" } }),
    db.$queryRaw<{ clientId: string; body: string; media: string | null; fromClient: boolean; at: Date }[]>`
      SELECT DISTINCT ON ("clientId") "clientId", "body", "media", "fromClient", "at" FROM "WhatsAppMessage" WHERE "companyId" = ${companyId} ORDER BY "clientId", "at" DESC`,
    db.whatsAppMessage.groupBy({ by: ["clientId"], where: { companyId, fromClient: true, readAt: null }, _count: true }),
  ]);
  const lastOf = new Map(last.map(({ clientId, ...m }) => [clientId, { ...m, body: m.body.slice(0, 120) }]));
  const unreadOf = new Map(unread.map((u) => [u.clientId, u._count]));
  return clients
    .map(({ status, phone, ...c }) => ({ ...c, phone, active: status === "ACTIVE", canWrite: whatsAppNumber(phone, company.country) !== null, last: lastOf.get(c.id) ?? null, unread: unreadOf.get(c.id) ?? 0 }))
    .filter((c) => c.last || (c.active && c.canWrite))
    .sort((a, b) => (b.last?.at.getTime() ?? 0) - (a.last?.at.getTime() ?? 0));
}

async function ownClient({ companyId }: Session, id: string) {
  const client = await db.client.findFirst({ where: { id, companyId }, select: { id: true, name: true, phone: true, photoUrl: true, company: { select: { country: true } } } });
  if (!client) throw new ApiError(404, "Client not found");
  const { company, ...rest } = client;
  return { ...rest, canWrite: whatsAppNumber(client.phone, company.country) !== null };
}

export async function getWhatsAppChat(session: Session, clientId: string, takeParam: string | null) {
  const client = await ownClient(session, clientId);
  const take = Math.min(500, Math.max(1, Math.floor(Number(takeParam)) || 50));
  const rows = await db.whatsAppMessage.findMany({ where: { companyId: session.companyId, clientId }, orderBy: [{ at: "desc" }, { id: "desc" }], take: take + 1 });
  return {
    client, hasOlder: rows.length > take,
    messages: rows.slice(0, take).reverse().map((m) => ({ id: m.id, body: m.body, media: m.media, mine: !m.fromClient, reminder: m.reminderKey !== null, delivery: m.delivery, at: m.at })),
  };
}
export async function readWhatsAppChat(session: Session, clientId: string) {
  await ownClient(session, clientId);
  await markRead(session.companyId, clientId);
}

export const whatsAppMessageInput = z.object({ body: z.string().trim().min(1, "Write a message").max(4000) });
export async function writeWhatsApp(session: Session, clientId: string, { body }: z.infer<typeof whatsAppMessageInput>) {
  const client = await ownClient(session, clientId);
  await needWorker();
  if (!client.canWrite) throw new ApiError(400, "This client has no mobile number that WhatsApp can use");
  const link = await db.whatsAppLink.findUnique({ where: { companyId: session.companyId } });
  // While the phone is connecting again, the message waits.
  if (link?.status !== "CONNECTED" && link?.status !== "RECONNECTING") throw new ApiError(409, "Link WhatsApp first");
  const { id } = await db.whatsAppMessage.create({ data: { companyId: session.companyId, clientId, fromClient: false, body, delivery: "PENDING" } });
  await markRead(session.companyId, clientId);
  await wakeWorker();
  return { id };
}

export const unreadWhatsApp = ({ companyId }: Session) => db.whatsAppMessage.count({ where: { companyId, fromClient: true, readAt: null } });
