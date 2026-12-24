/** The people who work in the active organization: its owner and everyone with a staff login. */
import { TEAM } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";

export async function listTeam(session: Session) {
  const rows = await db.organizationMember.findMany({
    where: { companyId: session.companyId, isActive: true, role: { in: TEAM } },
    select: { role: true, user: { select: { id: true, name: true, photoUrl: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map(({ role, user }) => ({ ...user, role, isMe: user.id === session.userId }));
}

export async function assertTeam(session: Session, userIds: string[]) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return ids;
  const found = await db.organizationMember.count({ where: { companyId: session.companyId, isActive: true, role: { in: TEAM }, userId: { in: ids } } });
  if (found !== ids.length) throw new ApiError(400, "Choose people from your team");
  return ids;
}
