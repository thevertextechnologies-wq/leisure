import { z } from "zod";
import type { Role } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { Attendance } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { dayIn, monthRange, todayIn, zonedTime } from "./dates.js";
import { nearestLocation, positionInput, requireAtLocation } from "./locations.js";

/** A forgotten clock-out stops blocking the next clock-in after this long. */
const OPEN_HOURS = 16;
const include = { clockInLocation: { select: { name: true } }, clockOutLocation: { select: { name: true } } } as const;
type Row = Attendance & { clockInLocation: { name: string } | null; clockOutLocation: { name: string } | null };

export const openSince = () => new Date(Date.now() - OPEN_HOURS * 3_600_000);
const openWhere = (session: Session) => ({ userId: session.userId, companyId: session.companyId, clockOutAt: null, clockInAt: { gt: openSince() } });

const GRACE_MINUTES = 10;
/** Minutes after the start of the shift; 0 when in time or without a shift. */
function lateBy(r: Row, timezone: string) {
  if (!r.shiftStart) return 0;
  // The start nearest to the clock-in, also across midnight: at 00:20 for 23:45 is late, at 23:50 for 00:00 is early.
  const start = zonedTime(dayIn(r.clockInAt, timezone), r.shiftStart, timezone).getTime();
  const minutes = Math.floor((r.clockInAt.getTime() - start) / 60_000);
  const late = minutes < -720 ? minutes + 1440 : minutes > 720 ? minutes - 1440 : minutes;
  return late > GRACE_MINUTES ? late : 0;
}

const shape = (r: Row, session: Session) => ({
  id: r.id, person: r.personName, day: dayIn(r.clockInAt, session.timezone), clockInAt: r.clockInAt, clockOutAt: r.clockOutAt,
  inLocation: r.clockInLocation?.name ?? null,
  outLocation: r.clockOutLocation?.name ?? null,
  /** Clocked out away from every location. */
  outOutside: r.clockOutOutside,
  missedClockOut: r.clockOutAt === null && r.clockInAt <= openSince(),
  minutes: r.clockOutAt ? Math.round((r.clockOutAt.getTime() - r.clockInAt.getTime()) / 60_000) : null,
  corrected: r.corrected,
  late: lateBy(r, session.timezone),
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
    const staff = await tx.staff.findFirst({ where: { userId: session.userId, companyId: session.companyId }, select: { shiftStart: true } });
    const today = zonedTime(todayIn(session.timezone), "00:00", session.timezone);
    // Coming back after a break is not a late arrival.
    const first = !(await tx.attendance.count({ where: { userId: session.userId, companyId: session.companyId, clockInAt: { gte: today } } }));
    await tx.attendance.create({ data: { shiftStart: first ? (staff?.shiftStart ?? null) : null, companyId: session.companyId, userId: session.userId, personName: session.name, clockInLocationId: location.id } });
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
  const { month, gte, lt } = monthRange(monthParam, session.timezone);
  const rows = await db.attendance.findMany({
    where: { companyId: session.companyId, clockInAt: { gte, lt } },
    include,
    orderBy: { clockInAt: "desc" },
  });
  const members = await db.organizationMember.findMany({ where: { companyId: session.companyId, userId: { in: rows.flatMap((r) => r.userId ?? []) } }, select: { userId: true, role: true } });
  const roles = new Map(members.map((m) => [m.userId, m.role]));
  const roleOf = (userId: string | null) => (userId && roles.get(userId)) || null;
  const records = rows.map((r) => ({ ...shape(r, session), role: roleOf(r.userId) }));
  const people = new Map<string, { person: string; role: Role | null; days: Set<string>; minutes: number; late: number }>();
  rows.forEach((row, i) => {
    const key = row.userId ?? row.personName;
    const entry = people.get(key) ?? { person: row.personName, role: roleOf(row.userId), days: new Set<string>(), minutes: 0, late: 0 };
    entry.days.add(records[i].day);
    entry.minutes += records[i].minutes ?? 0;
    if (records[i].late) entry.late++;
    people.set(key, entry);
  });
  return {
    month,
    records,
    totals: [...people.values()].map((p) => ({ person: p.person, role: p.role, days: p.days.size, minutes: p.minutes, late: p.late })).sort((a, b) => a.person.localeCompare(b.person)),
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
