import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const organizationInput = z.object({
  name: z.string().trim().min(2, "Enter the organization's name").max(100),
  industry: optionalText(60),
  phone: optionalText(30),
  address: optionalText(300),
});

/** The organizations this user can switch between. */
export async function listOrganizations(session: Session) {
  const rows = await db.organizationMember.findMany({
    where: { userId: session.userId, isActive: true },
    include: { company: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((m) => ({
    membershipId: m.id,
    companyId: m.companyId,
    name: m.company.name,
    industry: m.company.industry,
    isActive: m.id === session.membershipId,
  }));
}

export const getOrganization = (session: Session) =>
  db.company.findUniqueOrThrow({
    where: { id: session.companyId },
    select: { id: true, name: true, industry: true, phone: true, address: true, currency: true },
  });

/** Creates an organization owned by the current owner and moves this session into it. */
export async function createOrganization(session: Session, input: z.infer<typeof organizationInput>) {
  return db.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: { ...input, memberships: { create: { userId: session.userId, role: "OWNER" } } },
      include: { memberships: true },
    });
    await tx.authSession.update({
      where: { id: session.sessionId },
      data: { activeMembershipId: company.memberships[0].id },
    });
    await audit(tx, { ...session, companyId: company.id }, "organization.create", company.id, company.name);
    return { companyId: company.id };
  });
}

export async function updateOrganization(session: Session, input: z.infer<typeof organizationInput>) {
  await db.$transaction([
    db.company.update({ where: { id: session.companyId }, data: input }),
    audit(db, session, "organization.update", session.companyId, input.name),
  ]);
}

export const switchInput = z.object({ membershipId: z.string().min(1).max(100) });

export async function switchOrganization(session: Session, membershipId: string) {
  const membership = await db.organizationMember.findFirst({
    where: { id: membershipId, userId: session.userId, isActive: true },
  });
  if (!membership) throw new ApiError(403, "You don't have access to this organization");
  await db.authSession.update({ where: { id: session.sessionId }, data: { activeMembershipId: membership.id } });
  return { companyId: membership.companyId };
}
