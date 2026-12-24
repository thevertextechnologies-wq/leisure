/** Sign-in accounts for clients and staff. One person has one login, whichever organizations they belong to. */
import { roleRank, type Role } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { twoStepOff } from "../auth/two-step.js";
import type { Tx } from "../db.js";
import { ApiError, isUniqueViolation } from "../errors.js";

export const emailTaken = (error: unknown): never => {
  if (isUniqueViolation(error)) throw new ApiError(409, "This email is already used by another login");
  throw error;
};

/** Nobody may take over a login that has the same or more rights, in any organization. */
async function assertOutranks(tx: Tx, session: Session, userId: string) {
  const memberships = await tx.organizationMember.findMany({ where: { userId } });
  if (memberships.some((m) => roleRank[m.role] >= roleRank[session.role])) {
    throw new ApiError(403, "You don't have permission to change this person's login");
  }
}

/** If the person already has a login in another organization it is linked, and its password stays as it is. */
export async function createLogin(tx: Tx, session: Session, person: { name: string; email: string | null; role: Role }, passwordHash: string) {
  if (!person.email) throw new ApiError(400, "Add an email address first: it is used to sign in");
  if (roleRank[person.role] >= roleRank[session.role]) throw new ApiError(403, "You can't create a login with this role");
  const existing = await tx.user.findUnique({ where: { email: person.email }, include: { memberships: true } });
  if (existing?.memberships.some((m) => m.role === "OWNER" || m.companyId === session.companyId)) {
    throw new ApiError(409, "This email is already used by another login");
  }
  const user = existing ?? (await tx.user.create({ data: { name: person.name, email: person.email, passwordHash, mustChangePassword: true } }));
  await tx.organizationMember.create({ data: { userId: user.id, companyId: session.companyId, role: person.role } });
  return { userId: user.id, outcome: existing ? ("linked" as const) : ("created" as const) };
}

/** Also the way back in for someone who lost their phone: two-step sign-in is switched off. */
export async function resetLogin(tx: Tx, session: Session, userId: string, passwordHash: string) {
  await assertOutranks(tx, session, userId);
  await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: true, ...twoStepOff } });
  await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Keeps the login in step with the person's record. Inactive people lose access to this organization at once. */
export async function syncLogin(tx: Tx, session: Session, userId: string, person: { name: string; email?: string | null; isActive: boolean }) {
  if (!person.email) throw new ApiError(400, "This person signs in with their email, so it can't be empty");
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.email !== person.email || user.name !== person.name) {
    await assertOutranks(tx, session, userId);
    await tx.user.update({ where: { id: userId }, data: { name: person.name, email: person.email } });
    await tx.client.updateMany({ where: { userId }, data: { email: person.email } });
    await tx.staff.updateMany({ where: { userId }, data: { email: person.email } });
  }
  await tx.organizationMember.updateMany({ where: { userId, companyId: session.companyId }, data: { isActive: person.isActive } });
}

/** Removes access to this organization; the login itself goes when no organization is left. Returns the picture to delete then. */
export async function removeLogin(tx: Tx, session: Session, userId: string) {
  await tx.organizationMember.deleteMany({ where: { userId, companyId: session.companyId } });
  const user = await tx.user.findFirst({ where: { id: userId, memberships: { none: {} } } });
  if (!user) return null;
  await tx.user.delete({ where: { id: userId } });
  return user.photoPublicId;
}
