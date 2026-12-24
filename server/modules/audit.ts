import type { Session } from "../auth/session.js";
import type { Tx } from "../db.js";

export const audit = (tx: Tx, session: Session, action: string, entityId: string, detail?: string) =>
  tx.auditLog.create({ data: { companyId: session.companyId, userId: session.userId, action, entityId, detail } });
