import { z } from "zod";
import { hashPassword, passwordSchema } from "../auth/passwords.js";
import { emailSchema } from "../auth/service.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError, isUniqueViolation } from "../errors.js";
import type { Client, Subscription, User } from "../generated/prisma/client.js";
import { removeImage, removePrivateFile } from "../storage.js";
import { audit } from "./audit.js";
import { addDays, daySchema, periodEnd, toDate, toDay, todayIn } from "./dates.js";

const EXPIRING_DAYS = 7;

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
const emptyToNull = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === "" ? null : v), schema.nullish());

const profileInput = z.object({
  name: z.string().trim().min(2, "Enter the client's name").max(120),
  email: emptyToNull(emailSchema),
  phone: text(30),
  gender: emptyToNull(z.enum(["Male", "Female", "Other"])),
  dateOfBirth: emptyToNull(daySchema),
  address: text(300),
  emergencyContact: text(120),
  notes: text(2000),
  joinedOn: emptyToNull(daySchema),
});

export const subscriptionInput = z.object({ planId: z.string().min(1, "Choose a plan"), startDate: emptyToNull(daySchema) });

export const createClientInput = profileInput.extend({
  /** Creates a login with this password; the client must change it at first sign-in. */
  password: passwordSchema.optional(),
  subscription: subscriptionInput.optional(),
});
export const updateClientInput = profileInput.extend({ status: z.enum(["ACTIVE", "INACTIVE"]) });
export const clientLoginInput = z.object({ password: passwordSchema });

// ---------- Reading ----------

type MembershipState = "NONE" | "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED";

/** Current membership from all periods. Back-to-back renewals count as one running membership. */
export function membershipOf(subscriptions: Subscription[], today: string) {
  const periods = subscriptions
    .map((s) => ({ planName: s.planName, start: toDay(s.startDate), end: toDay(s.endDate) }))
    .sort((a, b) => a.start.localeCompare(b.start));
  if (!periods.length) return { state: "NONE" as MembershipState, planName: null, startDate: null, endDate: null };

  const index = periods.findIndex((p) => p.start <= today && today <= p.end);
  if (index >= 0) {
    let end = periods[index].end;
    for (const next of periods.slice(index + 1)) {
      if (next.start !== addDays(end, 1)) break;
      end = next.end;
    }
    const state: MembershipState = end < addDays(today, EXPIRING_DAYS) ? "EXPIRING" : "ACTIVE";
    return { state, planName: periods[index].planName, startDate: periods[index].start, endDate: end };
  }
  const upcoming = periods.find((p) => p.start > today);
  const shown = upcoming ?? periods[periods.length - 1];
  return { state: (upcoming ? "UPCOMING" : "EXPIRED") as MembershipState, planName: shown.planName, startDate: shown.start, endDate: shown.end };
}

type Loaded = Client & { subscriptions: Subscription[]; user: Pick<User, "lastLoginAt"> | null };
const include = { subscriptions: { orderBy: { startDate: "desc" } }, user: { select: { lastLoginAt: true } } } as const;

const summary = (client: Loaded, today: string) => ({
  id: client.id,
  name: client.name,
  email: client.email,
  phone: client.phone,
  photoUrl: client.photoUrl,
  status: client.status,
  joinedOn: toDay(client.joinedOn),
  hasLogin: client.userId !== null,
  lastLoginAt: client.user?.lastLoginAt ?? null,
  membership: membershipOf(client.subscriptions, today),
});

const history = (client: Loaded) =>
  client.subscriptions.map((s) => ({
    id: s.id,
    planName: s.planName,
    price: s.price,
    startDate: toDay(s.startDate),
    endDate: toDay(s.endDate),
  }));

export async function listClients(session: Session) {
  const clients = await db.client.findMany({ where: { companyId: session.companyId }, include, orderBy: { createdAt: "desc" } });
  const today = todayIn(session.timezone);
  return clients.map((c) => summary(c, today));
}

