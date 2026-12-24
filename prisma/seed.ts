/** Creates the owner and the first organization. Safe to run again: it changes nothing that exists. */
import { config } from "dotenv";
config({ path: ".env.local", override: false, quiet: true });

const { db } = await import("../server/db.js");
const { hashPassword, ownerPasswordSchema } = await import("../server/auth/passwords.js");
const { emailSchema } = await import("../server/auth/service.js");

const required = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in .env.local`);
  return value;
};

try {
  const owner = await db.organizationMember.findFirst({ where: { role: "OWNER" }, include: { user: true } });
  if (owner) {
    console.log(`Owner ${owner.user.email} already exists; nothing to do.`);
  } else {
    const email = emailSchema.parse(required("SEED_OWNER_EMAIL"));
    const passwordHash = await hashPassword(ownerPasswordSchema.parse(required("SEED_OWNER_PASSWORD")));
    const name = required("SEED_OWNER_NAME");
    const company = await db.company.create({
      data: {
        name: required("SEED_ORG_NAME"),
        industry: "Gym",
        country: "AE",
        memberships: { create: { role: "OWNER", user: { create: { name, email, passwordHash } } } },
      },
    });
    console.log(`Created "${company.name}" with owner ${email}`);
  }
} finally {
  await db.$disconnect();
}
