/**
 * Notifications on the owner's phone, also while the app is closed: the app asks for this every quarter of an hour
 * and shows what it has not shown before. From every organization the person owns, whichever of them is open.
 */
import { enabledModules } from "../../shared/config.js";
import { money, shortDate } from "../../shared/whatsapp.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { toDay } from "./dates.js";
import { refresh } from "./notices.js";
import { sentFrom } from "./whatsapp.js";

type News = { id: string; title: string; body: string; from: string; at: Date };
const DAYS = 3;
const MOST = 60;

export async function listNews({ userId }: Pick<Session, "userId">) {
  const own = await db.organizationMember.findMany({ where: { userId, isActive: true, role: "OWNER" }, select: { company: true } });
  const all = await Promise.all(own.map(({ company }) => newsOf(userId, { companyId: company.id, timezone: company.timezone, modules: enabledModules(company.disabledModules, company.kind) }, company)));
  return { userId, news: all.flat().sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, MOST) };
}

async function newsOf(userId: string, scope: Pick<Session, "companyId" | "timezone" | "modules">, { name: from, currency }: { name: string; currency: string }): Promise<News[]> {
  const { companyId, modules } = scope;
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const newest = { orderBy: { createdAt: "desc" }, take: MOST } as const;
  await refresh(scope);
  const [notices, sent, chat, tickets] = await Promise.all([
    db.notice.findMany({ where: { userId, companyId, readAt: null, createdAt: { gte: since } }, include: { client: { select: { name: true } } }, ...newest }),
    modules.includes("clients") ? sentFrom(companyId) : [],
    modules.includes("chat") ? db.chatMember.findMany({
      where: { userId, room: { companyId } },
      select: { lastReadAt: true, room: { select: { kind: true, name: true, messages: { where: { createdAt: { gte: since }, OR: [{ senderId: null }, { senderId: { not: userId } }] }, ...newest } } } },
    }) : [],
    modules.includes("tickets") ? db.ticketMessage.findMany({ where: { fromTeam: false, internal: false, createdAt: { gte: since }, ticket: { companyId, needsReply: true, status: { not: "RESOLVED" } } }, include: { ticket: { select: { number: true, subject: true } } }, ...newest }) : [],
  ]);
  return [
    ...notices.map((n) => ({ id: n.id, from, at: n.createdAt, ...sentence(n.kind, n.client.name, n.endDate ? shortDate(toDay(n.endDate)) : "", money(n.amount ?? 0, currency)) })),
    ...sent.map((m) => ({ id: m.id, from, at: m.at, title: m.failed ? `WhatsApp message to ${m.client.name} was not sent` : m.reminder ? `Payment reminder sent to ${m.client.name}` : `WhatsApp message sent to ${m.client.name}`, body: m.body || "File" })),
    ...chat.flatMap(({ lastReadAt, room }) => room.messages.filter((m) => m.createdAt > lastReadAt).map((m) => ({ id: m.id, from, at: m.createdAt, title: room.kind === "DIRECT" ? m.senderName : `${m.senderName}, ${room.kind === "TEAM" ? "Everyone" : (room.name ?? "Group")}`, body: m.body.slice(0, 300) || "File" }))),
    ...tickets.map((m) => ({ id: m.id, from, at: m.createdAt, title: `${m.authorName} wrote in ticket ${m.ticket.number}`, body: `${m.ticket.subject}: ${m.body.slice(0, 300) || "File"}` })),
  ];
}

function sentence(kind: "EXPIRING" | "EXPIRED" | "NEW_CLIENT" | "RENEWED" | "DUE", name: string, date: string, amount: string) {
  switch (kind) {
    case "EXPIRING": return { title: `Membership of ${name} ends soon`, body: `It ends on ${date}.` };
    case "EXPIRED": return { title: `Membership of ${name} ended`, body: `It ended on ${date}.` };
    case "NEW_CLIENT": return { title: `New client: ${name}`, body: `Membership until ${date}.` };
    case "RENEWED": return { title: `${name} renewed`, body: `Membership until ${date}.` };
    case "DUE": return { title: `${name} still has to pay`, body: `${amount} is open.` };
  }
}
