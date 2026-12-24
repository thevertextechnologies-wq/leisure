import { useState } from "react";
import { Plus } from "lucide-react";
import { MANAGERS } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { Avatar, Badge, Button, Card, ConfirmModal, Empty, Field, Form, Input, Loading, Modal, money, months, PageHeader, Select, StateBadge, Textarea, day } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me, Plan } from "../types";

export function PlansPage({ me }: { me: Me }) {
  const { data: plans, error, reload } = useApi<Plan[]>("/plans");
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);
  const canEdit = MANAGERS.includes(me.user.role);
  const add = canEdit && <Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> {t("Add plan")}</Button>;
  return (
    <>
      <PageHeader title={t("Membership plans")} subtitle={t("What clients can sign up for")} action={add} />
      {!plans ? <Loading error={error} /> : !plans.length ? <Card><Empty>{t("No plans yet. Add one, such as “Monthly”, then assign it to clients.")}</Empty></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} title={p.name} action={!p.isActive && <Badge tone="grey">{t("Off")}</Badge>} className="flex flex-col">
              <p className="text-2xl font-bold tabular-nums">{money(p.price, me.user.currency)}</p>
              <p className="text-sm text-muted">{t("for {duration}", { duration: months(p.durationMonths) })}</p>
              {p.description && <p className="mt-3 text-sm">{p.description}</p>}
              {canEdit && <div className="mt-auto flex gap-2 pt-5">
                <Button onClick={() => setEditing(p)}>{t("Edit")}</Button>
                {!p._count.subscriptions && <Button variant="danger" onClick={() => setDeleting(p)}>{t("Delete")}</Button>}
              </div>}
            </Card>
          ))}
        </div>
      )}
      {editing && <PlanModal plan={editing === "new" ? null : editing} currency={me.user.currency} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && (
        <ConfirmModal title={t("Delete plan")} confirmLabel={t("Delete plan")} message={t("Delete “{name}”? No client has used it.", { name: deleting.name })} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `/plans/${deleting.id}`); setDeleting(null); reload(); }} />
      )}
    </>
  );
}

function PlanModal({ plan, currency, onClose, onSaved }: { plan: Plan | null; currency: string; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={plan ? t("Edit plan") : t("Add plan")} onClose={onClose}>
      <Form
        submitLabel={plan ? t("Save plan") : t("Add plan")}
        footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => {
          const body = { name: v.name, description: v.description, price: Number(v.price), durationMonths: Number(v.durationMonths), isActive: v.isActive !== "no" };
          await api(plan ? "PUT" : "POST", plan ? `/plans/${plan.id}` : "/plans", body);
          onSaved();
        }}
      >
        <Field label={t("Name")}><Input name="name" required minLength={2} maxLength={80} placeholder={t("Monthly")} defaultValue={plan?.name} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Price ({currency})", { currency })}><Input name="price" type="number" min={0} step={1} required defaultValue={plan?.price} /></Field>
          <Field label={t("Duration in months")}><Input name="durationMonths" type="number" min={1} max={60} step={1} required defaultValue={plan?.durationMonths ?? 1} /></Field>
        </div>
        <Field label={t("Description (optional)")}><Textarea name="description" maxLength={300} defaultValue={plan?.description ?? ""} /></Field>
        {plan && (
          <Field label={t("Available for new memberships")} hint={t("Price changes apply to new memberships only.")}>
            <Select name="isActive" defaultValue={plan.isActive ? "yes" : "no"}><option value="yes">{t("Yes")}</option><option value="no">{t("No, turn this plan off")}</option></Select>
          </Field>
        )}
      </Form>
    </Modal>
  );
}

const filters = { ALL: t("All active"), RUNNING: t("Running"), EXPIRING: t("Expiring soon"), EXPIRED: t("Expired"), NONE: t("No membership"), INACTIVE: t("Inactive") } as const;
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
      <PageHeader title={t("Clients")} action={<Button variant="primary" onClick={onAdd}><Plus size={16} /> {t("Add client")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <Card>
          <div className="mb-4 flex flex-wrap gap-3">
            <Input aria-label={t("Search clients")} type="search" placeholder={t("Search name, email or phone")} value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0! max-w-sm flex-1" />
            <Select aria-label={t("Filter clients")} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="mt-0! w-auto!">
              {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
          {!rows.length ? <Empty>{data.length ? t("No clients match.") : t("No clients yet. Add the first one.")}</Empty> : (
            <ul className="divide-y divide-line">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/clients/${c.id}`} className="-mx-2 grid items-center gap-x-4 gap-y-1 rounded-2xl px-2 py-3 text-sm transition hover:bg-gold-soft sm:grid-cols-[1.5fr_1.5fr_auto_7rem]">
                    <span className="flex min-w-0 items-center gap-3"><Avatar name={c.name} url={c.photoUrl} /><span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.phone || c.email || t("No contact details")}</span></span></span>
                    <span className="min-w-0 text-muted"><span className="block truncate">{c.membership.planName ?? t("No plan")}</span>{c.membership.endDate && <span className="block">{t("until {endDate}", { endDate: day(c.membership.endDate) })}</span>}</span>
                    <span>{c.status === "INACTIVE" ? <Badge tone="grey">{t("Inactive")}</Badge> : <StateBadge state={c.membership.state} />}</span>
                    <span className="text-muted sm:text-end">{c.hasLogin ? t("Has login") : t("No login")}</span>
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
