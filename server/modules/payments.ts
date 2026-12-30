import { z } from "zod";
import { countries, paymentMethods } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError } from "../errors.js";
import type { Payment } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { accountOf, accountParts, currentPeriod } from "./accounts.js";
import { addDays, daySchema, toDate, toDay, todayIn } from "./dates.js";

type Method = keyof typeof paymentMethods;

export const paymentInput = z.object({
  clientId: z.string().min(1, "Choose a client"),
  amount: z.number("Enter an amount").positive("Enter an amount").max(1_000_000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals"),
  method: z.enum(Object.keys(paymentMethods) as [Method, ...Method[]]),
  description: z.string().trim().max(200).transform((v) => v || "Membership").default("Membership"),
  paidOn: z.preprocess((v) => v || undefined, daySchema.optional()),
});
/** Taken together with a new membership: the client is known. */
export const firstPaymentInput = paymentInput.omit({ clientId: true });

const shape = (p: Payment) => ({
  id: p.id, number: p.number, amount: p.amount, vat: p.vat, currency: p.currency, method: p.method,
  description: p.description, paidOn: toDay(p.paidOn), voided: p.voidedAt !== null,
});

/** VAT already contained in a price that includes it. */
export const includedVat = (amount: number, percent: number) => Math.round((amount * percent) / (100 + percent));

export async function listPayments(session: Session) {
  const today = todayIn(session.timezone);
  const [payments, clients] = await Promise.all([
    db.payment.findMany({ where: { companyId: session.companyId }, include: { client: { select: { id: true, name: true } } }, orderBy: { number: "desc" }, take: 200 }),
    db.client.findMany({ where: { companyId: session.companyId }, select: { id: true, name: true, phone: true, status: true, ...accountParts }, orderBy: { name: "asc" } }),
  ]);
  const accounts = clients.map(({ id, name, phone, status, ...parts }) => {
    const account = accountOf(parts.subscriptions, parts.payments, parts.credits, today);
    // The last membership: it holds the open money and the final day.
    const period = account.periods.at(-1) ?? null;
    return { id, name, phone, active: status === "ACTIVE", period, end: period?.endDate ?? null, received: account.received, balance: account.balance, next: status === "ACTIVE" ? account.next : null };
  });
  const month = addDays(today, 30);
  const sum = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);
  return {
    clients: accounts.filter((a) => a.active).map(({ id, name, phone }) => ({ id, name, phone })),
    payments: payments.map((p) => ({ ...shape(p), kind: (p.taking as Taking | null)?.kind ?? null, client: p.client })),
    owing: accounts.filter((a) => a.balance > 0).map(({ id, name, phone, balance }) => ({ id, name, phone, balance })).sort((a, b) => b.balance - a.balance),
    /** Every client with a membership or money, the first to end on top. */
    accounts: accounts.filter((a) => a.period || a.balance || a.received).sort((a, b) => (a.end ?? "9").localeCompare(b.end ?? "9")),
    totals: {
      received: sum(accounts.map((a) => a.received)),
      due: sum(accounts.map((a) => Math.max(0, a.balance))),
      credit: sum(accounts.map((a) => Math.max(0, -a.balance))),
      /** From memberships that end within 30 days, if they renew at the same price. */
      expected: sum(accounts.map((a) => (a.next && a.end! >= today && a.end! <= month ? a.next.amount : 0))),
      /** Ended and not renewed: what a renewal would bring. */
      lapsed: sum(accounts.map((a) => (a.next && a.end! < today ? a.next.amount : 0))),
    },
  };
}

export const clientPayments = async (session: Session, clientId: string) =>
  (await db.payment.findMany({ where: { clientId, companyId: session.companyId }, orderBy: { number: "desc" } })).map(shape);

/** Kept with the payment. Receipts from before December 2026 have only the first five. */
export type Taking = {
  plan: string | null; from: string | null; until: string | null; trainer: string | null; training: string[];
  kind?: "NEW" | "RENEWAL" | null; price?: number | null; due?: number; credit?: number; receivedBy?: string;
  /** Paid for this membership before this payment. */
  before?: number;
};

export async function createPayment(session: Session, input: z.infer<typeof paymentInput>) {
  return db.$transaction((tx) => addPayment(tx, session, input));
}

export async function addPayment(tx: Tx, session: Session, input: z.infer<typeof paymentInput>) {
  const today = todayIn(session.timezone);
  if (input.paidOn && input.paidOn > today) throw new ApiError(400, "The payment date can't be in the future");
  // The increment locks the company row, so receipt numbers are unique and have no gaps.
  const company = await tx.company.update({ where: { id: session.companyId }, data: { receiptCounter: { increment: 1 } } });
  const client = await tx.client.findFirst({
    where: { id: input.clientId, companyId: session.companyId },
    include: { ...accountParts, trainer: { select: { name: true } }, training: { select: { title: true }, orderBy: { startsAt: "desc" }, take: 20 } },
  });
  if (!client) throw new ApiError(404, "Client not found");
  const amount = Math.round(input.amount * 100);
  const percent = company.trn ? (countries[company.country as keyof typeof countries]?.vatPercent ?? 0) : 0;
  // The receipt names the membership this money goes to: the oldest one not paid yet, else the running one.
  const before = accountOf(client.subscriptions, client.payments, client.credits, today);
  const period = before.periods.find((p) => p.due > 0) ?? currentPeriod(before);
  const balance = before.balance - amount;
  const withTraining = session.modules.includes("training");
  const taking: Taking = {
    plan: period?.planName ?? null, from: period?.startDate ?? null, until: period?.endDate ?? null,
    kind: period?.kind ?? null, price: period ? period.price * 100 : null, before: period?.paid ?? 0, due: Math.max(0, balance), credit: Math.max(0, -balance), receivedBy: session.name,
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
    include: { client: { select: { name: true, photoUrl: true, phone: true, joinedOn: true } }, company: { select: { name: true, nameAr: true, address: true, phone: true, phone2: true, logoUrl: true, receiptNote: true } } },
  });
  if (!payment) throw new ApiError(404, "Receipt not found");
  let taking = payment.taking as Taking | null;
  if (!taking && payment.description === "Membership") {
    // Receipts from before the membership was kept with the payment: name it only when there is no doubt which one it was.
    const [period, other] = await db.subscription.findMany({ where: { clientId: payment.clientId, companyId: session.companyId, startDate: { lte: payment.paidOn }, endDate: { gte: payment.paidOn } }, select: { planName: true, startDate: true, endDate: true }, take: 2 });
    if (period && !other) taking = { plan: period.planName, from: toDay(period.startDate), until: toDay(period.endDate), trainer: null, training: [] };
  }
  return { ...shape(payment), trn: payment.trn, clientId: payment.clientId, clientName: payment.client.name, clientPhotoUrl: payment.client.photoUrl, clientPhone: payment.client.phone, clientJoinedOn: toDay(payment.client.joinedOn), taking, organization: payment.company };
}
