import { useState } from "react";
import { Archive, Plus, Tag } from "lucide-react";
import { MANAGERS, subscriptionTerms, termName } from "../../../shared/config";
import { api, LIVE, useApi, usePolling } from "../api";
import { t } from "../i18n";
import { ClientsGraphs } from "../components/client-graphs";
import { Avatar, Badge, Button, Card, cn, ConfirmModal, day, Empty, Field, Form, Input, KindBadge, Loading, minor, Modal, money, months, PageHeader, planLabel, Select, StateBadge } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me, Plan } from "../types";

/** The price of each length. Plans with other names, from before, can only be removed. */
export function PlansPage({ me }: { me: Me }) {
  const { data: plans, error, reload } = useApi<Plan[]>("/plans");
  const [editing, setEditing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);
  const canEdit = MANAGERS.includes(me.user.role);
  const terms: string[] = subscriptionTerms.map((term) => term.name);
  const old = plans?.filter((p) => !terms.includes(p.name)) ?? [];
  return (
    <>
      <PageHeader title={t("Subscriptions")} subtitle={t("The usual price of each length. It is filled in when you add or renew a client, and can be changed there.")} />
      {!plans ? <Loading error={error} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {subscriptionTerms.map(({ months: n, name }, i) => {
              const saved = plans.find((p) => p.name === name);
              return (
                <Card key={n} title={planLabel(name)} icon={<Tag size={16} />} tone={(["dark", "gold", "red", "green"] as const)[i % 4]} className="flex flex-col">
                  <p className="text-xl font-bold tabular-nums sm:text-2xl">{saved ? money(saved.price, me.user.currency) : <span className="text-base font-medium text-muted">{t("No price yet")}</span>}</p>
                  {canEdit && <Button className="mt-4 self-start max-sm:w-full max-sm:px-2! sm:mt-5" variant={saved ? "plain" : "primary"} onClick={() => setEditing(n)}>{saved ? t("Change price") : t("Set price")}</Button>}
                </Card>
              );
            })}
          </div>
          {canEdit && old.length > 0 && (
            <Card title={t("Old plans")} icon={<Archive size={16} />} tone="grey" className="mt-5">
              <p className="text-sm text-muted">{t("These are no longer offered. Clients who have one keep it until it ends.")}</p>
              <ul className="mt-2 divide-y divide-line">
                {old.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="text-muted">{months(p.durationMonths)}, {money(p.price, me.user.currency)}</span></span>
                    {p._count.subscriptions ? <span className="shrink-0 text-muted">{t("Used {n} times", { n: p._count.subscriptions })}</span> : <Button variant="danger" onClick={() => setDeleting(p)}>{t("Delete")}</Button>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      {editing && plans && <PriceModal months={editing} plan={plans.find((p) => p.name === termName(editing))} currency={me.user.currency} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && (
        <ConfirmModal title={t("Delete plan")} done={t("Plan deleted")} confirmLabel={t("Delete plan")} message={t("Delete “{name}”? No client has used it.", { name: deleting.name })} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `/plans/${deleting.id}`); setDeleting(null); reload(); }} />
      )}
    </>
  );
}

function PriceModal({ months: length, plan, currency, onClose, onSaved }: { months: number; plan?: Plan; currency: string; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={planLabel(termName(length))} onClose={onClose}>
      <Form submitLabel={t("Save price")} done={t("Saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => {
          await api(plan ? "PUT" : "POST", plan ? `/plans/${plan.id}` : "/plans", { name: termName(length), price: Number(v.price), durationMonths: length, isActive: true });
          onSaved();
        }}
      >
        <Field label={t("Price ({currency})", { currency })} hint={t("Price changes apply to new memberships only.")}><Input name="price" type="number" min={0} step={1} required autoFocus defaultValue={plan?.price} /></Field>
      </Form>
    </Modal>
  );
}

const filters = { ALL: t("All active"), RUNNING: t("Running"), EXPIRING: t("Expiring soon"), EXPIRED: t("Expired"), NEW: t("New clients"), RENEWAL: t("Renewed"), OWING: t("Money to pay"), NONE: t("No membership"), INACTIVE: t("Inactive") } as const;
type Filter = keyof typeof filters;

function matches(c: ClientRow, filter: Filter) {
  if (filter === "INACTIVE" || c.status === "INACTIVE") return filter === c.status;
  if (filter === "ALL") return true;
  if (filter === "RUNNING") return c.membership.state === "ACTIVE" || c.membership.state === "EXPIRING";
  if (filter === "OWING") return c.balance > 0;
  if (filter === "NEW" || filter === "RENEWAL") return c.kind === filter;
  return c.membership.state === filter;
}

export function ClientsPage({ me, onAdd }: { me: Me; onAdd: () => void }) {
  const { data, error, reload } = useApi<ClientRow[]>("/clients");
  usePolling(reload, LIVE);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const q = search.trim().toLowerCase();
  const rows = (data ?? []).filter((c) => matches(c, filter) && (!q || [c.name, c.email, c.phone].some((v) => v?.toLowerCase().includes(q))));

  return (
    <>
      <PageHeader title={t("Clients")} action={<>
        <Input data-tour="client-search" aria-label={t("Search clients")} type="search" placeholder={t("Search name, email or phone")} value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0! w-full sm:w-80!" />
        <Button data-tour="add-client" variant="primary" onClick={onAdd}><Plus size={16} /> {t("Add client")}</Button>
      </>} />
      {/* While searching, the results move up to the search bar. */}
      {data && data.length > 0 && !q && <ClientsGraphs me={me} clients={data} />}
      {!data ? <Loading error={error} /> : (
        <Card>
          <div className="mb-4 flex flex-wrap gap-3">
            <Select aria-label={t("Filter clients")} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="mt-0! w-auto!">
              {Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
          </div>
          {!rows.length ? <Empty>{data.length ? t("No clients match.") : t("No clients yet. Add the first one.")}</Empty> : (
            <ul className="divide-y divide-line">
              {/* On a phone: who and the state, then the membership and the money under it. */}
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/clients/${c.id}`} className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl px-2 py-3 text-sm transition hover:bg-gold-soft sm:grid sm:grid-cols-[1.5fr_1.2fr_1fr_10rem] sm:gap-x-4 sm:gap-y-1">
                    <span className="flex min-w-0 items-center gap-3 max-sm:grow max-sm:basis-1/2"><Avatar name={c.name} url={c.photoUrl} /><span className="min-w-0"><span className="break-words font-semibold max-sm:line-clamp-2 sm:block sm:truncate">{c.name}</span><span className="block truncate text-muted">{c.phone || c.email ? <bdi>{c.phone || c.email}</bdi> : t("No contact details")}</span></span></span>
                    <span className="min-w-0 text-muted max-sm:order-1 max-sm:flex max-sm:grow max-sm:basis-1/2 max-sm:flex-wrap max-sm:gap-x-2 max-sm:ps-13 max-sm:text-xs"><span className="block truncate max-sm:font-semibold max-sm:text-ink">{c.membership.planName ? planLabel(c.membership.planName) : t("No plan")}</span>{c.membership.endDate && <span className="block">{t("Expires on {endDate}", { endDate: day(c.membership.endDate) })}</span>}</span>
                    <span>{c.status === "INACTIVE" ? <Badge tone="grey">{t("Inactive")}</Badge> : <span className="flex flex-wrap gap-1.5 max-sm:flex-col max-sm:items-end max-sm:gap-1"><StateBadge state={c.membership.state} /><KindBadge kind={c.kind} /></span>}</span>
                    <span className="text-end text-muted max-sm:order-1 max-sm:text-xs">{c.balance > 0 && <span className="block font-medium text-red-800">{t("To pay:")} <span className="tabular-nums max-sm:block">{minor(c.balance, me.user.currency)}</span></span>}<span className={cn(c.balance > 0 && "max-sm:hidden")}>{c.hasLogin ? t("Has login") : t("No login")}</span></span>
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
