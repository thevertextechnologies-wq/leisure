import { z } from "zod";
import { roleRank, staffRoles } from "../../shared/config.js";
import { hashPassword, passwordSchema } from "../auth/passwords.js";
import { emailSchema } from "../auth/service.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError } from "../errors.js";
import { removeImage } from "../storage.js";
import { assertLocation } from "./locations.js";
import { createLogin, emailTaken, removeLogin, resetLogin, syncLogin } from "./logins.js";
import { audit } from "./audit.js";
import { daySchema, toDate, toDay } from "./dates.js";

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
const day = z.preprocess((v) => (v === "" ? null : v), daySchema.transform(toDate).nullish());

const shiftTime = z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time").nullish());

export const staffInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(120),
  jobTitle: text(80),
  isTrainer: z.boolean().default(false),
  phone: text(30),
  email: z.preprocess((v) => (v === "" ? null : v), emailSchema.nullish()),
  locationId: text(100),
  monthlySalary: z.number().int("Use a whole number").min(0).max(10_000_000).nullish(),
  shiftStart: shiftTime,
  shiftEnd: shiftTime,
  joinedOn: day,
  emiratesIdExpiry: day,
  visaExpiry: day,
  certificateExpiry: day,
  notes: text(2000),
  isActive: z.boolean().default(true),
});

export async function listStaff(session: Session) {
  const rows = await db.staff.findMany({ where: { companyId: session.companyId }, orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { location: { select: { name: true } }, user: { select: { lastLoginAt: true, photoUrl: true, memberships: { where: { companyId: session.companyId }, select: { role: true } } } } } });
  const d = (value: Date | null) => value && toDay(value);
  return rows.map(({ companyId: _c, createdAt: _a, userId: _u, user, location, ...s }) => ({
    ...s, monthlySalary: session.role === "OWNER" ? s.monthlySalary : null,
    location: location?.name ?? null, role: user?.memberships[0]?.role ?? null, photoUrl: user?.photoUrl ?? null, lastLoginAt: user?.lastLoginAt ?? null, joinedOn: d(s.joinedOn), emiratesIdExpiry: d(s.emiratesIdExpiry), visaExpiry: d(s.visaExpiry), certificateExpiry: d(s.certificateExpiry),
  }));
}

/** Names for pickers in other modules; they work even when the staff module is off. */
export const staffOptions = (session: Session, trainersOnly = false) =>
  db.staff.findMany({
    where: { companyId: session.companyId, isActive: true, ...(trainersOnly ? { isTrainer: true } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

export async function assertStaff(session: Session, id: string | null | undefined) {
  if (id && !(await db.staff.count({ where: { id, companyId: session.companyId } }))) throw new ApiError(400, "Choose someone from your staff");
}

const roleSchema = z.enum(Object.keys(staffRoles) as [keyof typeof staffRoles, ...(keyof typeof staffRoles)[]]);
export const staffLoginInput = z.object({ role: roleSchema, password: passwordSchema.optional() });

/** The staff member, if the current user may change them: a manager can't change another manager. */
async function findEditable(tx: Tx, session: Session, id: string) {
  const staff = await tx.staff.findFirst({
    where: { id, companyId: session.companyId },
    include: { user: { select: { memberships: { where: { companyId: session.companyId } } } } },
  });
  if (!staff) throw new ApiError(404, "Staff member not found");
  const role = staff.user?.memberships[0]?.role;
  if (role && roleRank[role] >= roleRank[session.role]) throw new ApiError(403, "Only the owner can change a manager");
  return { ...staff, role };
}

export async function saveStaff(session: Session, id: string | null, { monthlySalary, ...input }: z.infer<typeof staffInput>) {
  await assertLocation(session, input.locationId);
  // Only the owner sees salaries, so only the owner's form may change them.
  const data = session.role === "OWNER" ? { ...input, monthlySalary } : input;
  return db
    .$transaction(async (tx) => {
      let staffId = id;
      if (staffId) {
        const staff = await findEditable(tx, session, staffId);
        await tx.staff.update({ where: { id: staffId }, data });
        if (staff.userId) await syncLogin(tx, session, staff.userId, input);
      } else {
        staffId = (await tx.staff.create({ data: { ...data, companyId: session.companyId } })).id;
      }
      await audit(tx, session, "staff.save", staffId, input.name);
      return { id: staffId };
    })
    .catch(emailTaken);
}

/** Creates a login, or changes the role and (if given) the password of the existing one. */
export async function setStaffLogin(session: Session, id: string, input: z.infer<typeof staffLoginInput>) {
  if (roleRank[input.role] >= roleRank[session.role]) throw new ApiError(403, "Only the owner can make someone a manager");
  const passwordHash = input.password ? await hashPassword(input.password) : null;
  return db
    .$transaction(async (tx) => {
      const staff = await findEditable(tx, session, id);
      if (!staff.isActive) throw new ApiError(409, "This person no longer works here");
      if (!staff.userId) {
        if (!passwordHash) throw new ApiError(400, "Enter a password");
        const { userId, outcome } = await createLogin(tx, session, { ...staff, role: input.role }, passwordHash);
        await tx.staff.update({ where: { id }, data: { userId } });
        await audit(tx, session, "staff.login.create", id, input.role);
        return { login: outcome };
      }
      await tx.organizationMember.update({ where: { userId_companyId: { userId: staff.userId, companyId: session.companyId } }, data: { role: input.role } });
      if (passwordHash) await resetLogin(tx, session, staff.userId, passwordHash);
      await audit(tx, session, "staff.login.update", id, `${staff.role} to ${input.role}${passwordHash ? ", new password" : ""}`);
      return { login: passwordHash ? ("reset" as const) : ("role" as const) };
    })
    .catch(emailTaken);
}

export async function deleteStaff(session: Session, id: string) {
  const photo = await db.$transaction(async (tx) => {
    const staff = await findEditable(tx, session, id);
    await tx.staff.delete({ where: { id } });
    await audit(tx, session, "staff.delete", id, staff.name);
    return staff.userId ? removeLogin(tx, session, staff.userId) : null;
  });
  await removeImage(photo);
}
