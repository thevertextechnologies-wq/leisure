import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";
import { addDays, dayIn, daySchema, toDate, todayIn, zonedTime } from "./dates.js";
import { assertLocation } from "./locations.js";
import { assertStaff, staffOptions } from "./staff.js";

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time");

export const classInput = z.object({
  name: z.string().trim().min(2, "Enter a class name").max(80),
  trainerId: text(100),
  room: text(60),
  locationId: text(100),
  day: daySchema,
  time: timeSchema,
  durationMinutes: z.number().int().min(10, "At least 10 minutes").max(480),
  capacity: z.number().int().min(1, "At least 1 place").max(500),
  ladiesOnly: z.boolean().default(false),
  /** Creates the same class every week, this many times. */
  weeks: z.number().int().min(1).max(26).default(1),
});

const select = {
  id: true, name: true, room: true, startsAt: true, durationMinutes: true, capacity: true, ladiesOnly: true, cancelledAt: true,
  trainer: { select: { id: true, name: true } },
  location: { select: { name: true } },
} as const;

/** One week of classes with who booked. A trainer only gets their own classes, without phone numbers. */
export async function listClasses(session: Session, fromParam: string | null) {
  const from = daySchema.safeParse(fromParam).data ?? todayIn(session.timezone);
  const isTrainer = session.role === "TRAINER";
  const [classes, trainers] = await Promise.all([
    db.gymClass.findMany({
      where: { companyId: session.companyId, ...(isTrainer ? { trainer: { userId: session.userId } } : {}), startsAt: { gte: zonedTime(from, "00:00", session.timezone), lt: zonedTime(addDays(from, 7), "00:00", session.timezone) } },
      select: { ...select, bookings: { select: { client: { select: { id: true, name: true, phone: true } } }, orderBy: { createdAt: "asc" } } },
      orderBy: { startsAt: "asc" },
    }),
    staffOptions(session, true),
  ]);
  return { from, trainers, classes: classes.map(({ bookings, ...c }) => ({ ...c, day: dayIn(c.startsAt, session.timezone), clients: bookings.map((b) => (isTrainer ? { ...b.client, phone: null } : b.client)) })) };
}

export async function createClasses(session: Session, input: z.infer<typeof classInput>) {
  await assertStaff(session, input.trainerId);
  await assertLocation(session, input.locationId);
  const { day, time, weeks, ...data } = input;
  const first = zonedTime(day, time, session.timezone);
  if (first <= new Date()) throw new ApiError(400, "Choose a time in the future");
  await db.$transaction([
    db.gymClass.createMany({
      data: Array.from({ length: weeks }, (_, i) => ({ ...data, companyId: session.companyId, startsAt: zonedTime(addDays(day, i * 7), time, session.timezone) })),
    }),
    audit(db, session, "class.create", session.companyId, `${data.name}, ${day} ${time}, ${weeks}x`),
  ]);
}

/** Clients keep seeing a cancelled class, marked as cancelled. */
export async function cancelClass(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.gymClass.updateMany({ where: { id, companyId: session.companyId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (!count) throw new ApiError(404, "Class not found, or already cancelled");
    await audit(tx, session, "class.cancel", id);
  });
}

async function ownClient(session: Session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId } });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  return client;
}

/** The next two weeks for a client: places left and their own bookings, never other people's names. */
export async function listOwnClasses(session: Session) {
  const client = await ownClient(session);
  const now = new Date();
  const classes = await db.gymClass.findMany({
    where: { companyId: session.companyId, startsAt: { gt: now, lt: new Date(now.getTime() + 14 * 86_400_000) } },
    select: { ...select, _count: { select: { bookings: true } }, bookings: { where: { clientId: client.id }, select: { id: true } } },
    orderBy: { startsAt: "asc" },
  });
  return classes.map(({ _count, bookings, ...c }) => ({
    ...c, day: dayIn(c.startsAt, session.timezone), placesLeft: Math.max(0, c.capacity - _count.bookings), booked: bookings.length > 0,
  }));
}

export async function bookOwnClass(session: Session, classId: string) {
  const client = await ownClient(session);
  await db.$transaction(async (tx) => {
    // Lock the class, so two people can't take the last place.
    await tx.$queryRaw`SELECT "id" FROM "GymClass" WHERE "id" = ${classId} FOR UPDATE`;
    const gymClass = await tx.gymClass.findFirst({ where: { id: classId, companyId: session.companyId }, include: { bookings: { select: { clientId: true } } } });
    if (!gymClass || gymClass.cancelledAt || gymClass.startsAt <= new Date()) throw new ApiError(409, "This class can't be booked any more");
    if (gymClass.bookings.some((b) => b.clientId === client.id)) return;
    if (gymClass.ladiesOnly && client.gender !== "Female") throw new ApiError(403, "This is a ladies-only class. If your profile is wrong, ask the front desk to correct it.");
    if (gymClass.bookings.length >= gymClass.capacity) throw new ApiError(409, "This class is full");

    const day = toDate(dayIn(gymClass.startsAt, session.timezone));
    const covered = await tx.subscription.count({ where: { clientId: client.id, startDate: { lte: day }, endDate: { gte: day } } });
    if (!covered) throw new ApiError(403, "Your membership doesn't cover this date. Please renew first.");
    await tx.classBooking.create({ data: { companyId: session.companyId, classId, clientId: client.id } });
  });
}

export async function cancelOwnBooking(session: Session, classId: string) {
  const client = await ownClient(session);
  await db.classBooking.deleteMany({ where: { classId, clientId: client.id, companyId: session.companyId, class: { startsAt: { gt: new Date() } } } });
}
