import { useState } from "react";
import { CreditCard, Plus, Wallet } from "lucide-react";
import { DESK, MANAGERS, paymentMethods } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { RemindButton, timeLeft } from "../components/subscription";
import { DateInput } from "../components/calendar";
import { Badge, Button, Card, cn, ConfirmModal, day, Empty, Field, Form, Input, KindBadge, Loading, minor, Modal, PageHeader, planLabel, Segmented, Select, shiftDay, today, usePhone } from "../components/ui";
import { Link, navigate } from "../router";
import { voucherNumber, description } from "./receipt";
import type { Me, Payment, Period } from "../types";

type Row = Payment & { client?: { id: string; name: string } };

export function PaymentTable({ payments, onVoid, linked = true }: { payments: Row[]; linked?: boolean; onVoid?: (p: Row) => void }) {
  if (!payments.length) return <Empty>{t("No payments yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => (
        <li key={p.id} className="flex items-start justify-between gap-x-4 gap-y-1 py-3 text-sm sm:flex-wrap sm:items-center">
          <div className="min-w-0 break-words">
            <div className="font-medium">{p.client ? <ClientName id={p.client.id} name={p.client.name} linked={linked} /> : description(p.description)} <KindBadge kind={p.kind} /> {p.voided && <Badge tone="grey">{t("Cancelled")}</Badge>}</div>
            <div className="text-muted"><bdi>{voucherNumber(p.number)}</bdi>, {day(p.paidOn)}, {t(paymentMethods[p.method])}{p.client && `, ${description(p.description)}`}</div>
          </div>
          <div className="flex shrink-0 items-center gap-4 max-sm:flex-col max-sm:items-end max-sm:gap-1">
            <span className={p.voided ? "tabular-nums text-muted line-through" : "font-semibold tabular-nums"}>{minor(p.amount, p.currency)}</span>
            <span className="flex gap-4">
              <Link href={`/payments/${p.id}`} className="font-medium text-brand hover:underline">{t("Receipt")}</Link>
              {onVoid && !p.voided && <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => onVoid(p)}>{t("Cancel")}</button>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

type Payer = { id: string; name: string; phone: string | null };
/** An accountant has no access to clients' profiles, so there the name is not a link. */
const ClientName = ({ id, name, linked, className }: { id: string; name: string; linked: boolean; className?: string }) =>
  linked ? <Link href={`/clients/${id}`} className={cn("hover:underline", className)}>{name}</Link> : <span className={className}>{name}</span>;

export function PaymentModal({ me, client, clients = [], balance, onClose, onSaved }: { me: Me; client?: { id: string; name: string }; clients?: Payer[]; balance?: number; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={client ? t("Payment from {name}", { name: client.name }) : t("Record payment")} onClose={onClose}>
      <Form
        submitLabel={t("Save payment")} done={t("Payment saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => {
          const { id } = await api<{ id: string }>("POST", "/payments", { ...v, clientId: client?.id ?? v.clientId, amount: Number(v.amount) });
          onSaved();
          navigate(`/payments/${id}`); // the receipt, ready to print
        }}
      >
        {!client && <ClientSelect clients={clients} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Amount ({currency})", { currency: me.user.currency })} hint={t("Including VAT.")}><Input name="amount" type="number" min="0.01" step="0.01" required defaultValue={balance && balance > 0 ? balance / 100 : undefined} /></Field>
          <Field label={t("Method")}><Select name="method">{Object.entries(paymentMethods).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>
          <Field label={t("Paid on")}><DateInput name="paidOn" max={today(me.user.timezone)} defaultValue={today(me.user.timezone)} /></Field>
          <Field label={t("For")}><Input name="description" maxLength={200} defaultValue="Membership" /></Field>
        </div>
      </Form>
    </Modal>
  );
}

function ClientSelect({ clients }: { clients: Payer[] }) {
  return (
    <Field label={t("Client")}>
      <Select name="clientId" required defaultValue=""><option value="">{t("Choose a client")}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone && `, ${c.phone}`}</option>)}</Select>
    </Field>
  );
}

type AccountRow = Payer & { active: boolean; period: Period | null; end: string | null; received: number; balance: number; next: { on: string; amount: number } | null };
type Payments = { payments: Row[]; clients: Payer[]; accounts: AccountRow[]; owing: (Payer & { balance: number })[]; totals: { received: number; due: number; credit: number; expected: number; lapsed: number } };

export function PaymentsPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Payments>("/payments");
  const { currency } = me.user;
  const linked = DESK.includes(me.user.role);
  const [view, setView] = useState<"payments" | "clients">("payments");
  const [adding, setAdding] = useState<{ client?: { id: string; name: string }; balance?: number } | null>(null);
  const [voiding, setVoiding] = useState<Row | null>(null);
  const totals: [string, number, string?][] = data ? [
    [t("Received so far"), data.totals.received], [t("Still to pay"), data.totals.due], [t("Clients' credit"), data.totals.credit],
    [t("Expected in 30 days"), data.totals.expected, t("If memberships that end are renewed")], [t("Ended, not renewed"), data.totals.lapsed, t("What their renewals would bring")],
  ] : [];
  return (
    <>
      <PageHeader title={t("Payments")} action={<><Segmented label={t("View")} options={[["payments", t("Payments")], ["clients", t("By client")]] as const} value={view} onChange={setView} /><Button variant="primary" onClick={() => setAdding({})}><Plus size={16} /> {t("Record payment")}</Button></>} />
      {!data ? <Loading error={error} /> : (
        <>
          <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {totals.map(([label, amount, note], i) => <div key={label} className={cn("tone-tile rounded-2xl p-4 last:col-span-2 xl:last:col-span-1", (["tone-green", "tone-red", "tone-gold", "tone-blue", "tone-grey"] as const)[i])}><dt className="text-sm text-ink/75">{label}</dt><dd className="mt-1 text-lg font-bold tabular-nums">{minor(amount, currency)}</dd>{note && <dd className="mt-0.5 text-xs text-ink/70">{note}</dd>}</div>)}
          </dl>
          {view === "clients" ? <AccountTable me={me} rows={data.accounts} linked={linked} onPay={(row) => setAdding({ client: row, balance: row.balance })} /> : (
            <div className="grid gap-5 lg:grid-cols-3">
              <Card title={t("Latest payments")} icon={<CreditCard size={16} />} tone="dark" className="lg:col-span-2"><PaymentTable payments={data.payments} linked={linked} onVoid={MANAGERS.includes(me.user.role) ? setVoiding : undefined} /></Card>
              <Card title={t("Still to pay")} icon={<Wallet size={16} />} tone="red">
                {!data.owing.length ? <Empty>{t("Nobody owes anything.")}</Empty> : (
                  <ul className="divide-y divide-line">
                    {data.owing.map((o) => (
                      <li key={o.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                        <span className="min-w-0"><ClientName id={o.id} name={o.name} linked={linked} className="block truncate font-medium" /><span className="tabular-nums text-muted">{minor(o.balance, currency)}</span></span>
                        <Button onClick={() => setAdding({ client: o, balance: o.balance })}>{t("Pay")}</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
        </>
      )}
      {adding && <PaymentModal me={me} clients={data?.clients} {...adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />}
      {voiding && (
        <ConfirmModal title={t("Cancel payment")} done={t("Payment cancelled")} confirmLabel={t("Cancel this payment")} onClose={() => setVoiding(null)} message={t("Payment #{n} will no longer count. It stays in the list, marked as cancelled.", { n: voiding.number })}
          onConfirm={async () => { await api("DELETE", `/payments/${voiding.id}`); setVoiding(null); reload(); }} />
      )}
    </>
  );
}

/** One line per client: the membership, when it ends, what came in for it and what comes next. */
function AccountTable({ me, rows, linked, onPay }: { me: Me; rows: AccountRow[]; linked: boolean; onPay: (row: AccountRow) => void }) {
  const { currency, timezone } = me.user;
  const amount = (value: number | null | undefined) => (value === null || value === undefined ? "–" : minor(value, currency));
  const now = today(timezone);
  const phone = usePhone();
  return (
    <Card title={t("Every client's membership and money")} icon={<Wallet size={16} />} tone="dark">
      {!rows.length ? <Empty>{t("No memberships yet.")}</Empty> : phone ? (
        <ul className="divide-y divide-line">
          {rows.map((r) => {
            const soon = !!r.end && r.active && r.end < shiftDay(now, 7);
            return (
              <li key={r.id} className="py-4 text-sm first:pt-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <ClientName id={r.id} name={r.name} linked={linked} className="block break-words font-semibold" />
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">{r.period ? <>{planLabel(r.period.planName)} <KindBadge kind={r.period.kind} /></> : t("No plan")}{!r.active && <Badge>{t("Inactive")}</Badge>}</span>
                  </div>
                  {r.end && <div className="shrink-0 text-end text-xs"><span className="block text-muted">{t("Expires on")}</span><span className="block font-medium tabular-nums">{day(r.end)}</span>{r.active && <span className={cn("block", soon ? "font-medium text-red-700" : "text-muted")}>{timeLeft(r.end, timezone)}</span>}</div>}
                </div>
                <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-2xl bg-navy/4 px-3 py-2">
                  {([[t("Price"), r.period ? amount(r.period.price * 100) : "–"], [t("Paid"), amount(r.period?.paid)], [t("Left to pay"), amount(Math.max(0, r.balance)), r.balance > 0]] as const).map(([label, value, open]) => (
                    <div key={label} className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className={cn("break-words text-xs font-semibold tabular-nums", open && "text-red-800")}>{value}</dd></div>
                  ))}
                </dl>
                {(r.next || r.balance !== 0 || soon) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted">{r.balance < 0 && <span className="block text-leaf-dark">{t("Credit {amount}", { amount: minor(-r.balance, currency) })}</span>}{r.next && <>{t("Next payment")}: <span className="font-medium tabular-nums text-ink"><bdi>{amount(r.next.amount)}</bdi></span>, <bdi>{day(r.next.on)}</bdi></>}</span>
                    <span className="ms-auto flex gap-2">{soon && <RemindButton me={me} name={r.name} phone={r.phone} membership={{ endDate: r.end }} compact />}{r.balance > 0 && <Button onClick={() => onPay(r)}>{t("Pay")}</Button>}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[60rem] text-start text-sm">
            <thead className="text-xs text-muted"><tr>{[t("Client"), t("Membership"), t("Expires on"), t("Price"), t("Paid"), t("Left to pay"), t("Next payment"), ""].map((h, i) => <th key={i} scope="col" className={cn("px-2 pb-2 font-medium", i > 2 && i < 7 ? "text-end" : "text-start")}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-3"><ClientName id={r.id} name={r.name} linked={linked} className="font-semibold" />{!r.active && <span className="ms-2"><Badge>{t("Inactive")}</Badge></span>}</td>
                  <td className="px-2 py-3"><span className="flex flex-wrap items-center gap-2">{r.period ? <>{planLabel(r.period.planName)} <KindBadge kind={r.period.kind} /></> : "–"}</span></td>
                  <td className="px-2 py-3"><span className="block font-medium tabular-nums">{day(r.end)}</span>{r.end && r.active && <span className={cn("block text-xs", r.end < shiftDay(now, 7) ? "font-medium text-red-700" : "text-muted")}>{timeLeft(r.end, timezone)}</span>}</td>
                  <td className="px-2 py-3 text-end tabular-nums">{r.period ? amount(r.period.price * 100) : "–"}</td>
                  <td className="px-2 py-3 text-end tabular-nums">{amount(r.period?.paid)}</td>
                  <td className={cn("px-2 py-3 text-end tabular-nums", r.balance > 0 && "font-semibold text-red-800")}>{amount(Math.max(0, r.balance))}{r.balance < 0 && <span className="block text-xs text-leaf-dark">{t("Credit {amount}", { amount: minor(-r.balance, currency) })}</span>}</td>
                  <td className="px-2 py-3 text-end tabular-nums">{r.next ? <>{amount(r.next.amount)}<span className="block text-xs text-muted">{day(r.next.on)}</span></> : "–"}</td>
                  <td className="px-2 py-3"><span className="flex justify-end gap-2">{r.active && r.end && r.end < shiftDay(now, 7) && <RemindButton me={me} name={r.name} phone={r.phone} membership={{ endDate: r.end }} compact />}{r.balance > 0 && <Button onClick={() => onPay(r)}>{t("Pay")}</Button>}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
