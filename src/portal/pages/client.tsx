import { useState } from "react";
import { CalendarCheck, CreditCard, History as HistoryIcon, IdCard, KeyRound, Phone, Plus, UserRound } from "lucide-react";
import { MANAGERS } from "../../../shared/config";
import { api, useApi } from "../api";
import { locale, t } from "../i18n";
import { FilesCard, ImageUpload, PicturesCard } from "../components/uploads";
import { Alert, Avatar, Badge, Button, Card, ConfirmModal, day, History, PageLoading, minor, Modal, PageHeader, StateBadge } from "../components/ui";
import { PaymentModal, PaymentTable } from "./payments";
import { Link, navigate } from "../router";
import { PlanModal, SessionModal, TrainingCard } from "./training";
import type { ClientDetail, Me, Membership, Option, Payment, Period, StoredFile, TrainingInfo, TrainingRow } from "../types";
import { EditClientModal, LoginModal, RenewModal, type Credentials } from "./client-forms";

function MembershipSummary({ membership }: { membership: Membership }) {
  return (
    <>
      <StateBadge state={membership.state} />
      {membership.planName && (
        <>
          <p className="mt-3 text-xl font-bold">{membership.planName}</p>
          <p className="text-sm text-muted">{t("{startDate} to {endDate}", { startDate: day(membership.startDate), endDate: day(membership.endDate) })}</p>
        </>
      )}
    </>
  );
}

