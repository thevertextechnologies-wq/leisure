import { useState } from "react";
import { Plus } from "lucide-react";
import { api, useApi } from "../api";
import { Avatar, Badge, Button, Card, ConfirmModal, Empty, Field, Form, Input, Loading, Modal, money, months, PageHeader, Select, StateBadge, Textarea, day } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me, Plan } from "../types";

type Dashboard = { counts: { clients: number; running: number; expiring: number; expired: number; newThisMonth: number }; expiring: ClientRow[]; expired: ClientRow[]; recent: ClientRow[] };

export function DashboardPage({ me }: { me: Me }) {
  const { data, error } = useApi<Dashboard>("/dashboard");
  if (!data) return <Loading error={error} />;
  const { counts } = data;
  const tiles = [
    ["Active clients", counts.clients],
    ["With a running membership", counts.running],
    ["Expiring in 7 days", counts.expiring],
    ["Expired", counts.expired],
    ["Joined this month", counts.newThisMonth],
  ] as const;
  return (
    <>
      <PageHeader title={me.user.companyName} subtitle="Today at a glance" action={<Link href="/clients" className="inline-flex min-h-10 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-dark">View clients</Link>} />
      <dl className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end bg-white p-4 last:max-lg:col-span-2">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="text-3xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-5 lg:grid-cols-3">
        <ClientList title="Expiring soon" rows={data.expiring} empty="Nobody expires in the next 7 days." />
        <ClientList title="Recently expired" rows={data.expired} empty="No expired memberships." />
        <ClientList title="Newest clients" rows={data.recent} empty="Add your first client to get started." joined />
      </div>
    </>
  );
}

function ClientList({ title, rows, empty, joined }: { title: string; rows: ClientRow[]; empty: string; joined?: boolean }) {
  return (
    <Card title={title}>
      {!rows.length ? <Empty>{empty}</Empty> : (
        <ul className="-mx-2">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/clients/${c.id}`} className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-sm hover:bg-canvas">
                <span className="truncate font-medium">{c.name}</span>
                <span className="shrink-0 text-muted">{day(joined ? c.joinedOn : c.membership.endDate)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function PlansPage({ me }: { me: Me }) {
  const { data: plans, error, reload } = useApi<Plan[]>("/plans");
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);
  const add = <Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> Add plan</Button>;
  return (
    <>
      <PageHeader title="Membership plans" subtitle="What clients can sign up for" action={add} />
      {!plans ? <Loading error={error} /> : !plans.length ? <Card><Empty>No plans yet. Add one, such as “Monthly”, then assign it to clients.</Empty></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} title={p.name} action={!p.isActive && <Badge className="bg-slate-100 text-slate-700">Off</Badge>} className="flex flex-col">
              <p className="text-2xl font-bold tabular-nums">{money(p.price, me.user.currency)}</p>
              <p className="text-sm text-muted">for {months(p.durationMonths)}</p>
              {p.description && <p className="mt-3 text-sm">{p.description}</p>}
              <div className="mt-auto flex gap-2 pt-5">
                <Button onClick={() => setEditing(p)}>Edit</Button>
                {!p._count.subscriptions && <Button variant="danger" onClick={() => setDeleting(p)}>Delete</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <PlanModal plan={editing === "new" ? null : editing} currency={me.user.currency} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && (
        <ConfirmModal title="Delete plan" confirmLabel="Delete plan" message={`Delete “${deleting.name}”? No client has used it.`} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `/plans/${deleting.id}`); setDeleting(null); reload(); }} />
      )}
    </>
  );
}

function PlanModal({ plan, currency, onClose, onSaved }: { plan: Plan | null; currency: string; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={plan ? "Edit plan" : "Add plan"} onClose={onClose}>
      <Form
        submitLabel={plan ? "Save plan" : "Add plan"}
        footer={<Button onClick={onClose}>Cancel</Button>}
        onSubmit={async (v) => {
          const body = { name: v.name, description: v.description, price: Number(v.price), durationMonths: Number(v.durationMonths), isActive: v.isActive !== "no" };
          await api(plan ? "PUT" : "POST", plan ? `/plans/${plan.id}` : "/plans", body);
          onSaved();
        }}
      >
        <Field label="Name"><Input name="name" required minLength={2} maxLength={80} placeholder="Monthly" defaultValue={plan?.name} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Price (${currency})`}><Input name="price" type="number" min={0} step={1} required defaultValue={plan?.price} /></Field>
          <Field label="Duration in months"><Input name="durationMonths" type="number" min={1} max={60} step={1} required defaultValue={plan?.durationMonths ?? 1} /></Field>
        </div>
        <Field label="Description (optional)"><Textarea name="description" maxLength={300} defaultValue={plan?.description ?? ""} /></Field>
        {plan && (
          <Field label="Available for new memberships" hint="Price changes apply to new memberships only.">
            <Select name="isActive" defaultValue={plan.isActive ? "yes" : "no"}><option value="yes">Yes</option><option value="no">No, turn this plan off</option></Select>
          </Field>
        )}
      </Form>
    </Modal>
  );
}

const filters = { ALL: "All active", RUNNING: "Running", EXPIRING: "Expiring soon", EXPIRED: "Expired", NONE: "No membership", INACTIVE: "Inactive" } as const;
type Filter = keyof typeof filters;

function matches(c: ClientRow, filter: Filter) {
  if (filter === "INACTIVE" || c.status === "INACTIVE") return filter === c.status;
  if (filter === "ALL") return true;
  if (filter === "RUNNING") return c.membership.state === "ACTIVE" || c.membership.state === "EXPIRING";
  return c.membership.state === filter;
}

export function ClientsPage({ onAdd }: { onAdd: () => void }) {
  const { data, error } = useApi<ClientRow[]>("/clients");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const q = search.trim().toLowerCase();
  const rows = (data ?? []).filter((c) => matches(c, filter) && (!q || [c.name, c.email, c.phone].some((v) => v?.toLowerCase().includes(q))));

  return (
    <>
      <PageHeader title="Clients" action={<Button variant="primary" onClick={onAdd}><Plus size={16} /> Add client</Button>} />
      {!data ? <Loading error={error} /> : (
        <Card>
          <div className="mb-4 flex flex-wrap gap-3">
            <Input aria-label="Search clients" type="search" placeholder="Search name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0! max-w-sm flex-1" />
            <Select aria-label="Filter clients" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="mt-0! w-auto!">
              {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
          {!rows.length ? <Empty>{data.length ? "No clients match." : "No clients yet. Add the first one."}</Empty> : (
            <ul className="divide-y divide-line">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/clients/${c.id}`} className="-mx-2 grid items-center gap-x-4 gap-y-1 rounded-lg px-2 py-3 text-sm hover:bg-canvas sm:grid-cols-[1.5fr_1.5fr_auto_7rem]">
                    <span className="flex min-w-0 items-center gap-3"><Avatar name={c.name} url={c.photoUrl} /><span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.phone || c.email || "No contact details"}</span></span></span>
                    <span className="min-w-0 text-muted"><span className="block truncate">{c.membership.planName ?? "No plan"}</span>{c.membership.endDate && <span className="block">until {day(c.membership.endDate)}</span>}</span>
                    <span>{c.status === "INACTIVE" ? <Badge className="bg-slate-100 text-slate-700">Inactive</Badge> : <StateBadge state={c.membership.state} />}</span>
                    <span className="text-muted sm:text-right">{c.hasLogin ? "Has login" : "No login"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
