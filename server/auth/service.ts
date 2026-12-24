import { z } from "zod";
import { db } from "../db.js";
import { ApiError, isUniqueViolation } from "../errors.js";
import { audit } from "../modules/audit.js";
import { checkPassword, hashPassword, ownerPasswordSchema, passwordSchema } from "./passwords.js";
import { startSession, type Session } from "./session.js";
import { checkSecondStep } from "./two-step.js";

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

export const loginInput = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password").max(200), code: z.string().trim().max(20).optional() });

/** The owner sees failed sign-ins in the activity log; a client's typing mistakes stay out of it. */
async function noteFailure(user: { id: string; memberships: { companyId: string; role: string }[] }, device: string) {
  const work = user.memberships.find((m) => m.role !== "CLIENT");
  if (work) await db.auditLog.create({ data: { companyId: work.companyId, userId: user.id, action: "auth.login.failed", entityId: user.id, detail: device } });
}

/** The session cookie, or null when the code from the authenticator app is still needed. */
export async function login(input: z.infer<typeof loginInput>, device: string) {
  const user = await db.user.findUnique({
    where: { email: input.email },
    include: { memberships: { where: { isActive: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!(await checkPassword(input.password, user?.passwordHash)) || !user) {
    if (user) await noteFailure(user, device);
    throw new ApiError(401, "Wrong email or password");
  }
  const membership = user.memberships[0];
  if (!membership) throw new ApiError(403, "This account is not active. Please contact the front desk.");

  if (user.totpEnabledAt) {
    if (!input.code) return null;
    await checkSecondStep(user, input.code).catch(async (error: unknown) => {
      await noteFailure(user, device);
      throw error;
    });
  }

  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
    db.auditLog.create({ data: { companyId: membership.companyId, userId: user.id, action: "auth.login", entityId: user.id, detail: device } }),
  ]);
  return startSession(user.id, membership.id, device);
}

/** The devices this person is signed in on. */
export async function listDevices(session: Session) {
  const rows = await db.authSession.findMany({
    where: { userId: session.userId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, device: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(({ id, ...r }) => ({ ...r, current: id === session.sessionId }));
}

export async function signOutOtherDevices(session: Session) {
  await db.authSession.updateMany({ where: { userId: session.userId, revokedAt: null, id: { not: session.sessionId } }, data: { revokedAt: new Date() } });
}

export const ownAccountInput = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  email: emailSchema,
  currentPassword: z.string().min(1, "Enter your current password").max(200),
});

/** The owner changes their own name and sign-in email. A client's email is managed by the owner. */
export async function updateOwnAccount(session: Session, { currentPassword, ...data }: z.infer<typeof ownAccountInput>) {
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (!(await checkPassword(currentPassword, user.passwordHash))) throw new ApiError(400, "Your current password is not correct");
  await db.$transaction([db.user.update({ where: { id: user.id }, data }), audit(db, session, "auth.account", user.id)]).catch((error: unknown) => {
    if (isUniqueViolation(error)) throw new ApiError(409, "This email is already used by another login");
    throw error;
  });
}

export const changePasswordInput = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string() });

export async function changePassword(session: Session, input: z.infer<typeof changePasswordInput>) {
  const newPassword = (session.role === "OWNER" ? ownerPasswordSchema : passwordSchema).parse(input.newPassword);
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (!(await checkPassword(input.currentPassword, user.passwordHash))) {
    throw new ApiError(400, "Your current password is not correct");
  }
  if (newPassword === input.currentPassword) throw new ApiError(400, "Choose a password you haven't used here");

  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    }),
    db.authSession.updateMany({
      where: { userId: user.id, revokedAt: null, id: { not: session.sessionId } },
      data: { revokedAt: new Date() },
    }),
  ]);
}
