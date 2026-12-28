import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";
import { membershipOf } from "./clients.js";
import { assertLocation, positionInput, requireAtLocation } from "./locations.js";
import { addDays, dayIn, daySchema, monthRange, todayIn, zonedTime } from "./dates.js";

const REPEAT_MINUTES = 10;

export const checkInInput = z.object({ clientId: z.string().min(1, "Choose a client"), allowWithoutMembership: z.boolean().default(false), locationId: z.string().max(100).nullish() });

export async function listCheckIns(session: Session, dayParam: string | null) {
  const day = daySchema.safeParse(dayParam).data ?? todayIn(session.timezone);
  const rows = await db.checkIn.findMany({
    where: { companyId: session.companyId, checkedInAt: { gte: zonedTime(day, "00:00", session.timezone), lt: zonedTime(addDays(day, 1), "00:00", session.timezone) } },
    include: { client: { select: { id: true, name: true, photoUrl: true } }, location: { select: { name: true } } },
    orderBy: { checkedInAt: "desc" },
  });
  return { day, visits: rows.map((r) => ({ id: r.id, at: r.checkedInAt, location: r.location?.name ?? null, client: r.client })) };
}

/** A client's own attendance, for their profile. */
export async function recentVisits(session: Session, clientId: string) {
  const where = { clientId, companyId: session.companyId };
  const { gte, lt } = monthRange(null, session.timezone);
  const [total, month, latest, months] = await Promise.all([
    db.checkIn.count({ where }),
    db.checkIn.count({ where: { ...where, checkedInAt: { gte, lt } } }),
    db.checkIn.findMany({ where, select: { id: true, checkedInAt: true, location: { select: { name: true } } }, orderBy: { checkedInAt: "desc" }, take: 10 }),
    // checkedInAt is stored as UTC without a zone, hence the double conversion.
    db.$queryRaw<{ month: string; count: number }[]>`
      SELECT to_char("checkedInAt" AT TIME ZONE 'UTC' AT TIME ZONE ${session.timezone}, 'YYYY-MM') AS month, COUNT(*)::int AS count
      FROM "CheckIn" WHERE "clientId" = ${clientId} AND "companyId" = ${session.companyId} GROUP BY 1`,
  ]);
  return { total, month, months: Object.fromEntries(months.map((m) => [m.month, m.count])), latest: latest.map((v) => ({ id: v.id, at: v.checkedInAt, location: v.location?.name ?? null })) };
}

const LATEST_VISITS = 200;

/** One month: how often every client came, and the latest visits of everyone or of one client. */
export async function listVisitMonth(session: Session, monthParam: string | null, clientId: string | null) {
  const { companyId } = session;
  const { month, gte, lt } = monthRange(monthParam, session.timezone);
  const checkedInAt = { gte, lt };
  const [groups, clients, visits] = await Promise.all([
    db.checkIn.groupBy({ by: ["clientId"], where: { companyId, checkedInAt }, _count: true, _max: { checkedInAt: true } }),
    db.client.findMany({ where: { companyId, OR: [{ status: "ACTIVE" }, { checkIns: { some: { checkedInAt } } }] }, select: { id: true, name: true, photoUrl: true } }),
    db.checkIn.findMany({
      where: { companyId, checkedInAt, ...(clientId ? { clientId } : {}) },
      select: { id: true, checkedInAt: true, client: { select: { name: true, photoUrl: true } }, location: { select: { name: true } } },
      orderBy: { checkedInAt: "desc" }, take: LATEST_VISITS,
    }),
  ]);
  const byClient = new Map(groups.map((g) => [g.clientId, g]));
  return {
    month,
    // Most visits first; those who never came are at the end, so the desk can call them.
    clients: clients.map((c) => ({ ...c, visits: byClient.get(c.id)?._count ?? 0, last: byClient.get(c.id)?._max.checkedInAt ?? null })).sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)),
    visits: visits.map((v) => ({ id: v.id, at: v.checkedInAt, day: dayIn(v.checkedInAt, session.timezone), name: v.client.name, photoUrl: v.client.photoUrl, location: v.location?.name ?? null })),
  };
}

export async function checkIn(session: Session, input: z.infer<typeof checkInInput>) {
  await assertLocation(session, input.locationId);
  await recordVisit(session, input);
}

/** A client checks in from their own phone: only at a location, and only with a running membership. */
export async function checkInSelf(session: Session, position: z.infer<typeof positionInput>) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId } });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  const { location } = await requireAtLocation(session, position);
  await recordVisit(session, { clientId: client.id, allowWithoutMembership: false, locationId: location.id });
  return { location: location.name };
}

async function recordVisit(session: Session, input: z.infer<typeof checkInInput>) {
  await db.$transaction(async (tx) => {
    // Lock the client, so a double click can't record two visits.
    await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${input.clientId} FOR UPDATE`;
    const client = await tx.client.findFirst({ where: { id: input.clientId, companyId: session.companyId }, include: { subscriptions: true } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.status !== "ACTIVE") throw new ApiError(409, `${client.name} is inactive`);
    const { state } = membershipOf(client.subscriptions, todayIn(session.timezone));
    if (state !== "ACTIVE" && state !== "EXPIRING" && !input.allowWithoutMembership) {
      throw new ApiError(409, `${client.name} has no running membership`, "NO_MEMBERSHIP");
    }
    const recent = await tx.checkIn.count({ where: { clientId: client.id, checkedInAt: { gt: new Date(Date.now() - REPEAT_MINUTES * 60_000) } } });
    if (recent) throw new ApiError(409, `${client.name} already checked in a few minutes ago`);
    await tx.checkIn.create({ data: { companyId: session.companyId, clientId: client.id, locationId: input.locationId ?? null } });
  });
}

export async function deleteCheckIn(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.checkIn.deleteMany({ where: { id, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Visit not found");
    await audit(tx, session, "checkin.delete", id);
  });
}