export function ClientPage({ me, id, onCredentials }: { me: Me; id: string; onCredentials: (c: Credentials) => void }) {
  const { data: client, error, reload } = useApi<ClientDetail>(`/clients/${id}`);
  const [open, setOpen] = useState<"edit" | "renew" | "login" | "delete" | "pay" | "plan" | "session" | { remove: string } | { session: TrainingRow } | null>(null);
  if (!client) return <PageLoading error={error} />;
  const close = () => setOpen(null);
  const saved = () => { close(); reload(); };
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
        title={<span className="flex flex-wrap items-center gap-3"><Avatar name={client.name} url={client.photoUrl} size="size-14" />{client.name} {!active && <Badge>{t("Inactive")}</Badge>}</span>}
        action={<>{canDelete && <Button variant="danger" onClick={() => setOpen("delete")}>{t("Delete")}</Button>}<Button onClick={() => setOpen("edit")}>{t("Edit")}</Button></>}
      />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card title={t("Details")} icon={<UserRound size={16} />} tone="blue" className="lg:col-span-2">
          {me.uploads ? <div className="mb-5"><ImageUpload label="photo" name={client.name} url={client.photoUrl} path={`/clients/${id}/photo`} onChanged={reload} /></div> : null}
          <dl className="grid gap-4 sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className={label === "Private notes" ? "sm:col-span-2" : undefined}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm font-medium">{value || "–"}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <div className="space-y-5">
          <Card title={t("Membership")} icon={<IdCard size={16} />} tone="red" delay={60}>
            <MembershipSummary membership={client.membership} />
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
          <Card title={t("Payments and receipts")} icon={<CreditCard size={16} />} tone="green" className="lg:col-span-3" action={<Button onClick={() => setOpen("pay")}>{t("Record payment")}</Button>}>
            <Balance value={client.balance} currency={me.user.currency} />
            <PaymentTable payments={client.payments} />
          </Card>
        )}
        <Card title={t("Membership history")} icon={<HistoryIcon size={16} />} className="lg:col-span-3"><History periods={client.subscriptions} currency={me.user.currency} onDelete={canDelete ? (remove) => setOpen({ remove }) : undefined} /></Card>
        {(me.uploads || client.files.length > 0) && <div className="lg:col-span-3"><FilesCard clientId={id} files={client.files} canUpload={me.uploads} canDelete={canDelete} onChanged={reload} /></div>}
      </div>

      {open === "pay" && <PaymentModal me={me} client={client} balance={client.balance} onClose={close} onSaved={saved} />}
      {open === "edit" && <EditClientModal client={client} onClose={close} onSaved={saved} />}
      {open === "renew" && <RenewModal me={me} client={client} onClose={close} onSaved={saved} />}
      {open === "login" && <LoginModal client={client} onClose={close} onSaved={(c) => { saved(); onCredentials(c); }} />}
      {open === "delete" && (
        <ConfirmModal title={t("Delete client")} confirmLabel={t("Delete permanently")} onClose={close} message={<>{t("This permanently deletes {name}, their membership history and their login here. To keep the history, set them to inactive instead.", { name: client.name })}</>}
          onConfirm={async () => { await api("DELETE", `/clients/${id}`); navigate("/clients", true); }} />
      )}
      {open === "plan" && <WithTrainers onClose={close}>{(trainers) => <PlanModal me={me} client={{ ...client, trainerId: client.trainer?.id ?? null }} trainers={withTrainer(trainers, client.trainer)} onClose={close} onSaved={saved} />}</WithTrainers>}
      {open && (open === "session" || (typeof open === "object" && "session" in open)) && <WithTrainers onClose={close}>{(trainers) => <SessionModal me={me} session={typeof open === "object" ? { ...open.session, client } : undefined} clientId={id} clients={[client]} trainers={withTrainer(trainers, client.trainer)} onClose={close} onSaved={saved} />}</WithTrainers>}
      {open && typeof open === "object" && "remove" in open && (
        <ConfirmModal title={t("Remove membership")} confirmLabel={t("Remove")} onClose={close} message={t("Remove this membership period? Use this to correct a mistake.")}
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

function Balance({ value, currency }: { value: number; currency: string }) {
  if (value > 0) return <p className="mb-2 text-sm">{t("To pay:")}{" "}<strong className="text-red-800">{minor(value, currency)}</strong></p>;
  return <p className="mb-2 text-sm text-muted">{value < 0 ? t("Paid in advance: {value}", { value: minor(-value, currency) }) : t("Nothing to pay.")}</p>;
}

type Own = TrainingInfo & { pictures: StoredFile[]; payments: Payment[]; balance: number; name: string; email: string | null; phone: string | null; photoUrl: string | null; joinedOn: string; membership: Membership; subscriptions: Period[]; organization: { phone: string | null; address: string | null } };

/** The client's own profile. They can change their picture and add progress pictures; the rest is read-only. */
export function MyMembershipPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Own>("/my/membership");
  if (!data) return <PageLoading error={error} />;
  const { organization } = data;
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3"><Avatar name={data.name} url={data.photoUrl} size="size-14" />{t("Hello, {value}", { value: data.name.split(" ")[0] })}</span>} subtitle={t("{companyName}, client since {joinedOn}", { companyName: me.user.companyName, joinedOn: day(data.joinedOn) })} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title={t("My membership")} icon={<CalendarCheck size={16} />} tone="red"><MembershipSummary membership={data.membership} /></Card>
        <Card title={t("Contact {companyName}", { companyName: me.user.companyName })} icon={<Phone size={16} />} tone="blue" delay={60}>
          <p className="text-sm">{organization.phone ? <a className="font-medium text-brand hover:underline" href={`tel:${organization.phone}`}><bdi dir="ltr">{organization.phone}</bdi></a> : t("Ask at the front desk to renew or update your details.")}</p>
          {organization.address && <p className="mt-1 text-sm text-muted">{organization.address}</p>}
        </Card>
        {me.user.modules.includes("training") && <TrainingCard info={data} timezone={me.user.timezone} className="lg:col-span-2" />}
        {(me.uploads || data.pictures.length > 0) && <PicturesCard className="lg:col-span-2" base="/api/v1/my/pictures" addPath="/my/pictures" pictures={data.pictures} canUpload={me.uploads} canDelete hint={t("Add progress photos. The front desk can see them too.")} onChanged={reload} />}
        {me.user.modules.includes("payments") && <Card title={t("Payments and receipts")} icon={<CreditCard size={16} />} tone="green" className="lg:col-span-2"><Balance value={data.balance} currency={me.user.currency} /><PaymentTable payments={data.payments} /></Card>}
        <Card title={t("Membership history")} icon={<HistoryIcon size={16} />} className="lg:col-span-2"><History periods={data.subscriptions} currency={me.user.currency} /></Card>
      </div>
    </>
  );
}
