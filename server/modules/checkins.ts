import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";
import { membershipOf } from "./clients.js";
import { assertLocation, positionInput, requireAtLocation } from "./locations.js";
import { addDays, daySchema, todayIn, zonedTime } from "./dates.js";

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
