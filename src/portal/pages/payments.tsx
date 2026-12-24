import { useState } from "react";
import { Plus, Printer } from "lucide-react";
import { MANAGERS, paymentMethods } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { Badge, Button, Card, ConfirmModal, day, Empty, Field, Form, Input, Loading, minor, Modal, PageHeader, Select, today } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me, Payment } from "../types";

type Row = Payment & { client?: { id: string; name: string } };

export function PaymentTable({ payments, onVoid }: { payments: Row[]; onVoid?: (p: Row) => void }) {
  if (!payments.length) return <Empty>{t("No payments yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <div className="min-w-0">
            <div className="font-medium">{p.client ? <Link href={`/clients/${p.client.id}`} className="hover:underline">{p.client.name}</Link> : p.description} {p.voided && <Badge tone="grey">{t("Cancelled")}</Badge>}</div>
            <div className="text-muted">#{p.number}, {day(p.paidOn)}, {t(paymentMethods[p.method])}{p.client && `, ${p.description}`}</div>
          </div>
          <div className="flex items-center gap-4">
            <span className={p.voided ? "tabular-nums text-muted line-through" : "font-semibold tabular-nums"}>{minor(p.amount, p.currency)}</span>
            <Link href={`/payments/${p.id}`} className="font-medium text-brand hover:underline">{t("Receipt")}</Link>
            {onVoid && !p.voided && <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => onVoid(p)}>{t("Cancel")}</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PaymentModal({ me, client, balance, onClose, onSaved }: { me: Me; client?: { id: string; name: string }; balance?: number; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={client ? t("Payment from {name}", { name: client.name }) : t("Record payment")} onClose={onClose}>
      <Form
        submitLabel={t("Save payment")} done={t("Payment saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => { await api("POST", "/payments", { ...v, clientId: client?.id ?? v.clientId, amount: Number(v.amount) }); onSaved(); }}
      >
        {!client && <ClientSelect />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Amount ({currency})", { currency: me.user.currency })} hint={t("Including VAT.")}><Input name="amount" type="number" min="0.01" step="0.01" required defaultValue={balance && balance > 0 ? balance / 100 : undefined} /></Field>
          <Field label={t("Method")}><Select name="method">{Object.entries(paymentMethods).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>
          <Field label={t("Paid on")}><Input name="paidOn" type="date" max={today(me.user.timezone)} defaultValue={today(me.user.timezone)} /></Field>
          <Field label={t("For")}><Input name="description" maxLength={200} defaultValue="Membership" /></Field>
        </div>
      </Form>
    </Modal>
  );
}

function ClientSelect() {
  const { data } = useApi<ClientRow[]>("/clients");
  const clients = (data ?? []).filter((c) => c.status === "ACTIVE").sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Field label={t("Client")}>
      <Select name="clientId" required defaultValue=""><option value="">{t("Choose a client")}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone && `, ${c.phone}`}</option>)}</Select>
    </Field>
  );
}

export function PaymentsPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<{ payments: Row[]; owing: { id: string; name: string; phone: string | null; balance: number }[] }>("/payments");
  const [adding, setAdding] = useState<{ client?: { id: string; name: string }; balance?: number } | null>(null);
  const [voiding, setVoiding] = useState<Row | null>(null);
  return (
    <>
      <PageHeader title={t("Payments")} action={<Button variant="primary" onClick={() => setAdding({})}><Plus size={16} /> {t("Record payment")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <Card title={t("Latest payments")} className="lg:col-span-2"><PaymentTable payments={data.payments} onVoid={MANAGERS.includes(me.user.role) ? setVoiding : undefined} /></Card>
          <Card title={t("Still to pay")}>
            {!data.owing.length ? <Empty>{t("Nobody owes anything.")}</Empty> : (
              <ul className="divide-y divide-line">
                {data.owing.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0"><Link href={`/clients/${o.id}`} className="block truncate font-medium hover:underline">{o.name}</Link><span className="tabular-nums text-muted">{minor(o.balance, me.user.currency)}</span></span>
                    <Button onClick={() => setAdding({ client: o, balance: o.balance })}>{t("Pay")}</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      {adding && <PaymentModal me={me} {...adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />}
      {voiding && (
        <ConfirmModal title={t("Cancel payment")} confirmLabel={t("Cancel this payment")} onClose={() => setVoiding(null)} message={t("Payment #{n} will no longer count. It stays in the list, marked as cancelled.", { n: voiding.number })}
          onConfirm={async () => { await api("DELETE", `/payments/${voiding.id}`); setVoiding(null); reload(); }} />
      )}
    </>
  );
}

type Receipt = Payment & { trn: string | null; clientName: string; organization: { name: string; address: string | null; phone: string | null } };

export function ReceiptPage({ id }: { id: string }) {
  const { data, error } = useApi<Receipt>(`/payments/${id}/receipt`);
  if (!data) return <Loading error={error} />;
  const { organization: org } = data;
  const rows: [string, string][] = [
    [t("Number"), String(data.number)], [t("Date"), day(data.paidOn)], [t("Client"), data.clientName], [t("For"), data.description], [t("Paid by"), t(paymentMethods[data.method])],
  ];
  return (
    <>
      <div className="no-print mb-5 flex justify-between gap-3"><Button onClick={() => window.history.back()}>{t("Back")}</Button><Button variant="primary" onClick={() => window.print()}><Printer size={16} /> {t("Print or save as PDF")}</Button></div>
      <article className="mx-auto max-w-lg glass rounded-3xl p-8 text-sm print:border-0 print:shadow-none">
        <h1 className="text-2xl font-bold">{data.trn ? t("Tax invoice") : t("Receipt")}</h1>
        {data.voided && <p className="mt-2 font-bold text-red-700">{t("CANCELLED")}</p>}
        <div className="mt-4"><p className="font-semibold">{org.name}</p>{org.address && <p>{org.address}</p>}{org.phone && <p><bdi dir="ltr">{org.phone}</bdi></p>}{data.trn && <p>{t("TRN {trn}", { trn: data.trn })}</p>}</div>
        <dl className="mt-6 space-y-2 border-t border-line pt-4">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="text-muted">{k}</dt><dd className="text-end font-medium">{v}</dd></div>)}</dl>
        <dl className="mt-4 space-y-2 border-t border-line pt-4 tabular-nums">
          {data.trn && <><div className="flex justify-between"><dt>{t("Before VAT")}</dt><dd>{minor(data.amount - data.vat, data.currency)}</dd></div><div className="flex justify-between"><dt>{t("VAT 5%")}</dt><dd>{minor(data.vat, data.currency)}</dd></div></>}
          <div className="flex justify-between text-lg font-bold"><dt>{t("Total paid")}</dt><dd>{minor(data.amount, data.currency)}</dd></div>
        </dl>
      </article>
    </>
  );
}