export async function getClient(session: Session, id: string) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include: { ...include, files: { orderBy: { createdAt: "desc" } } } });
  if (!client) throw new ApiError(404, "Client not found");
  return {
    ...summary(client, todayIn(session.timezone)),
    gender: client.gender,
    dateOfBirth: client.dateOfBirth && toDay(client.dateOfBirth),
    address: client.address,
    emergencyContact: client.emergencyContact,
    notes: client.notes,
    subscriptions: history(client),
    files: client.files.map(({ id: fileId, name, bytes, createdAt }) => ({ id: fileId, name, bytes, createdAt })),
  };
}

/** What a signed-in client sees: only their own record, without the owner's notes. */
export async function getOwnProfile(session: Session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, include });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  const { name, email, phone, photoUrl, joinedOn, membership } = summary(client, todayIn(session.timezone));
  const { phone: orgPhone, address: orgAddress } = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  return { name, email, phone, photoUrl, joinedOn, membership, subscriptions: history(client), organization: { phone: orgPhone, address: orgAddress } };
}

export async function getDashboard(session: Session) {
  const clients = await listClients(session);
  const active = clients.filter((c) => c.status === "ACTIVE");
  const inState = (...states: MembershipState[]) => active.filter((c) => states.includes(c.membership.state));
  const byEnd = (a: (typeof active)[number], b: (typeof active)[number]) =>
    (a.membership.endDate ?? "").localeCompare(b.membership.endDate ?? "");
  const month = todayIn(session.timezone).slice(0, 7);
  return {
    counts: {
      clients: active.length,
      running: inState("ACTIVE", "EXPIRING").length,
      expiring: inState("EXPIRING").length,
      expired: inState("EXPIRED").length,
      newThisMonth: clients.filter((c) => c.joinedOn.startsWith(month)).length,
    },
    expiring: inState("EXPIRING").sort(byEnd).slice(0, 8),
    expired: inState("EXPIRED").sort(byEnd).reverse().slice(0, 8),
    recent: clients.slice(0, 6),
  };
}

// ---------- Logins ----------

/**
 * Gives a client a login in this organization. If the same person already has a
 * client login in another of the owner's organizations, that login is linked and
 * its password stays as it is.
 */
async function attachLogin(tx: Tx, session: Session, client: { id: string; name: string; email: string | null }, passwordHash: string) {
  if (!client.email) throw new ApiError(400, "Add an email address first: the client signs in with it");

  const existing = await tx.user.findUnique({ where: { email: client.email }, include: { memberships: true } });
  if (existing?.memberships.some((m) => m.role === "OWNER" || m.companyId === session.companyId)) {
    throw new ApiError(409, "This email is already used by another login");
  }
  const user =
    existing ??
    (await tx.user.create({ data: { name: client.name, email: client.email, passwordHash, mustChangePassword: true } }));

  await tx.organizationMember.create({ data: { userId: user.id, companyId: session.companyId, role: "CLIENT" } });
  await tx.client.update({ where: { id: client.id }, data: { userId: user.id } });
  await audit(tx, session, "client.login.create", client.id, client.email);
  return existing ? ("linked" as const) : ("created" as const);
}

/** Creates the client's login, or sets a new password on the one they have. */
export async function setClientLogin(session: Session, id: string, password: string) {
  const passwordHash = await hashPassword(password);
  return db
    .$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
      if (!client) throw new ApiError(404, "Client not found");
      if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
      if (!client.userId) return { login: await attachLogin(tx, session, client, passwordHash) };

      await tx.user.update({ where: { id: client.userId }, data: { passwordHash, mustChangePassword: true } });
      await tx.authSession.updateMany({ where: { userId: client.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, session, "client.password.reset", client.id);
      return { login: "reset" as const };
    })
    .catch(emailTaken);
}

const emailTaken = (error: unknown): never => {
  if (isUniqueViolation(error)) throw new ApiError(409, "This email is already used by another login");
  throw error;
};

// ---------- Writing ----------

