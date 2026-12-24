/** Lost owner password: set SEED_OWNER_PASSWORD in .env.local, then `npm run owner:password`. */
import { config } from "dotenv";
config({ path: ".env.local", override: false, quiet: true });

const { db } = await import("../server/db.js");
const { twoStepOff } = await import("../server/auth/two-step.js");
const { hashPassword, ownerPasswordSchema } = await import("../server/auth/passwords.js");

try {
  const passwordHash = await hashPassword(ownerPasswordSchema.parse(process.env.SEED_OWNER_PASSWORD));
  const owner = await db.organizationMember.findFirstOrThrow({ where: { role: "OWNER" }, include: { user: true } });
  await db.$transaction([
    db.user.update({ where: { id: owner.userId }, data: { passwordHash, ...twoStepOff } }),
    db.authSession.updateMany({ where: { userId: owner.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  console.log(`Password updated for ${owner.user.email} and two-step sign-in switched off; all their sessions were signed out.`);
} finally {
  await db.$disconnect();
}
