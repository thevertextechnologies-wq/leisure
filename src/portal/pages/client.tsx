import { useState } from "react";
import { CalendarCheck, Clock, Coins, CreditCard, History as HistoryIcon, IdCard, KeyRound, Phone, Plus, UserRound } from "lucide-react";
import { DESK, MANAGERS, paymentMethods } from "../../../shared/config";
import { api, useApi } from "../api";
import { locale, t } from "../i18n";
import { ClientGraphs } from "../components/client-graphs";
import { RemindButton, timeLeft } from "../components/subscription";
import { FilesCard, ImageUpload, PicturesCard } from "../components/uploads";
import { Alert, Avatar, Badge, Button, Card, clock, cn, ConfirmModal, day, Empty, Field, Form, History, Input, KindBadge, PageLoading, minor, Modal, PageHeader, planLabel, Select, StateBadge } from "../components/ui";
import { PaymentModal, PaymentTable } from "./payments";
import { Link, navigate } from "../router";
import { PlanModal, SessionModal, TrainingCard } from "./training";
import type { AccountInfo, ClientDetail, Me, Membership, Option, StoredFile, TrainingInfo, TrainingRow, Visits } from "../types";
import { EditClientModal, LoginModal, RenewModal, type Credentials } from "./client-forms";

/** What runs, until when, what was paid for it and what comes next. */
function MembershipSummary({ me, membership, account }: { me: Me; membership: Membership; account: AccountInfo }) {
  const { currency, timezone } = me.user;
  const period = account.subscriptions.find((p) => p.state === "ACTIVE") ?? [...account.subscriptions].reverse().find((p) => p.state === "UPCOMING") ?? account.subscriptions[0];
  const ended = membership.state === "EXPIRED";
  return (
    <>
      <span className="flex flex-wrap gap-2"><StateBadge state={membership.state} /><KindBadge kind={period?.kind} /></span>
      {period && membership.endDate && (
        <>
          <p className="mt-3 text-xl font-bold">{planLabel(period.planName)}</p>
          <dl className="mt-3 space-y-1.5 text-sm">
            <Fact label={t("Started on")}>{day(membership.startDate)}</Fact>
            <Fact label={ended ? t("Expired on") : t("Expires on")} strong>{day(period.state === "ACTIVE" ? period.endDate : membership.endDate)}</Fact>
            {period.state === "ACTIVE" && membership.endDate > period.endDate && <Fact label={t("Renewed until")} strong>{day(membership.endDate)}</Fact>}
            <p className={cn("text-end text-xs", ended || membership.state === "EXPIRING" ? "font-semibold text-red-700" : "text-muted")}>{timeLeft(membership.endDate, timezone)}</p>
            {period.paid !== null && period.due !== null && (
              <>
                <Fact label={t("Price")}>{minor(period.price * 100, currency)}</Fact>
                <Fact label={t("Paid")}>{minor(period.paid, currency)}</Fact>
                <Fact label={t("Left to pay")} strong={period.due > 0}>{minor(period.due, currency)}</Fact>
              </>
            )}
            {account.next && <p className="border-t border-line pt-2 text-muted">{t("Next payment: {amount} on {date}, for the renewal.", { amount: minor(account.next.amount, currency), date: day(account.next.on) })}</p>}
          </dl>
        </>
      )}
    </>
  );
}
const Fact = ({ label, strong, children }: { label: string; strong?: boolean; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className={cn("text-end tabular-nums", strong ? "font-bold" : "font-medium")}>{children}</dd></div>
);

function VisitsCard({ me, visits, className, action }: { me: Me; visits: Visits; className?: string; action?: React.ReactNode }) {
  return (
    <Card title={t("Attendance")} icon={<Clock size={16} />} tone="gold" className={className} action={action}>
      <p className="mb-2 text-sm"><strong>{t("{n} visits this month", { n: visits.month })}</strong><span className="text-muted">, {t("{n} in total", { n: visits.total })}</span></p>
      {!visits.latest.length ? <Empty>{t("No visits recorded yet.")}</Empty> : (
        <ul className="grid gap-x-8 text-sm sm:grid-cols-2">
          {visits.latest.map((v) => <li key={v.id} className="flex justify-between gap-4 border-b border-line py-2"><span><span className="font-medium">{day(new Date(v.at).toLocaleDateString("en-CA", { timeZone: me.user.timezone }))}</span>{v.location && <span className="text-muted">, {v.location}</span>}</span><span className="tabular-nums text-muted">{clock(v.at, me.user.timezone)}</span></li>)}
        </ul>
      )}
    </Card>
  );
}

function CreditCardBox({ me, account, className, action }: { me: Me; account: AccountInfo; className?: string; action?: React.ReactNode }) {
  const { currency } = me.user;
  return (
    <Card title={t("Credit")} icon={<Coins size={16} />} tone="gold" className={className} action={action}>
      <p className="text-2xl font-bold tabular-nums">{minor(Math.max(0, -account.balance), currency)}</p>
      <p className="text-sm text-muted">{account.balance > 0 ? t("{amount} is left to pay, so there is no credit.", { amount: minor(account.balance, currency) }) : t("The next renewal uses this credit by itself.")}</p>
      {account.credits.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
          {account.credits.map((c) => <li key={c.id} className="flex justify-between gap-4 py-2"><span className="min-w-0"><span className="block break-words font-medium">{c.reason}</span><span className="text-muted">{day(c.createdAt)}, {c.byName}</span></span><span className={cn("shrink-0 font-semibold tabular-nums", c.amount < 0 && "text-red-700")}>{c.amount > 0 && "+"}{minor(c.amount, currency)}</span></li>)}
        </ul>
      )}
    </Card>
  );
}