async function addPeriod(tx: Tx, session: Session, clientId: string, input: z.infer<typeof subscriptionInput>) {
  // Lock the client row so two renewals at once can't create overlapping periods.
  await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;

  const plan = await tx.membershipPlan.findFirst({ where: { id: input.planId, companyId: session.companyId, isActive: true } });
  if (!plan) throw new ApiError(400, "Choose an active plan");

  const last = await tx.subscription.findFirst({ where: { clientId }, orderBy: { endDate: "desc" } });
  const today = todayIn(session.timezone);
  const afterLast = last ? addDays(toDay(last.endDate), 1) : today;
  // By default a renewal continues straight after the running period.
  const start = input.startDate ?? (afterLast > today ? afterLast : today);
  const end = periodEnd(start, plan.durationMonths);

  const overlap = await tx.subscription.findFirst({
    where: { clientId, startDate: { lte: toDate(end) }, endDate: { gte: toDate(start) } },
  });
  if (overlap) {
    throw new ApiError(409, `This overlaps a membership running ${toDay(overlap.startDate)} to ${toDay(overlap.endDate)}`);
  }
  await tx.subscription.create({
    data: {
      companyId: session.companyId,
      clientId,
      planId: plan.id,
      planName: plan.name,
      price: plan.price,
      startDate: toDate(start),
      endDate: toDate(end),
    },
  });
  await audit(tx, session, "client.membership.add", clientId, `${plan.name}, ${start} to ${end}`);
}

const profileData = ({ dateOfBirth, joinedOn, ...rest }: z.infer<typeof profileInput>) => ({
  ...rest,
  dateOfBirth: dateOfBirth ? toDate(dateOfBirth) : null,
  ...(joinedOn ? { joinedOn: toDate(joinedOn) } : {}),
});

export async function createClient(session: Session, input: z.infer<typeof createClientInput>) {
  const { password, subscription, ...profile } = input;
  // bcrypt is slow: hash before opening the transaction.
  const passwordHash = password ? await hashPassword(password) : null;

  return db
    .$transaction(async (tx) => {
      const client = await tx.client.create({
        data: { joinedOn: toDate(todayIn(session.timezone)), ...profileData(profile), companyId: session.companyId },
      });
      await audit(tx, session, "client.create", client.id, client.name);
      const login = passwordHash ? await attachLogin(tx, session, client, passwordHash) : null;
      if (subscription) await addPeriod(tx, session, client.id, subscription);
      return { id: client.id, login };
    })
    .catch(emailTaken);
}

export async function updateClient(session: Session, id: string, input: z.infer<typeof updateClientInput>) {
  const { status, ...profile } = input;
  await db
    .$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
      if (!client) throw new ApiError(404, "Client not found");
      if (client.userId && !profile.email) throw new ApiError(400, "This client signs in with their email, so it can't be empty");

      await tx.client.update({ where: { id }, data: { ...profileData(profile), status } });
      if (client.userId) {
        // The email is the login name, so it stays the same everywhere this person is a client.
        await tx.user.update({ where: { id: client.userId }, data: { name: profile.name, email: profile.email! } });
        await tx.client.updateMany({ where: { userId: client.userId }, data: { email: profile.email } });
        // An inactive client can't sign in to this organization; open sessions stop working at once.
        await tx.organizationMember.updateMany({
          where: { userId: client.userId, companyId: session.companyId },
          data: { isActive: status === "ACTIVE" },
        });
      }
      await audit(tx, session, status === client.status ? "client.update" : `client.${status.toLowerCase()}`, id, profile.name);
    })
    .catch(emailTaken);
}

export async function deleteClient(session: Session, id: string) {
  const deleted = await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId }, include: { files: true } });
    if (!client) throw new ApiError(404, "Client not found");
    await tx.client.delete({ where: { id } });
    if (client.userId) {
      await tx.organizationMember.deleteMany({ where: { userId: client.userId, companyId: session.companyId } });
      // Keep the login only if the person is still a client of another organization.
      await tx.user.deleteMany({ where: { id: client.userId, memberships: { none: {} } } });
    }
    await audit(tx, session, "client.delete", id, client.name);
    return client;
  });
  await Promise.all([removeImage(deleted.photoPublicId), ...deleted.files.map((f) => removePrivateFile(f.publicId))]);
}

export async function addSubscription(session: Session, id: string, input: z.infer<typeof subscriptionInput>) {
  await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
    await addPeriod(tx, session, id, input);
  });
}

export async function deleteSubscription(session: Session, clientId: string, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.subscription.deleteMany({ where: { id, clientId, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Membership not found");
    await audit(tx, session, "client.membership.delete", clientId);
  });
}
