/** Personal training: each client's trainer, goal, workout plan and sessions. */
import { z } from "zod";
import { DESK } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { TrainingSession } from "../generated/prisma/client.js";
import { addDays, dayIn, daySchema, todayIn, zonedTime } from "./dates.js";
import { assertStaff, staffOptions } from "./staff.js";

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const trainingInput = z.object({
  clientId: z.string().min(1, "Choose a client").max(100),
  trainerId: text(100),
  title: z.string().trim().min(2, "Enter a title").max(120),
  day: daySchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time"),
  durationMinutes: z.number().int().min(10, "At least 10 minutes").max(480),
  status: z.enum(["PLANNED", "DONE", "MISSED"]).default("PLANNED"),
  notes: text(2000),
  weightKg: z.number().min(20, "Enter a weight in kg").max(400, "Enter a weight in kg").nullish(),
});
export const trainingPlanInput = z.object({ goal: text(200), trainingPlan: text(6000), trainerId: text(100) });

const isTrainer = (session: Session) => !DESK.includes(session.role);
/** A trainer works with the clients assigned to them. */
const visibleClients = (session: Session) => ({ companyId: session.companyId, ...(isTrainer(session) ? { trainer: { userId: session.userId } } : {}) });
const visibleSessions = (session: Session) => ({ companyId: session.companyId, ...(isTrainer(session) ? { trainer: { userId: session.userId } } : {}) });

const shape = (s: TrainingSession, timezone: string) => ({
  id: s.id, title: s.title, startsAt: s.startsAt, day: dayIn(s.startsAt, timezone), durationMinutes: s.durationMinutes, status: s.status, notes: s.notes, weightKg: s.weightKg,
});

export async function listTraining(session: Session, fromParam: string | null) {
  const { timezone } = session;
  const from = daySchema.safeParse(fromParam).data ?? todayIn(timezone);
  const [sessions, clients, trainers] = await Promise.all([
    db.trainingSession.findMany({
      where: { ...visibleSessions(session), startsAt: { gte: zonedTime(from, "00:00", timezone), lt: zonedTime(addDays(from, 7), "00:00", timezone) } },
      include: { client: { select: { id: true, name: true, photoUrl: true } }, trainer: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    }),
    db.client.findMany({
      where: { ...visibleClients(session), status: "ACTIVE" },
      select: { id: true, name: true, photoUrl: true, goal: true, trainingPlan: true, trainerId: true },
      orderBy: { name: "asc" },
    }),
    staffOptions(session, true),
  ]);
  return { sessions: sessions.map((s) => ({ ...shape(s, timezone), client: s.client, trainer: s.trainer })), clients, trainers };
}

/** For the client's profile and their own portal: newest first. */
export async function clientTraining(session: Session, clientId: string) {
  if (!session.modules.includes("training")) return [];
  const rows = await db.trainingSession.findMany({
    where: { clientId, companyId: session.companyId },
    include: { trainer: { select: { id: true, name: true } } },
    orderBy: { startsAt: "desc" },
    take: 100,
  });
  return rows.map((s) => ({ ...shape(s, session.timezone), trainer: s.trainer }));
}

export async function saveTraining(session: Session, id: string | null, input: z.infer<typeof trainingInput>) {
  const { day, time, trainerId, ...data } = input;
  if (!(await db.client.count({ where: { id: data.clientId, ...visibleClients(session) } }))) throw new ApiError(404, "Client not found");
  let trainer = trainerId ?? null;
  if (isTrainer(session)) {
    const own = await db.staff.findFirst({ where: { userId: session.userId, companyId: session.companyId } });
    if (!own) throw new ApiError(403, "Your staff record was not found. Ask your manager.");
    trainer = own.id;
  } else {
    await assertStaff(session, trainer);
  }
  const values = { ...data, trainerId: trainer, startsAt: zonedTime(day, time, session.timezone) };
  if (values.status === "DONE" && values.startsAt > new Date()) throw new ApiError(400, "A session in the future can't be done yet");
  if (!id) {
    await db.trainingSession.create({ data: { ...values, companyId: session.companyId } });
    return;
  }
  const { count } = await db.trainingSession.updateMany({ where: { id, ...visibleSessions(session) }, data: values });
  if (!count) throw new ApiError(404, "Session not found");
}

export async function deleteTraining(session: Session, id: string) {
  const { count } = await db.trainingSession.deleteMany({ where: { id, ...visibleSessions(session) } });
  if (!count) throw new ApiError(404, "Session not found");
}

/** Goal and workout plan. Only the front desk chooses the trainer. */
export async function savePlan(session: Session, clientId: string, { trainerId, ...plan }: z.infer<typeof trainingPlanInput>) {
  if (!isTrainer(session)) await assertStaff(session, trainerId);
  const { count } = await db.client.updateMany({
    where: { id: clientId, ...visibleClients(session) },
    data: { ...plan, ...(isTrainer(session) || trainerId === undefined ? {} : { trainerId }) },
  });
  if (!count) throw new ApiError(404, "Client not found");
}
