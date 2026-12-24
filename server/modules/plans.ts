import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError, isUniqueViolation } from "../errors.js";
import { audit } from "./audit.js";

export const planInput = z.object({
  name: z.string().trim().min(2, "Enter a plan name").max(80),
  description: z.string().trim().max(300).transform((v) => v || null).nullish(),
  price: z.number("Enter a price").int("Use a whole number").min(0).max(100_000_000),
  durationMonths: z.number("Enter the duration").int().min(1, "At least 1 month").max(60, "At most 60 months"),
  isActive: z.boolean().default(true),
});

const nameTaken = (error: unknown): never => {
  if (isUniqueViolation(error)) throw new ApiError(409, "A plan with this name already exists");
  throw error;
};

export const listPlans = (session: Session) =>
  db.membershipPlan.findMany({
    where: { companyId: session.companyId },
    select: { id: true, name: true, description: true, price: true, durationMonths: true, isActive: true, _count: { select: { subscriptions: true } } },
    orderBy: [{ isActive: "desc" }, { durationMonths: "asc" }, { price: "asc" }],
  });

export async function createPlan(session: Session, input: z.infer<typeof planInput>) {
  return db
    .$transaction(async (tx) => {
      const plan = await tx.membershipPlan.create({ data: { ...input, companyId: session.companyId } });
      await audit(tx, session, "plan.create", plan.id, plan.name);
      return { id: plan.id };
    })
    .catch(nameTaken);
}

export async function updatePlan(session: Session, id: string, input: z.infer<typeof planInput>) {
  await db
    .$transaction(async (tx) => {
      const { count } = await tx.membershipPlan.updateMany({ where: { id, companyId: session.companyId }, data: input });
      if (!count) throw new ApiError(404, "Plan not found");
      await audit(tx, session, "plan.update", id, input.name);
    })
    .catch(nameTaken);
}

export async function deletePlan(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const plan = await tx.membershipPlan.findFirst({
      where: { id, companyId: session.companyId },
      include: { _count: { select: { subscriptions: true } } },
    });
    if (!plan) throw new ApiError(404, "Plan not found");
    if (plan._count.subscriptions) throw new ApiError(409, "Clients have used this plan. Turn it off instead of deleting it.");
    await tx.membershipPlan.delete({ where: { id } });
    await audit(tx, session, "plan.delete", id, plan.name);
  });
}
