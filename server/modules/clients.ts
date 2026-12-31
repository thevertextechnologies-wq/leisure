import { z } from "zod";
import { hashPassword, passwordSchema } from "../auth/passwords.js";
import { emailSchema } from "../auth/service.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError } from "../errors.js";
import type { Client, CreditEntry, Payment, Subscription, User } from "../generated/prisma/client.js";
import { removeImage } from "../storage.js";
import { audit } from "./audit.js";
import { assertLocation } from "./locations.js";
import { createLogin, emailTaken, removeLogin, resetLogin, syncLogin } from "./logins.js";
import { removeFiles } from "./attachments.js";
import { clientTraining } from "./training.js";
import { accountOf, accountParts, type Account } from "./accounts.js";
import { announceMembership } from "./notices.js";
import { addPayment, clientPayments, firstPaymentInput } from "./payments.js";
import { recentVisits } from "./checkins.js";
import { termName } from "../../shared/config.js";
import { addDays, dayIn, daySchema, periodEnd, toDate, toDay, todayIn } from "./dates.js";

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
  locationId: text(100),
});

const monthsInput = z.number("Enter the duration").int().min(1, "At least 1 month").max(60, "At most 60 months");
const priceInput = z.number("Enter a price").int("Use a whole number").min(0).max(100_000_000);

/** A length in months with a price, or a saved plan. The end follows from the length, unless another day is given. */
export const subscriptionInput = z
  .object({
    planId: text(100),
    months: monthsInput.nullish(),
    price: priceInput.nullish(),
    startDate: emptyToNull(daySchema),
    endDate: emptyToNull(daySchema),
    payment: firstPaymentInput.nullish(),
  })
  .refine((s) => s.planId || s.months, "Choose a subscription")
  .refine((s) => s.planId || typeof s.price === "number", "Enter a price");

export const createClientInput = profileInput.extend({
  /** Creates a login with this password; the client must change it at first sign-in. */
  password: passwordSchema.optional(),
  subscription: subscriptionInput.optional(),
});
export const updateClientInput = profileInput.extend({
  status: z.enum(["ACTIVE", "INACTIVE"]),
  /** Corrects the newest membership. Without months it keeps its plan. */
  membership: z.object({ months: monthsInput.nullish(), price: priceInput, startDate: daySchema, endDate: daySchema }).nullish(),
});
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

type Loaded = Client & { subscriptions: Subscription[]; payments: Pick<Payment, "amount" | "voidedAt">[]; credits: Pick<CreditEntry, "amount">[]; user: Pick<User, "lastLoginAt"> | null };
const pictures = { where: { kind: "PICTURE" }, select: { id: true, name: true, bytes: true, createdAt: true }, orderBy: { createdAt: "desc" } } as const;
const trainer = { select: { id: true, name: true } } as const;
const include = { ...accountParts, subscriptions: { orderBy: { startDate: "desc" } }, user: { select: { lastLoginAt: true } } } as const;

const accountFor = (client: Loaded, today: string) => accountOf(client.subscriptions, client.payments, client.credits, today);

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
  /** Signed up once, or came back for more. */
  kind: client.subscriptions.length > 1 ? ("RENEWAL" as const) : client.subscriptions.length ? ("NEW" as const) : null,
  lastSignUp: client.subscriptions.length ? client.subscriptions[0].createdAt : null,
});

/** All memberships, the newest first. What was paid is only shown with the payments module. */
const history = (account: Account, withMoney: boolean) =>
  account.periods.map(({ paid, due, ...p }) => ({ ...p, paid: withMoney ? paid : null, due: withMoney ? due : null })).reverse();

export async function listClients(session: Session) {
  const clients = await db.client.findMany({ where: { companyId: session.companyId }, include, orderBy: { createdAt: "desc" } });
  const today = todayIn(session.timezone);
  const withMoney = session.modules.includes("payments");
  return clients.map((c) => {
    const account = withMoney ? accountFor(c, today) : null;
    /** The day the oldest membership that is not fully paid started. */
    const owedSince = account && account.balance > 0 ? account.periods.find((p) => p.due > 0)?.startDate ?? null : null;
    return { ...summary(c, today), balance: account?.balance ?? 0, owedSince };
  });
}

