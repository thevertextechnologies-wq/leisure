import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { addDays, toDate, todayIn, zonedTime } from "./dates.js";

const MONTHS = 6;
const VISIT_DAYS = 30;

/** Six months of income, new clients and renewals, and this month's payment methods. */
export async function getGrowth(session: Session) {
  const { companyId, timezone } = session;
  const today = todayIn(timezone);
  const [year, month] = today.split("-").map(Number);
  const months = Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(year, month - MONTHS + i, 1)).toISOString().slice(0, 7));
  const monthStart = toDate(`${today.slice(0, 7)}-01`);

  const [income, joined, renewed, methods] = await Promise.all([
    db.$queryRaw<{ month: string; amount: number; vat: number }[]>`
      SELECT to_char("paidOn", 'YYYY-MM') AS month, SUM("amount")::float8 AS amount, SUM("vat")::float8 AS vat
      FROM "Payment" WHERE "companyId" = ${companyId} AND "voidedAt" IS NULL AND "paidOn" >= ${toDate(`${months[0]}-01`)} GROUP BY 1`,
    db.$queryRaw<{ month: string; count: number }[]>`
      SELECT to_char("joinedOn", 'YYYY-MM') AS month, COUNT(*)::int AS count
      FROM "Client" WHERE "companyId" = ${companyId} AND "joinedOn" >= ${toDate(`${months[0]}-01`)} GROUP BY 1`,
    db.$queryRaw<{ month: string; count: number }[]>`
      SELECT to_char(s."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone}, 'YYYY-MM') AS month, COUNT(*)::int AS count
      FROM "Subscription" s WHERE s."companyId" = ${companyId} AND s."createdAt" >= ${zonedTime(`${months[0]}-01`, "00:00", timezone)}
        AND EXISTS (SELECT 1 FROM "Subscription" e WHERE e."clientId" = s."clientId" AND e."startDate" < s."startDate") GROUP BY 1`,
    db.payment.groupBy({ by: ["method"], where: { companyId, voidedAt: null, paidOn: { gte: monthStart } }, _sum: { amount: true } }),
  ]);
  return {
    months: months.map((m) => {
      const row = income.find((i) => i.month === m);
      return { month: m, amount: row?.amount ?? 0, vat: row?.vat ?? 0, joined: joined.find((j) => j.month === m)?.count ?? 0, renewed: renewed.find((j) => j.month === m)?.count ?? 0 };
    }),
    methods: methods.map((m) => ({ method: m.method, amount: m._sum.amount ?? 0 })).sort((a, b) => b.amount - a.amount),
  };
}

export async function getReports(session: Session) {
  const { companyId, timezone } = session;
  const visitsFrom = zonedTime(addDays(todayIn(timezone), 1 - VISIT_DAYS), "00:00", timezone);
  const [growth, hours, visitors] = await Promise.all([
    getGrowth(session),
    // checkedInAt is stored as UTC without a zone, hence the double conversion.
    db.$queryRaw<{ hour: number; count: number }[]>`
      SELECT EXTRACT(HOUR FROM "checkedInAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone})::int AS hour, COUNT(*)::int AS count
      FROM "CheckIn" WHERE "companyId" = ${companyId} AND "checkedInAt" >= ${visitsFrom} GROUP BY 1 ORDER BY 1`,
    db.checkIn.groupBy({ by: ["clientId"], where: { companyId, checkedInAt: { gte: visitsFrom } } }),
  ]);
  return {
    ...growth,
    hours,
    visits: hours.reduce((sum, h) => sum + h.count, 0),
    visitors: visitors.length,
    visitDays: VISIT_DAYS,
  };
}
