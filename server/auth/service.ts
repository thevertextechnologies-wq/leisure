import { z } from "zod";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { checkPassword, hashPassword, ownerPasswordSchema, passwordSchema } from "./passwords.js";
import { startSession, type Session } from "./session.js";

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

export const loginInput = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password").max(200) });

export async function login(input: z.infer<typeof loginInput>) {
  const user = await db.user.findUnique({
    where: { email: input.email },
    include: { memberships: { where: { isActive: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!(await checkPassword(input.password, user?.passwordHash)) || !user) {
    throw new ApiError(401, "Wrong email or password");
  }
  const membership = user.memberships[0];
  if (!membership) throw new ApiError(403, "This account is not active. Please contact the front desk.");

  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return startSession(user.id, membership.id);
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
