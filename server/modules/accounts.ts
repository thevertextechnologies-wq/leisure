/** What each membership costs, what was paid for it, and what is left. Amounts are in minor units. */
import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { CreditEntry, Payment, Subscription } from "../generated/prisma/client.js";
import { audit } from "./audit.js";
import { addDays, toDay } from "./dates.js";

export type PeriodState = "ACTIVE" | "UPCOMING" | "ENDED";

/**
 * Money and credit pay the oldest membership first, then the next one. What is left over is the client's credit,
 * and the next renewal uses it by itself.
 */
export function accountOf(subscriptions: Subscription[], payments: Pick<Payment, "amount" | "voidedAt">[], credits: Pick<CreditEntry, "amount">[], today: string) {
  const received = payments.reduce((sum, p) => sum + (p.voidedAt ? 0 : p.amount), 0);
  const given = credits.reduce((sum, c) => sum + c.amount, 0);
  let left = received + given;
  const periods = [...subscriptions].sort((a, b) => a.startDate.getTime() - b.startDate.getTime()).map((s, i) => {
    const price = s.price * 100;
    const paid = Math.max(0, Math.min(left, price));
    left -= price;
    const [startDate, endDate] = [toDay(s.startDate), toDay(s.endDate)];
    const state: PeriodState = startDate > today ? "UPCOMING" : endDate < today ? "ENDED" : "ACTIVE";
    return { id: s.id, planName: s.planName, price: s.price, startDate, endDate, kind: i ? ("RENEWAL" as const) : ("NEW" as const), state, paid, due: price - paid };
  });
  const last = periods.at(-1);
  const credit = Math.max(0, left);
  return {
    periods,
    received,
    /** Positive: the client owes this. Negative: credit. */
    balance: left === 0 ? 0 : -left,
    /** The renewal to expect, at the same price, less the credit that is already there. */
    next: last ? { on: addDays(last.endDate, 1), amount: Math.max(0, last.price * 100 - credit) } : null,
  };
}
export type Account = ReturnType<typeof accountOf>;

/** The running membership, else the one that starts next, else the last one. */
export const currentPeriod = (account: Account) => account.periods.find((p) => p.state === "ACTIVE") ?? account.periods.find((p) => p.state === "UPCOMING") ?? account.periods.at(-1) ?? null;

export const accountParts = { subscriptions: true, payments: { select: { amount: true, voidedAt: true } }, credits: { select: { amount: true } } } as const;

export const creditInput = z.object({
  /** Negative takes credit away. */
  amount: z.number("Enter an amount").min(-1_000_000).max(1_000_000).refine((v) => v !== 0, "Enter an amount").refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals"),
  reason: z.string().trim().min(2, "Enter a reason").max(200),
});

/** Credit without money: a gift, a correction or a refund. */
export async function addCredit(session: Session, clientId: string, input: z.infer<typeof creditInput>) {
  await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id: clientId, companyId: session.companyId }, select: { name: true } });
    if (!client) throw new ApiError(404, "Client not found");
    const amount = Math.round(input.amount * 100);
    await tx.creditEntry.create({ data: { companyId: session.companyId, clientId, amount, reason: input.reason, byName: session.name } });
    await audit(tx, session, "credit.add", clientId, `${client.name} ${session.currency} ${(amount / 100).toFixed(2)}, ${input.reason}`);
  });
}
