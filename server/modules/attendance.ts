import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { Attendance } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { dayIn, toDate, todayIn, zonedTime } from "./dates.js";
import { nearestLocation, positionInput, requireAtLocation } from "./locations.js";

/** A forgotten clock-out stops blocking the next clock-in after this long. */
const OPEN_HOURS = 16;
const include = { clockInLocation: { select: { name: true } }, clockOutLocation: { select: { name: true } } } as const;
type Row = Attendance & { clockInLocation: { name: string } | null; clockOutLocation: { name: string } | null };

export const openSince = () => new Date(Date.now() - OPEN_HOURS * 3_600_000);
const openWhere = (session: Session) => ({ userId: session.userId, companyId: session.companyId, clockOutAt: null, clockInAt: { gt: openSince() } });

const shape = (r: Row, session: Session) => ({
  id: r.id, person: r.personName, day: dayIn(r.clockInAt, session.timezone), clockInAt: r.clockInAt, clockOutAt: r.clockOutAt,
  inLocation: r.clockInLocation?.name ?? null,
  outLocation: r.clockOutLocation?.name ?? null,
  /** Clocked out away from every location. */
  outOutside: r.clockOutOutside,
  missedClockOut: r.clockOutAt === null && r.clockInAt <= openSince(),
  minutes: r.clockOutAt ? Math.round((r.clockOutAt.getTime() - r.clockInAt.getTime()) / 60_000) : null,
  corrected: r.corrected,
});

export async function getOwnAttendance(session: Session) {
  const [open, recent] = await Promise.all([
    db.attendance.findFirst({ where: openWhere(session), include, orderBy: { clockInAt: "desc" } }),
    db.attendance.findMany({ where: { userId: session.userId, companyId: session.companyId }, include, orderBy: { clockInAt: "desc" }, take: 31 }),
  ]);
  return { open: open && shape(open, session), recent: recent.map((r) => shape(r, session)) };
}

export async function clockIn(session: Session, position: z.infer<typeof positionInput>) {
  const { location } = await requireAtLocation(session, position);
  await db.$transaction(async (tx) => {
    // Lock the user, so a double tap can't clock in twice.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${session.userId} FOR UPDATE`;
    if (await tx.attendance.count({ where: openWhere(session) })) throw new ApiError(409, "You are already clocked in");
    await tx.attendance.create({ data: { companyId: session.companyId, userId: session.userId, personName: session.name, clockInLocationId: location.id } });
  });
}

/** Clocking out works anywhere, so nobody is stuck, but being elsewhere is recorded. */
export async function clockOut(session: Session, position: z.infer<typeof positionInput>) {
  const nearest = await nearestLocation(session, position);
  const open = await db.attendance.findFirst({ where: openWhere(session), orderBy: { clockInAt: "desc" } });
  if (!open) throw new ApiError(409, "You are not clocked in");
  const { count } = await db.attendance.updateMany({
    where: { id: open.id, clockOutAt: null },
    data: { clockOutAt: new Date(), clockOutLocationId: nearest?.inside ? nearest.location.id : null, clockOutOutside: !nearest?.inside },
  });
  if (!count) throw new ApiError(409, "You are not clocked in");
}

/** One month for everyone, with hours per person. */
export async function listAttendance(session: Session, monthParam: string | null) {
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : todayIn(session.timezone).slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const next = toDate(`${month}-01`);
  next.setUTCFullYear(y, m, 1);
  const rows = await db.attendance.findMany({
    where: { companyId: session.companyId, clockInAt: { gte: zonedTime(`${month}-01`, "00:00", session.timezone), lt: zonedTime(next.toISOString().slice(0, 10), "00:00", session.timezone) } },
    include,
    orderBy: { clockInAt: "desc" },
  });
  const records = rows.map((r) => shape(r, session));
  const people = new Map<string, { person: string; days: Set<string>; minutes: number }>();
  rows.forEach((row, i) => {
    const key = row.userId ?? row.personName;
    const entry = people.get(key) ?? { person: row.personName, days: new Set<string>(), minutes: 0 };
    entry.days.add(records[i].day);
    entry.minutes += records[i].minutes ?? 0;
    people.set(key, entry);
  });
  return {
    month,
    records,
    totals: [...people.values()].map((p) => ({ person: p.person, days: p.days.size, minutes: p.minutes })).sort((a, b) => a.person.localeCompare(b.person)),
  };
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");
export const correctionInput = z.object({ clockIn: time, clockOut: z.preprocess((v) => (v === "" ? null : v), time.nullish()) });

async function findRecord(session: Session, id: string) {
  const record = await db.attendance.findFirst({ where: { id, companyId: session.companyId } });
  if (!record) throw new ApiError(404, "Attendance record not found");
  if (session.role !== "OWNER" && record.userId === session.userId) throw new ApiError(403, "Ask the owner to correct your own attendance");
  return record;
}

/** Corrects the times on the day of the clock-in. A clock-out earlier than the clock-in means after midnight. */
export async function correctAttendance(session: Session, id: string, input: z.infer<typeof correctionInput>) {
  const record = await findRecord(session, id);
  const day = dayIn(record.clockInAt, session.timezone);
  const clockInAt = zonedTime(day, input.clockIn, session.timezone);
  let clockOutAt = input.clockOut ? zonedTime(day, input.clockOut, session.timezone) : null;
  if (clockOutAt && clockOutAt <= clockInAt) clockOutAt = new Date(clockOutAt.getTime() + 86_400_000);
  if (clockInAt > new Date() || (clockOutAt && clockOutAt > new Date())) throw new ApiError(400, "Times can't be in the future");
  await db.$transaction([
    db.attendance.update({ where: { id }, data: { clockInAt, clockOutAt, corrected: true } }),
    audit(db, session, "attendance.correct", id, `${record.personName}, ${day} ${input.clockIn} to ${input.clockOut ?? "open"}`),
  ]);
}

export async function deleteAttendance(session: Session, id: string) {
  const record = await findRecord(session, id);
  await db.$transaction([
    db.attendance.delete({ where: { id } }),
    audit(db, session, "attendance.delete", id, `${record.personName}, ${record.clockInAt.toISOString()}`),
  ]);
}