/** Payments and balance, or nothing when the payments module is off. */
async function money(session: Session, client: Loaded) {
  const account = accountFor(client, todayIn(session.timezone));
  const on = session.modules.includes("payments");
  const [payments, credits] = on
    ? await Promise.all([clientPayments(session, client.id), db.creditEntry.findMany({ where: { clientId: client.id, companyId: session.companyId }, select: { id: true, amount: true, reason: true, byName: true, createdAt: true }, orderBy: { createdAt: "desc" } })])
    : [[], []];
  return { payments, credits, subscriptions: history(account, on), balance: on ? account.balance : 0, received: on ? account.received : 0, next: on ? account.next : null };
}
/** Attendance, or nothing when check-ins are off. */
const visits = async (session: Session, clientId: string) => (session.modules.includes("checkins") ? recentVisits(session, clientId) : null);

export async function getClient(session: Session, id: string) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include: { ...include, trainer, location: { select: { name: true } }, files: { select: { id: true, name: true, bytes: true, createdAt: true, kind: true }, orderBy: { createdAt: "desc" } } } });
  if (!client) throw new ApiError(404, "Client not found");
  const files = (kind: "DOCUMENT" | "PICTURE") => client.files.filter((f) => f.kind === kind).map(({ kind: _kind, ...f }) => f);
  return {
    ...(await money(session, client)),
    visits: await visits(session, id),
    ...summary(client, todayIn(session.timezone)),
    gender: client.gender,
    dateOfBirth: client.dateOfBirth && toDay(client.dateOfBirth),
    address: client.address,
    emergencyContact: client.emergencyContact,
    notes: client.notes,
    locationId: client.locationId,
    location: client.location?.name ?? null,
    trainer: client.trainer,
    goal: client.goal,
    trainingPlan: client.trainingPlan,
    training: await clientTraining(session, id),
    files: files("DOCUMENT"),
    pictures: files("PICTURE"),
  };
}

/** What a signed-in client sees: only their own record, without the owner's notes. */
export async function getOwnProfile(session: Session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, include: { ...include, trainer, files: pictures } });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  const { name, email, phone, photoUrl, joinedOn, membership } = summary(client, todayIn(session.timezone));
  const { phone: orgPhone, address: orgAddress } = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  return {
    ...(await money(session, client)), visits: await visits(session, client.id), trainer: client.trainer, goal: client.goal, trainingPlan: client.trainingPlan, pictures: client.files, training: await clientTraining(session, client.id),
    name, email, phone, photoUrl, joinedOn, membership, organization: { phone: orgPhone, address: orgAddress },
  };
}

export async function getClientStats(session: Session) {
  const clients = await listClients(session);
  const active = clients.filter((c) => c.status === "ACTIVE");
  const inState = (...states: MembershipState[]) => active.filter((c) => states.includes(c.membership.state));
  const byEnd = (a: (typeof active)[number], b: (typeof active)[number]) =>
    (a.membership.endDate ?? "").localeCompare(b.membership.endDate ?? "");
  const today = todayIn(session.timezone);
  const month = today.slice(0, 7);
  const plans = new Map<string, number>();
  for (const { membership } of inState("ACTIVE", "EXPIRING")) plans.set(membership.planName!, (plans.get(membership.planName!) ?? 0) + 1);
  return {
    counts: {
      clients: active.length,
      running: inState("ACTIVE", "EXPIRING").length,
      expiring: inState("EXPIRING").length,
      expired: inState("EXPIRED").length,
      upcoming: inState("UPCOMING").length,
      none: inState("NONE").length,
      newToday: clients.filter((c) => c.joinedOn === today).length,
      newThisMonth: clients.filter((c) => c.joinedOn.startsWith(month)).length,
      renewedThisMonth: clients.filter((c) => c.kind === "RENEWAL" && c.lastSignUp && dayIn(c.lastSignUp, session.timezone).startsWith(month)).length,
    },
    /** How many joined on each of the last 7 days, today included. */
    joined: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ day, count: clients.filter((c) => c.joinedOn === day).length })),
    expiring: inState("EXPIRING").sort(byEnd).slice(0, 8),
    expired: inState("EXPIRED").sort(byEnd).reverse().slice(0, 8),
    /** Running memberships per plan, the most used first. */
    plans: [...plans].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    /** How many end on each of the next days. */
    ending: Array.from({ length: EXPIRING_DAYS }, (_, i) => addDays(today, i)).map((day) => ({ day, count: inState("EXPIRING").filter((c) => c.membership.endDate === day).length })),
  };
}

