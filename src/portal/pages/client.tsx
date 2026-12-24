import { useState } from "react";
import { api, useApi } from "../api";
import { FilesCard, ImageUpload } from "../components/uploads";
import { Avatar, Badge, Button, Card, ConfirmModal, day, History, Loading, PageHeader, StateBadge } from "../components/ui";
import { Link, navigate } from "../router";
import type { ClientDetail, Me, Membership, Period } from "../types";
import { EditClientModal, LoginModal, RenewModal, type Credentials } from "./client-forms";

function MembershipSummary({ membership }: { membership: Membership }) {
  return (
    <>
      <StateBadge state={membership.state} />
      {membership.planName && (
        <>
          <p className="mt-3 text-xl font-bold">{membership.planName}</p>
          <p className="text-sm text-muted">{day(membership.startDate)} to {day(membership.endDate)}</p>
        </>
      )}
    </>
  );
}

export function ClientPage({ me, id, onCredentials }: { me: Me; id: string; onCredentials: (c: Credentials) => void }) {
  const { data: client, error, reload } = useApi<ClientDetail>(`/clients/${id}`);
  const [open, setOpen] = useState<"edit" | "renew" | "login" | "delete" | { remove: string } | null>(null);
  if (!client) return <Loading error={error} />;
  const close = () => setOpen(null);
  const saved = () => { close(); reload(); };
  const active = client.status === "ACTIVE";
  const details: [string, string | null][] = [
    ["Phone", client.phone], ["Email", client.email], ["Gender", client.gender], ["Date of birth", client.dateOfBirth && day(client.dateOfBirth)],
    ["Joined on", day(client.joinedOn)], ["Address", client.address], ["Emergency contact", client.emergencyContact], ["Private notes", client.notes],
  ];

  return (
    <>
      <Link href="/clients" className="mb-3 inline-block text-sm font-medium text-brand hover:underline">All clients</Link>
      <PageHeader
        title={<>{client.name} {!active && <Badge className="bg-slate-200 align-middle text-slate-700">Inactive</Badge>}</>}
        action={<><Button variant="danger" onClick={() => setOpen("delete")}>Delete</Button><Button onClick={() => setOpen("edit")}>Edit</Button></>}
      />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2">
          {me.uploads ? <div className="mb-5"><ImageUpload label="photo" name={client.name} url={client.photoUrl} path={`/clients/${id}/photo`} onChanged={reload} /></div> : client.photoUrl && <div className="mb-5"><Avatar name={client.name} url={client.photoUrl} size="size-20" /></div>}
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
          <Card title="Membership">
            <MembershipSummary membership={client.membership} />
            {active && <Button variant="primary" className="mt-4 w-full" onClick={() => setOpen("renew")}>{client.subscriptions.length ? "Renew" : "Add membership"}</Button>}
          </Card>
          <Card title="Login">
            <p className="text-sm text-muted">
              {!client.hasLogin ? (client.email ? "This client can't sign in yet." : "Add an email address first to create a login.")
                : !active ? "Sign-in is blocked while the client is inactive."
                : client.lastLoginAt ? `Last signed in ${new Date(client.lastLoginAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "Has not signed in yet."}
            </p>
            {active && client.email && <Button className="mt-4 w-full" onClick={() => setOpen("login")}>{client.hasLogin ? "Set a new password" : "Create login"}</Button>}
          </Card>
        </div>
        <Card title="Membership history" className="lg:col-span-3"><History periods={client.subscriptions} currency={me.user.currency} onDelete={(remove) => setOpen({ remove })} /></Card>
        {(me.uploads || client.files.length > 0) && <div className="lg:col-span-3"><FilesCard clientId={id} files={client.files} canUpload={me.uploads} onChanged={reload} /></div>}
      </div>

      {open === "edit" && <EditClientModal client={client} onClose={close} onSaved={saved} />}
      {open === "renew" && <RenewModal me={me} client={client} onClose={close} onSaved={saved} />}
      {open === "login" && <LoginModal client={client} onClose={close} onSaved={(c) => { saved(); onCredentials(c); }} />}
      {open === "delete" && (
        <ConfirmModal title="Delete client" confirmLabel="Delete permanently" onClose={close} message={<>This permanently deletes {client.name}, their membership history and their login here. To keep the history, set them to inactive instead.</>}
          onConfirm={async () => { await api("DELETE", `/clients/${id}`); navigate("/clients", true); }} />
      )}
      {open && typeof open === "object" && (
        <ConfirmModal title="Remove membership" confirmLabel="Remove" onClose={close} message="Remove this membership period? Use this to correct a mistake."
          onConfirm={async () => { await api("DELETE", `/clients/${id}/subscriptions/${open.remove}`); saved(); }} />
      )}
    </>
  );
}

type Own = { name: string; email: string | null; phone: string | null; photoUrl: string | null; joinedOn: string; membership: Membership; subscriptions: Period[]; organization: { phone: string | null; address: string | null } };

/** The client's own portal: read-only. */
export function MyMembershipPage({ me }: { me: Me }) {
  const { data, error } = useApi<Own>("/my/membership");
  if (!data) return <Loading error={error} />;
  const { organization } = data;
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{data.photoUrl && <Avatar name={data.name} url={data.photoUrl} size="size-14" />}Hello, {data.name}</span>} subtitle={`${me.user.companyName}, client since ${day(data.joinedOn)}`} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title="My membership"><MembershipSummary membership={data.membership} /></Card>
        <Card title={`Contact ${me.user.companyName}`}>
          <p className="text-sm">{organization.phone ? <a className="font-medium text-brand hover:underline" href={`tel:${organization.phone}`}>{organization.phone}</a> : "Ask at the front desk to renew or update your details."}</p>
          {organization.address && <p className="mt-1 text-sm text-muted">{organization.address}</p>}
        </Card>
        <Card title="History" className="lg:col-span-2"><History periods={data.subscriptions} currency={me.user.currency} /></Card>
      </div>
    </>
  );
}
