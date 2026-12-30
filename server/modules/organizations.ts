import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { countries, moduleList, type Country } from "../../shared/config.js";
import { audit } from "./audit.js";

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const organizationInput = z.object({
  name: z.string().trim().min(2, "Enter the organization's name").max(100),
  industry: optionalText(60),
  nameAr: optionalText(150),
  phone: optionalText(30),
  phone2: optionalText(30),
  receiptNote: optionalText(300),
  address: optionalText(300),
  country: z.enum(Object.keys(countries) as [Country, ...Country[]]),
  trn: z.preprocess((v) => (v === "" ? null : v), z.string().trim().regex(/^\d{15}$/, "A TRN has 15 digits").nullish()),
});
const localSettings = (country: Country) => ({ currency: countries[country].currency, timezone: countries[country].timezone });

export const modulesInput = z.object({ disabled: z.array(z.enum(moduleList.map((m) => m.key))) });

export async function setModules(session: Session, { disabled }: z.infer<typeof modulesInput>) {
  await db.$transaction([
    db.company.update({ where: { id: session.companyId }, data: { disabledModules: [...new Set(disabled)] } }),
    audit(db, session, "organization.modules", session.companyId, `off: ${disabled.join(", ") || "none"}`),
  ]);
}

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
    select: { id: true, name: true, nameAr: true, industry: true, phone: true, phone2: true, address: true, receiptNote: true, currency: true, country: true, trn: true },
  });

/** Creates an organization owned by the current owner and moves this session into it. */
export async function createOrganization(session: Session, input: z.infer<typeof organizationInput>) {
  return db.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: { ...input, ...localSettings(input.country), memberships: { create: { userId: session.userId, role: "OWNER" } } },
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
  const local = localSettings(input.country);
  if (local.currency !== session.currency && ((await db.payment.count({ where: { companyId: session.companyId } })) || (await db.creditEntry.count({ where: { companyId: session.companyId } })))) {
    throw new ApiError(409, "The country can't change after payments were recorded, because their currency would change");
  }
  await db.$transaction([
    db.company.update({ where: { id: session.companyId }, data: { ...input, ...local } }),
    audit(db, session, "organization.update", session.companyId, input.name),
  ]);
}

export const organizationNameInput = organizationInput.pick({ name: true });

export async function renameOrganization(session: Session, { name }: z.infer<typeof organizationNameInput>) {
  await db.$transaction([
    db.company.update({ where: { id: session.companyId }, data: { name } }),
    audit(db, session, "organization.update", session.companyId, `${session.companyName} → ${name}`),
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