// ---------- Logins ----------

/** Creates the client's login, or sets a new password on the one they have. */
export async function setClientLogin(session: Session, id: string, password: string) {
  const passwordHash = await hashPassword(password);
  return db
    .$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
      if (!client) throw new ApiError(404, "Client not found");
      if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
      if (!client.userId) return { login: await attachLogin(tx, session, client, passwordHash) };
      await resetLogin(tx, session, client.userId, passwordHash);
      await audit(tx, session, "client.password.reset", client.id);
      return { login: "reset" as const };
    })
    .catch(emailTaken);
}

async function attachLogin(tx: Tx, session: Session, client: { id: string; name: string; email: string | null }, passwordHash: string) {
  const { userId, outcome } = await createLogin(tx, session, { ...client, role: "CLIENT" }, passwordHash);
  await tx.client.update({ where: { id: client.id }, data: { userId } });
  await audit(tx, session, "client.login.create", client.id, client.email ?? undefined);
  return outcome;
}

// ---------- Writing ----------

function assertEnd(start: string, end: string) {
  if (end < start) throw new ApiError(400, "The expiry date must be after the start date");
  if (end > periodEnd(start, 60)) throw new ApiError(400, "At most 60 months");
}

async function correctPeriod(tx: Tx, session: Session, clientId: string, input: NonNullable<z.infer<typeof updateClientInput>["membership"]>) {
  await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;
  const [last, previous] = await tx.subscription.findMany({ where: { clientId, companyId: session.companyId }, orderBy: { startDate: "desc" }, take: 2 });
  if (!last) throw new ApiError(400, "This client has no membership yet");
  const { startDate, endDate, price, months } = input;
  const planName = months ? termName(months) : last.planName;
  if (planName === last.planName && price === last.price && startDate === toDay(last.startDate) && endDate === toDay(last.endDate)) return;
  assertEnd(startDate, endDate);
  if (previous && startDate <= toDay(previous.endDate)) throw new ApiError(409, `This overlaps a membership running ${toDay(previous.startDate)} to ${toDay(previous.endDate)}`);
  await tx.subscription.update({
    where: { id: last.id },
    data: { planName, price, startDate: toDate(startDate), endDate: toDate(endDate), ...(planName === last.planName ? {} : { planId: null }) },
  });
  await audit(tx, session, "client.membership.change", clientId, `${last.planName}, ${toDay(last.startDate)} to ${toDay(last.endDate)}, ${last.price} → ${planName}, ${startDate} to ${endDate}, ${price}`);
}

async function addPeriod(tx: Tx, session: Session, clientId: string, input: z.infer<typeof subscriptionInput>) {
  // Lock the client row so two renewals at once can't create overlapping periods.
  await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;

  const plan = input.planId ? await tx.membershipPlan.findFirst({ where: { id: input.planId, companyId: session.companyId, isActive: true } }) : null;
  if (input.planId && !plan) throw new ApiError(400, "Choose an active plan");
  const months = plan?.durationMonths ?? input.months!;
  const price = input.price ?? plan!.price;
  const planName = plan?.name ?? termName(months);

  const last = await tx.subscription.findFirst({ where: { clientId }, orderBy: { endDate: "desc" } });
  const today = todayIn(session.timezone);
  const afterLast = last ? addDays(toDay(last.endDate), 1) : today;
  // By default a renewal continues straight after the running period.
  const start = input.startDate ?? (afterLast > today ? afterLast : today);
  const end = input.endDate ?? periodEnd(start, months);
  assertEnd(start, end);

  const overlap = await tx.subscription.findFirst({
    where: { clientId, startDate: { lte: toDate(end) }, endDate: { gte: toDate(start) } },
  });
  if (overlap) {
    throw new ApiError(409, `This overlaps a membership running ${toDay(overlap.startDate)} to ${toDay(overlap.endDate)}`);
  }
  const created = await tx.subscription.create({
    data: {
      companyId: session.companyId,
      clientId,
      planId: plan?.id ?? null,
      planName,
      price,
      startDate: toDate(start),
      endDate: toDate(end),
    },
  });
  await audit(tx, session, "client.membership.add", clientId, `${planName}, ${start} to ${end}, ${session.currency} ${price}`);
  const client = await tx.client.findUniqueOrThrow({ where: { id: clientId }, select: { id: true, userId: true } });
  await announceMembership(tx, session, client, created, !!last);

  if (!input.payment) return null;
  if (!session.modules.includes("payments")) throw new ApiError(403, "This module is turned off for this organization");
  return (await addPayment(tx, session, { ...input.payment, clientId })).id;
}

