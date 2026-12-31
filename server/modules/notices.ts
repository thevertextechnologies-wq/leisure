/**
 * The bell. Memberships about to end, or just ended, and money still open are announced to the front desk and to the client.
 * Nothing has to run at night: the notices are brought up to date whenever somebody's bell looks for news.
 */
import { DESK, MANAGERS, NOTICE_DAYS } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import type { NoticeKind } from "../generated/prisma/client.js";
import { accountOf, accountParts } from "./accounts.js";
import { addDays, daysBetween, toDate, toDay, todayIn } from "./dates.js";

/** A new notice at 7, 3 and 1 days before the end, and one after it. */
const stage = (daysLeft: number) => (daysLeft < 0 ? "over" : daysLeft <= 1 ? "1" : daysLeft <= 3 ? "3" : String(NOTICE_DAYS));

/** Open money is said again every week, and at once when the amount changes. It goes away when everything is paid. */
const DUE_DAYS = 7;

export async function refresh({ companyId, timezone, modules }: Pick<Session, "companyId" | "timezone" | "modules">) {
  const today = todayIn(timezone);
  const ending = await db.subscription.findMany({
    where: { companyId, client: { status: "ACTIVE" }, endDate: { gte: toDate(addDays(today, -NOTICE_DAYS)), lte: toDate(addDays(today, NOTICE_DAYS)) } },
    select: { id: true, clientId: true, startDate: true, endDate: true, client: { select: { userId: true, subscriptions: { select: { startDate: true } } } } },
  });
  // Already renewed: nothing to announce.
  const last = ending.filter((s) => s.client.subscriptions.every((other) => other.startDate <= s.startDate));
  const kind = { in: ["EXPIRING", "EXPIRED", "DUE"] as NoticeKind[] };
  const clients = modules.includes("payments") ? await db.client.findMany({ where: { companyId, status: "ACTIVE", subscriptions: { some: {} } }, select: { id: true, userId: true, ...accountParts } }) : [];
  const owing = clients.map((c) => ({ ...c, account: accountOf(c.subscriptions, c.payments, c.credits, today) })).filter((c) => c.account.balance > 0);
  const [desk, existing] = await Promise.all([
    last.length || owing.length ? db.organizationMember.findMany({ where: { companyId, isActive: true, role: { in: DESK } }, select: { userId: true } }) : [],
    db.notice.findMany({ where: { companyId, kind }, select: { id: true, userId: true, key: true } }),
  ]);
  const everyone = (client: { userId: string | null }) => [...new Set([...desk.map((d) => d.userId), ...(client.userId ? [client.userId] : [])])];
  const ended = last.flatMap((s) => {
    const daysLeft = daysBetween(today, toDay(s.endDate));
    const key = `${s.id}:${toDay(s.endDate)}:${stage(daysLeft)}`;
    return everyone(s.client).map((userId) => ({ companyId, userId, clientId: s.clientId, kind: (daysLeft < 0 ? "EXPIRED" : "EXPIRING") as NoticeKind, key, endDate: s.endDate, amount: null as number | null }));
  });
  const due = owing.flatMap(({ account, ...client }) => {
    const since = account.periods.find((p) => p.due > 0)!.startDate;
    const key = `due:${client.id}:${account.balance}:${Math.floor(Math.max(0, daysBetween(since, today)) / DUE_DAYS)}`;
    return everyone(client).map((userId) => ({ companyId, userId, clientId: client.id, kind: "DUE" as NoticeKind, key, endDate: null, amount: account.balance }));
  });
  const wanted = [...ended, ...due];
  const id = (n: { userId: string; key: string }) => `${n.userId} ${n.key}`;
  const [want, have] = [new Set(wanted.map(id)), new Set(existing.map(id))];
  const stale = existing.filter((n) => !want.has(id(n)));
  const fresh = wanted.filter((n) => !have.has(id(n)));
  if (stale.length) await db.notice.deleteMany({ where: { id: { in: stale.map((n) => n.id) } } });
  if (fresh.length) await db.notice.createMany({ data: fresh, skipDuplicates: true });
}

export async function listNotices(session: Session) {
  await refresh(session);
  const where = { userId: session.userId, companyId: session.companyId };
  const [rows, unread] = await Promise.all([
    db.notice.findMany({ where, include: { client: { select: { id: true, name: true, photoUrl: true, phone: true } } }, orderBy: [{ createdAt: "desc" }, { endDate: "asc" }], take: 40 }),
    db.notice.count({ where: { ...where, readAt: null } }),
  ]);
  return { unread, notices: rows.map((n) => ({ id: n.id, kind: n.kind, endDate: n.endDate && toDay(n.endDate), amount: n.amount, at: n.createdAt, read: n.readAt !== null, client: n.client })) };
}

export async function readNotices(session: Session) {
  await db.notice.updateMany({ where: { userId: session.userId, companyId: session.companyId, readAt: null }, data: { readAt: new Date() } });
}

/** A new or renewed membership: for the managers, except the one who entered it. The client hears about a renewal. */
export async function announceMembership(tx: Tx, session: Session, client: { id: string; userId: string | null }, subscription: { id: string; endDate: Date }, renewal: boolean) {
  const managers = await tx.organizationMember.findMany({ where: { companyId: session.companyId, isActive: true, role: { in: MANAGERS }, userId: { not: session.userId } }, select: { userId: true } });
  const people = [...managers.map((m) => m.userId), ...(renewal && client.userId ? [client.userId] : [])];
  await tx.notice.createMany({
    data: people.map((userId) => ({ companyId: session.companyId, userId, clientId: client.id, kind: renewal ? "RENEWED" as const : "NEW_CLIENT" as const, key: `${subscription.id}:start`, endDate: subscription.endDate })),
    skipDuplicates: true,
  });
}
