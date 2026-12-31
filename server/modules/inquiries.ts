/** People who asked about a membership and are not clients yet: who came on which day, and what became of it. */
import { z } from "zod";
import { inquirySources } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { Inquiry } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { addDays, daySchema, toDate, toDay, todayIn } from "./dates.js";

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
export const inquiryInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120),
  phone: text(30),
  source: z.enum(inquirySources),
  interest: text(200),
  notes: text(1000),
  askedOn: z.preprocess((v) => v || undefined, daySchema.optional()),
});
export const inquiryStatusInput = z.object({ status: z.enum(["OPEN", "JOINED", "LOST"]) });

const shape = ({ companyId: _companyId, askedOn, ...i }: Inquiry) => ({ ...i, askedOn: toDay(askedOn) });

export const listInquiries = async ({ companyId }: Session) =>
  (await db.inquiry.findMany({ where: { companyId }, orderBy: [{ askedOn: "desc" }, { createdAt: "desc" }], take: 3000 })).map(shape);

export async function saveInquiry(session: Session, id: string | null, input: z.infer<typeof inquiryInput>) {
  const { companyId } = session;
  const today = todayIn(session.timezone);
  const askedOn = input.askedOn ?? today;
  if (askedOn > today) throw new ApiError(400, "The day of the inquiry can't be in the future");
  const data = { name: input.name, phone: input.phone ?? null, source: input.source, interest: input.interest ?? null, notes: input.notes ?? null, askedOn: toDate(askedOn) };
  return db.$transaction(async (tx) => {
    if (id && !(await tx.inquiry.updateMany({ where: { id, companyId }, data })).count) throw new ApiError(404, "Inquiry not found");
    const saved = id ?? (await tx.inquiry.create({ data: { ...data, companyId, byName: session.name } })).id;
    await audit(tx, session, id ? "inquiry.update" : "inquiry.create", saved, input.name);
    return { id: saved };
  });
}

export async function setInquiryStatus({ companyId }: Session, id: string, status: Inquiry["status"]) {
  const { count } = await db.inquiry.updateMany({ where: { id, companyId }, data: { status } });
  if (!count) throw new ApiError(404, "Inquiry not found");
}

export async function deleteInquiry(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const inquiry = await tx.inquiry.findFirst({ where: { id, companyId: session.companyId } });
    if (!inquiry) throw new ApiError(404, "Inquiry not found");
    await tx.inquiry.delete({ where: { id } });
    await audit(tx, session, "inquiry.delete", id, inquiry.name);
  });
}

/** For the Command Centre: the last 7 days, and who asked today. */
export async function getInquiries({ companyId, timezone }: Session) {
  const today = todayIn(timezone);
  const from = addDays(today, -6);
  const [week, open] = await Promise.all([
    db.inquiry.findMany({ where: { companyId, askedOn: { gte: toDate(from) } }, orderBy: { createdAt: "desc" } }),
    db.inquiry.count({ where: { companyId, status: "OPEN" } }),
  ]);
  const rows = week.map(shape);
  const latest = rows.filter((i) => i.askedOn === today);
  return {
    today: latest.length,
    open,
    days: Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({ day, count: rows.filter((i) => i.askedOn === day).length })),
    latest: latest.slice(0, 6).map(({ id, name, phone, interest }) => ({ id, name, phone, interest })),
  };
}