const profileData = ({ dateOfBirth, joinedOn, ...rest }: z.infer<typeof profileInput>) => ({
  ...rest,
  dateOfBirth: dateOfBirth ? toDate(dateOfBirth) : null,
  ...(joinedOn ? { joinedOn: toDate(joinedOn) } : {}),
});

export async function createClient(session: Session, input: z.infer<typeof createClientInput>) {
  const { password, subscription, ...profile } = input;
  await assertLocation(session, profile.locationId);
  // bcrypt is slow: hash before opening the transaction.
  const passwordHash = password ? await hashPassword(password) : null;

  return db
    .$transaction(async (tx) => {
      const client = await tx.client.create({
        data: { joinedOn: toDate(todayIn(session.timezone)), ...profileData(profile), companyId: session.companyId },
      });
      await audit(tx, session, "client.create", client.id, client.name);
      const login = passwordHash ? await attachLogin(tx, session, client, passwordHash) : null;
      const paymentId = subscription ? await addPeriod(tx, session, client.id, subscription) : null;
      return { id: client.id, login, paymentId };
    })
    .catch(emailTaken);
}

export async function updateClient(session: Session, id: string, input: z.infer<typeof updateClientInput>) {
  const { status, membership, ...profile } = input;
  await assertLocation(session, profile.locationId);
  await db
    .$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
      if (!client) throw new ApiError(404, "Client not found");
      await tx.client.update({ where: { id }, data: { ...profileData(profile), status } });
      if (membership) await correctPeriod(tx, session, id, membership);
      if (client.userId) await syncLogin(tx, session, client.userId, { name: profile.name, email: profile.email, isActive: status === "ACTIVE" });
      await audit(tx, session, status === client.status ? "client.update" : `client.${status.toLowerCase()}`, id, profile.name);
    })
    .catch(emailTaken);
}

/** With payments only the owner may, and the payments go too: they then count in no total. The activity log keeps what was deleted. */
export async function deleteClient(session: Session, id: string) {
  const deleted = await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId }, include: { files: true } });
    if (!client) throw new ApiError(404, "Client not found");
    const payments = await tx.payment.findMany({ where: { clientId: id, companyId: session.companyId }, select: { number: true, amount: true, currency: true, voidedAt: true }, orderBy: { number: "asc" } });
    if (payments.length && session.role !== "OWNER") throw new ApiError(403, "This client has payments. Only the owner can delete them, or set them to inactive instead.");
    await tx.payment.deleteMany({ where: { clientId: id, companyId: session.companyId } });
    const attachments = await tx.attachment.findMany({ where: { ticketMessage: { ticket: { clientId: id } } }, select: { publicId: true } });
    await tx.client.delete({ where: { id } });
    const loginPhoto = client.userId && (await removeLogin(tx, session, client.userId));
    const gone = payments.map((p) => `#${p.number} ${p.currency} ${(p.amount / 100).toFixed(2)}${p.voidedAt ? " (cancelled)" : ""}`).join(", ");
    await audit(tx, session, "client.delete", id, gone ? `${client.name}, with payments ${gone}` : client.name);
    return { images: [client.photoPublicId, loginPhoto || null], files: [...client.files, ...attachments] };
  });
  await Promise.all([...deleted.images.map(removeImage), removeFiles(deleted.files)]);
}

export async function addSubscription(session: Session, id: string, input: z.infer<typeof subscriptionInput>) {
  return db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
    return { paymentId: await addPeriod(tx, session, id, input) };
  });
}

export async function deleteSubscription(session: Session, clientId: string, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.subscription.deleteMany({ where: { id, clientId, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Membership not found");
    await tx.notice.deleteMany({ where: { companyId: session.companyId, clientId, key: `${id}:start` } });
    await audit(tx, session, "client.membership.delete", clientId);
  });
}
