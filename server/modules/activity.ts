/** Who did what, for the owner. */
import type { Session } from "../auth/session.js";
import { db } from "../db.js";

export async function listActivity(session: Session, before: string | null) {
  const until = before ? new Date(before) : null;
  const rows = await db.auditLog.findMany({
    where: { companyId: session.companyId, ...(until && !Number.isNaN(until.getTime()) ? { createdAt: { lt: until } } : {}) },
    select: { id: true, action: true, detail: true, createdAt: true, user: { select: { name: true, photoUrl: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows;
}
