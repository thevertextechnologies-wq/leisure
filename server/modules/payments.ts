import { z } from "zod";
import { countries, paymentMethods } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { Payment } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { membershipOf } from "./clients.js";
import { daySchema, toDate, toDay, todayIn } from "./dates.js";

type Method = keyof typeof paymentMethods;

export const paymentInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  amount: z.number("Enter an amount").positive("Enter an amount").max(1_000_000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals"),
  method: z.enum(Object.keys(paymentMethods) as [Method, ...Method[]]),
  description: z.string().trim().max(200).transform((v) => v || "Membership").default("Membership"),
  paidOn: z.preprocess((v) => v || undefined, daySchema.optional()),
});

const shape = (p: Payment) => ({
  id: p.id, number: p.number, amount: p.amount, vat: p.vat, currency: p.currency, method: p.method,
  description: p.description, paidOn: toDay(p.paidOn), voided: p.voidedAt !== null,
});

/** VAT already contained in a price that includes it. */
export const includedVat = (amount: number, percent: number) => Math.round((amount * percent) / (100 + percent));

export async function listPayments(session: Session) {
  const [payments, charged, paid, clients] = await Promise.all([
    db.payment.findMany({ where: { companyId: session.companyId }, include: { client: { select: { id: true, name: true } } }, orderBy: { number: "desc" }, take: 200 }),
    db.subscription.groupBy({ by: ["clientId"], where: { companyId: session.companyId }, _sum: { price: true } }),
    db.payment.groupBy({ by: ["clientId"], where: { companyId: session.companyId, voidedAt: null }, _sum: { amount: true } }),
    db.client.findMany({ where: { companyId: session.companyId, status: "ACTIVE" }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" } }),
  ]);
  const paidBy = new Map(paid.map((p) => [p.clientId, p._sum.amount ?? 0]));
  const owing = charged
    .map((c) => ({ clientId: c.clientId, balance: (c._sum.price ?? 0) * 100 - (paidBy.get(c.clientId) ?? 0) }))
    .filter((c) => c.balance > 0);
  const names = await db.client.findMany({ where: { id: { in: owing.map((o) => o.clientId) }, companyId: session.companyId }, select: { id: true, name: true, phone: true } });
  const byId = new Map(names.map((n) => [n.id, n]));
  return {
    clients,
    payments: payments.map((p) => ({ ...shape(p), client: p.client })),
    owing: owing.map((o) => ({ ...byId.get(o.clientId)!, balance: o.balance })).sort((a, b) => b.balance - a.balance),
  };
}

export const clientPayments = async (session: Session, clientId: string) =>
  (await db.payment.findMany({ where: { clientId, companyId: session.companyId }, orderBy: { number: "desc" } })).map(shape);

/** What the client owes, in minor units. Negative means they paid in advance. */
export async function balanceOf(session: Session, clientId: string) {
  const where = { clientId, companyId: session.companyId };
  const [charged, paid] = await Promise.all([
    db.subscription.aggregate({ where, _sum: { price: true } }),
    db.payment.aggregate({ where: { ...where, voidedAt: null }, _sum: { amount: true } }),
  ]);
  return (charged._sum.price ?? 0) * 100 - (paid._sum.amount ?? 0);
}

export type Taking = { plan: string | null; from: string | null; until: string | null; trainer: string | null; training: string[] };

export async function createPayment(session: Session, input: z.infer<typeof paymentInput>) {
  const today = todayIn(session.timezone);
  if (input.paidOn && input.paidOn > today) throw new ApiError(400, "The payment date can't be in the future");
  return db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({
      where: { id: input.clientId, companyId: session.companyId },
      include: { subscriptions: true, trainer: { select: { name: true } }, training: { select: { title: true }, orderBy: { startsAt: "desc" }, take: 20 } },
    });
    if (!client) throw new ApiError(404, "Client not found");
    // The increment locks the company row, so receipt numbers are unique and have no gaps.
    const company = await tx.company.update({ where: { id: session.companyId }, data: { receiptCounter: { increment: 1 } } });
    const amount = Math.round(input.amount * 100);
    const percent = company.trn ? (countries[company.country as keyof typeof countries]?.vatPercent ?? 0) : 0;
    const membership = membershipOf(client.subscriptions, today);
    const withTraining = session.modules.includes("training");
    const taking: Taking = {
      plan: membership.planName, from: membership.startDate, until: membership.endDate,
      trainer: withTraining ? (client.trainer?.name ?? null) : null,
      training: withTraining ? [...new Set(client.training.map((s) => s.title))].slice(0, 4) : [],
    };
    const payment = await tx.payment.create({
      data: {
        companyId: company.id, clientId: client.id, number: company.receiptCounter, amount, vat: includedVat(amount, percent),
        trn: percent ? company.trn : null, currency: company.currency, method: input.method, description: input.description, taking,
        paidOn: toDate(input.paidOn ?? today),
      },
    });
    await audit(tx, session, "payment.create", payment.id, `#${payment.number} ${client.name} ${company.currency} ${(amount / 100).toFixed(2)}`);
    return { id: payment.id };
  });
}

export async function voidPayment(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.payment.updateMany({ where: { id, companyId: session.companyId, voidedAt: null }, data: { voidedAt: new Date() } });
    if (!count) throw new ApiError(404, "Payment not found, or already cancelled");
    await audit(tx, session, "payment.void", id);
  });
}

export async function getReceipt(session: Session, id: string) {
  const payment = await db.payment.findFirst({
    where: { id, companyId: session.companyId, ...(session.role === "CLIENT" ? { client: { userId: session.userId } } : {}) },
    include: { client: { select: { name: true, photoUrl: true } }, company: { select: { name: true, address: true, phone: true, logoUrl: true } } },
  });
  if (!payment) throw new ApiError(404, "Receipt not found");
  return { ...shape(payment), trn: payment.trn, clientName: payment.client.name, clientPhotoUrl: payment.client.photoUrl, taking: payment.taking as Taking | null, organization: payment.company };
}