function CreditModal({ me, client, onClose, onSaved }: { me: Me; client: ClientDetail; onClose: () => void; onSaved: (paymentId?: string) => void }) {
  const canGive = MANAGERS.includes(me.user.role);
  const [kind, setKind] = useState("PAID");
  return (
    <Modal title={t("Add credit")} onClose={onClose}>
      <Form submitLabel={t("Save")} done={t("Credit saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => {
          if (kind === "PAID") return onSaved((await api<{ id: string }>("POST", "/payments", { clientId: client.id, amount: Number(v.amount), method: v.method, description: "Credit" })).id);
          await api("POST", `/clients/${client.id}/credits`, { amount: kind === "TAKE" ? -Number(v.amount) : Number(v.amount), reason: v.reason });
          onSaved();
        }}
      >
        <Field label={t("What happened?")}>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="PAID">{t("The client paid in advance (with receipt)")}</option>
            {canGive && <option value="GIVE">{t("Give credit without money: a gift or correction")}</option>}
            {canGive && <option value="TAKE">{t("Take credit away: a refund or correction")}</option>}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Amount ({currency})", { currency: me.user.currency })}><Input name="amount" type="number" min="0.01" step="0.01" required /></Field>
          {kind === "PAID" ? <Field label={t("Paid by")}><Select name="method">{Object.entries(paymentMethods).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>
            : <Field label={t("Reason")}><Input name="reason" required minLength={2} maxLength={200} /></Field>}
        </div>
        {client.balance > 0 && <p className="text-sm text-muted">{t("{amount} is still open from before.", { amount: minor(client.balance, me.user.currency) })}</p>}
      </Form>
    </Modal>
  );
}

export function ClientPage({ me, id, onCredentials }: { me: Me; id: string; onCredentials: (c: Credentials) => void }) {
  const { data: client, error, reload } = useApi<ClientDetail>(`/clients/${id}`);
  const [open, setOpen] = useState<"edit" | "renew" | "login" | "delete" | "pay" | "credit" | "plan" | "session" | { remove: string } | { session: TrainingRow } | null>(null);
  if (!client) return <PageLoading error={error} />;
  const close = () => setOpen(null);
  const saved = () => { close(); reload(); };
  /** A new payment opens its receipt. */
  const savedPaid = (paymentId?: string | null) => { saved(); if (paymentId) navigate(`/payments/${paymentId}`); };
  const active = client.status === "ACTIVE";
  const canDelete = MANAGERS.includes(me.user.role);
  const has = (key: Me["user"]["modules"][number]) => me.user.modules.includes(key);
  const details: [string, string | null][] = [
    [t("Phone"), client.phone], [t("Email"), client.email], [t("Gender"), client.gender], [t("Date of birth"), client.dateOfBirth && day(client.dateOfBirth)],
    [t("Joined on"), day(client.joinedOn)], [t("Home location"), client.location], [t("Address"), client.address], [t("Emergency contact"), client.emergencyContact], [t("Private notes"), client.notes],
  ];

  return (
    <>
      <Link href="/clients" className="mb-3 inline-block text-sm font-medium text-brand hover:underline">{t("All clients")}</Link>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3"><Avatar name={client.name} url={client.photoUrl} size="size-14" />{client.name} <KindBadge kind={client.kind} /> {!active && <Badge>{t("Inactive")}</Badge>}</span>}
        action={<>{canDelete && <Button variant="danger" onClick={() => setOpen("delete")}>{t("Delete")}</Button>}<Button onClick={() => setOpen("edit")}>{t("Edit")}</Button></>}
      />
      <ClientGraphs me={me} client={client} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={t("Details")} icon={<UserRound size={16} />} tone="dark" className="lg:col-span-2">
          {me.uploads ? <div className="mb-5"><ImageUpload label="photo" other name={client.name} url={client.photoUrl} path={`/clients/${id}/photo`} onChanged={reload} /></div> : null}
          <dl className="grid gap-4 sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className={label === "Private notes" ? "sm:col-span-2" : undefined}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm font-medium">{value || "–"}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <div className="flex flex-col gap-5 [&>*:last-child]:grow">
          <Card title={t("Membership")} icon={<IdCard size={16} />} tone="red" delay={60}>
            <MembershipSummary me={me} membership={client.membership} account={client} />
            {active && ["EXPIRING", "EXPIRED"].includes(client.membership.state) && <div className="mt-4"><RemindButton me={me} name={client.name} phone={client.phone} membership={client.membership} /></div>}
            {active && <Button variant="primary" className="mt-4 w-full" onClick={() => setOpen("renew")}>{client.subscriptions.length ? t("Renew") : t("Add membership")}</Button>}
          </Card>
          <Card title={t("Login")} icon={<KeyRound size={16} />} tone="grey" delay={120}>
            <p className="text-sm text-muted">
              {!client.hasLogin ? (client.email ? t("This client can't sign in yet.") : t("Add an email address first to create a login."))
                : !active ? t("Sign-in is blocked while the client is inactive.")
                : client.lastLoginAt ? t("Last signed in {lastLoginAt}", { lastLoginAt: new Date(client.lastLoginAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) }) : t("Has not signed in yet.")}
            </p>
            {active && client.email && <Button className="mt-4 w-full" onClick={() => setOpen("login")}>{client.hasLogin ? t("Set a new password") : t("Create login")}</Button>}
          </Card>
        </div>
        {has("training") && <TrainingCard info={client} timezone={me.user.timezone} className="lg:col-span-3" onOpen={(session) => setOpen({ session })} action={<span className="flex flex-wrap gap-2"><Button onClick={() => setOpen("plan")}>{t("Trainer and plan")}</Button>{active && <Button onClick={() => setOpen("session")}><Plus size={16} /> {t("Add session")}</Button>}</span>} />}
        {(me.uploads || client.pictures.length > 0) && <PicturesCard className="lg:col-span-3" base={`/api/v1/clients/${id}/files`} addPath={`/clients/${id}/pictures`} pictures={client.pictures} canUpload={me.uploads} canDelete={canDelete} hint={t("Add progress photos; the client sees them too.")} onChanged={reload} />}
        {has("payments") && (
          <Card title={t("Payments and receipts")} icon={<CreditCard size={16} />} tone="green" className="lg:col-span-2" action={<Button onClick={() => setOpen("pay")}>{t("Record payment")}</Button>}>
            <Balance account={client} currency={me.user.currency} />
            <PaymentTable payments={client.payments} />
          </Card>
        )}
        {has("payments") && <CreditCardBox me={me} account={client} action={<Button onClick={() => setOpen("credit")}>{t("Add credit")}</Button>} />}
        {client.visits && <VisitsCard me={me} visits={client.visits} className="lg:col-span-3" action={DESK.includes(me.user.role) && has("attendance") && <Link href="/attendance" className="text-sm font-semibold text-brand hover:underline">{t("All attendance")}</Link>} />}
        <Card title={t("Memberships and what was paid")} icon={<HistoryIcon size={16} />} className="lg:col-span-3"><History periods={client.subscriptions} currency={me.user.currency} onDelete={canDelete ? (remove) => setOpen({ remove }) : undefined} /></Card>
        {(me.uploads || client.files.length > 0) && <div className="lg:col-span-3"><FilesCard clientId={id} files={client.files} canUpload={me.uploads} canDelete={canDelete} onChanged={reload} /></div>}
      </div>

      {open === "pay" && <PaymentModal me={me} client={client} balance={client.balance} onClose={close} onSaved={saved} />}
      {open === "edit" && <EditClientModal me={me} client={client} onClose={close} onSaved={saved} />}
      {open === "renew" && <RenewModal me={me} client={client} onClose={close} onSaved={savedPaid} />}
      {open === "credit" && <CreditModal me={me} client={client} onClose={close} onSaved={savedPaid} />}
      {open === "login" && <LoginModal client={client} onClose={close} onSaved={(c) => { saved(); onCredentials(c); }} />}
      {open === "delete" && (
        <ConfirmModal title={t("Delete client")} done={t("Client deleted")} confirmLabel={t("Delete permanently")} onClose={close} message={<>{t("This permanently deletes {name}, their membership history and their login here. To keep the history, set them to inactive instead.", { name: client.name })}{client.payments.length > 0 && me.user.role === "OWNER" && <b className="mt-3 block font-semibold text-red-800">{t("Payments deleted too: {n}, together {amount}. They and their receipts no longer count in your income and reports.", { n: client.payments.length, amount: minor(client.received, me.user.currency) })}</b>}</>}
          onConfirm={async () => { await api("DELETE", `/clients/${id}`); navigate("/clients", true); }} />
      )}
      {open === "plan" && <WithTrainers onClose={close}>{(trainers) => <PlanModal me={me} client={{ ...client, trainerId: client.trainer?.id ?? null }} trainers={withTrainer(trainers, client.trainer)} onClose={close} onSaved={saved} />}</WithTrainers>}
      {open && (open === "session" || (typeof open === "object" && "session" in open)) && <WithTrainers onClose={close}>{(trainers) => <SessionModal me={me} session={typeof open === "object" ? { ...open.session, client } : undefined} clientId={id} clients={[client]} trainers={withTrainer(trainers, client.trainer)} onClose={close} onSaved={saved} />}</WithTrainers>}
      {open && typeof open === "object" && "remove" in open && (
        <ConfirmModal title={t("Remove membership")} done={t("Membership removed")} confirmLabel={t("Remove")} onClose={close} message={t("Remove this membership period? Use this to correct a mistake.")}
          onConfirm={async () => { await api("DELETE", `/clients/${id}/subscriptions/${open.remove}`); saved(); }} />
      )}
    </>
  );
}

const withTrainer = (trainers: Option[], current: Option | null) => (current && !trainers.some((t) => t.id === current.id) ? [...trainers, current] : trainers);

/** The trainer list is only needed once a training form opens. */
function WithTrainers({ children, onClose }: { children: (trainers: Option[]) => React.ReactNode; onClose: () => void }) {
  const { data, error } = useApi<{ trainers: Option[] }>("/training");
  if (error && !data) return <Modal title={t("Training")} onClose={onClose}><Alert>{error}</Alert></Modal>;
  return data ? children(data.trainers) : null;
}

function Balance({ account, currency }: { account: AccountInfo; currency: string }) {
  const received = account.received > 0 && <p className="text-sm text-muted">{t("Received so far: {amount}", { amount: minor(account.received, currency) })}</p>;
  return <>{received}<Open value={account.balance} currency={currency} /></>;
}
function Open({ value, currency }: { value: number; currency: string }) {
  if (value > 0) return <p className="mb-2 text-sm">{t("To pay:")}{" "}<strong className="text-red-800">{minor(value, currency)}</strong></p>;
  return <p className="mb-2 text-sm text-muted">{value < 0 ? t("Paid in advance: {value}", { value: minor(-value, currency) }) : t("Nothing to pay.")}</p>;
}

type Own = TrainingInfo & AccountInfo & { pictures: StoredFile[]; name: string; email: string | null; phone: string | null; photoUrl: string | null; joinedOn: string; membership: Membership; organization: { phone: string | null; address: string | null } };

/** The client's own profile. They can change their picture and add progress pictures; the rest is read-only. */
export function MyMembershipPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Own>("/my/membership");
  if (!data) return <PageLoading error={error} />;
  const { organization, membership } = data;
  const endsSoon = membership.endDate && (membership.state === "EXPIRING" || membership.state === "EXPIRED");
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3"><Avatar name={data.name} url={data.photoUrl} size="size-14" />{t("Hello, {value}", { value: data.name.split(" ")[0] })}</span>} subtitle={t("{companyName}, client since {joinedOn}", { companyName: me.user.companyName, joinedOn: day(data.joinedOn) })} />
      {endsSoon && <p role="status" className="mb-5 rounded-2xl bg-brand-soft px-5 py-4 text-sm font-medium text-brand-dark">{t(membership.state === "EXPIRED" ? "Your membership ended on {date}. Renew it to continue." : "Your membership ends on {date}. Renew it at the front desk.", { date: day(membership.endDate) })}</p>}
      {me.user.modules.includes("payments") && data.balance > 0 && <p role="status" className="mb-5 rounded-2xl bg-gold-soft px-5 py-4 text-sm font-medium text-gold-dark">{t("{amount} is left to pay. Please pay at the front desk.", { amount: minor(data.balance, me.user.currency) })}</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t("My membership")} icon={<CalendarCheck size={16} />} tone="red"><MembershipSummary me={me} membership={membership} account={data} /></Card>
        <Card title={t("Contact {companyName}", { companyName: me.user.companyName })} icon={<Phone size={16} />} tone="blue" delay={60}>
          <p className="text-sm">{organization.phone ? <a className="font-medium text-brand hover:underline" href={`tel:${organization.phone}`}><bdi dir="ltr">{organization.phone}</bdi></a> : t("Ask at the front desk to renew or update your details.")}</p>
          {organization.address && <p className="mt-1 text-sm text-muted">{organization.address}</p>}
        </Card>
        {me.user.modules.includes("training") && <TrainingCard info={data} timezone={me.user.timezone} className="lg:col-span-2" />}
        {(me.uploads || data.pictures.length > 0) && <PicturesCard className="lg:col-span-2" base="/api/v1/my/pictures" addPath="/my/pictures" pictures={data.pictures} canUpload={me.uploads} canDelete hint={t("Add progress photos. The front desk can see them too.")} onChanged={reload} />}
        {me.user.modules.includes("payments") && <Card title={t("Payments and receipts")} icon={<CreditCard size={16} />} tone="green"><Balance account={data} currency={me.user.currency} /><PaymentTable payments={data.payments} /></Card>}
        {me.user.modules.includes("payments") && <CreditCardBox me={me} account={data} />}
        {data.visits && <VisitsCard me={me} visits={data.visits} className="lg:col-span-2" />}
        <Card title={t("Memberships and what was paid")} icon={<HistoryIcon size={16} />} className="lg:col-span-2"><History periods={data.subscriptions} currency={me.user.currency} /></Card>
      </div>
    </>
  );
}
