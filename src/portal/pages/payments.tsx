import { useState } from "react";
import { Plus, Printer } from "lucide-react";
import { DESK, MANAGERS, paymentMethods } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { Avatar, Badge, Button, Card, cn, ConfirmModal, day, Empty, Field, Form, Input, Loading, minor, Modal, PageHeader, Select, thumbnail, today } from "../components/ui";
import { Link, navigate } from "../router";
import type { Me, Payment } from "../types";

type Row = Payment & { client?: { id: string; name: string } };

export function PaymentTable({ payments, onVoid, linked = true }: { payments: Row[]; linked?: boolean; onVoid?: (p: Row) => void }) {
  if (!payments.length) return <Empty>{t("No payments yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <div className="min-w-0">
            <div className="font-medium">{p.client ? <ClientName id={p.client.id} name={p.client.name} linked={linked} /> : p.description} {p.voided && <Badge tone="grey">{t("Cancelled")}</Badge>}</div>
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
          <Field label={t("Paid on")}><Input name="paidOn" type="date" max={today(me.user.timezone)} defaultValue={today(me.user.timezone)} /></Field>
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

export function PaymentsPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<{ payments: Row[]; clients: Payer[]; owing: (Payer & { balance: number })[] }>("/payments");
  const linked = DESK.includes(me.user.role);
  const [adding, setAdding] = useState<{ client?: { id: string; name: string }; balance?: number } | null>(null);
  const [voiding, setVoiding] = useState<Row | null>(null);
  return (
    <>
      <PageHeader title={t("Payments")} action={<Button variant="primary" onClick={() => setAdding({})}><Plus size={16} /> {t("Record payment")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <Card title={t("Latest payments")} className="lg:col-span-2"><PaymentTable payments={data.payments} linked={linked} onVoid={MANAGERS.includes(me.user.role) ? setVoiding : undefined} /></Card>
          <Card title={t("Still to pay")}>
            {!data.owing.length ? <Empty>{t("Nobody owes anything.")}</Empty> : (
              <ul className="divide-y divide-line">
                {data.owing.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0"><ClientName id={o.id} name={o.name} linked={linked} className="block truncate font-medium" /><span className="tabular-nums text-muted">{minor(o.balance, me.user.currency)}</span></span>
                    <Button onClick={() => setAdding({ client: o, balance: o.balance })}>{t("Pay")}</Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      {adding && <PaymentModal me={me} clients={data?.clients} {...adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); reload(); }} />}
      {voiding && (
        <ConfirmModal title={t("Cancel payment")} confirmLabel={t("Cancel this payment")} onClose={() => setVoiding(null)} message={t("Payment #{n} will no longer count. It stays in the list, marked as cancelled.", { n: voiding.number })}
          onConfirm={async () => { await api("DELETE", `/payments/${voiding.id}`); setVoiding(null); reload(); }} />
      )}
    </>
  );
}

type Receipt = Payment & { trn: string | null; clientName: string; clientPhotoUrl: string | null; taking: { plan: string | null; from: string | null; until: string | null; trainer: string | null; training: string[] } | null; organization: { name: string; logoUrl: string | null; address: string | null; phone: string | null } };

const Lines = ({ rows }: { rows: [string, string][] }) => (
  <dl className="mt-4 space-y-2 border-t border-line pt-4">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words text-end font-medium">{v}</dd></div>)}</dl>
);

export function ReceiptPage({ id }: { id: string }) {
  const { data, error } = useApi<Receipt>(`/payments/${id}/receipt`);
  if (!data) return <Loading error={error} />;
  const { organization: org } = data;
  const rows: [string, string][] = [
    [t("Number"), String(data.number)], [t("Date"), day(data.paidOn)], [t("For"), data.description], [t("Paid by"), t(paymentMethods[data.method])],
  ];
  const { taking } = data;
  const training: [string, string | null][] = taking ? [
    [t("Membership"), taking.plan], [t("Period"), taking.from && taking.until && t("{from} to {until}", { from: day(taking.from), until: day(taking.until) })], [t("Trainer"), taking.trainer], [t("Training"), taking.training.join(", ")],
  ] : [];
  const taken = training.filter((row): row is [string, string] => !!row[1]);
  return (
    <>
      <div className="no-print mb-5 flex justify-between gap-3"><Button onClick={() => window.history.back()}>{t("Back")}</Button><Button variant="primary" onClick={() => window.print()}><Printer size={16} /> {t("Print or save as PDF")}</Button></div>
      <article className="mx-auto max-w-lg glass rounded-3xl p-8 text-sm print:border-0 print:shadow-none">
        <div className="flex items-start justify-between gap-4"><h1 className="text-2xl font-bold">{data.trn ? t("Tax invoice") : t("Receipt")}</h1>{org.logoUrl && <img src={thumbnail(org.logoUrl, "fit")} alt="" className="h-12 max-w-32 object-contain" />}</div>
        {data.voided && <p className="mt-2 font-bold text-red-700">{t("CANCELLED")}</p>}
        <div className="mt-4"><p className="font-semibold">{org.name}</p>{org.address && <p>{org.address}</p>}{org.phone && <p><bdi dir="ltr">{org.phone}</bdi></p>}{data.trn && <p>{t("TRN {trn}", { trn: data.trn })}</p>}</div>
        <div className="mt-6 flex items-center gap-4 border-t border-line pt-4"><Avatar name={data.clientName} url={data.clientPhotoUrl} size="size-16" /><div className="min-w-0"><p className="text-muted">{t("Client")}</p><p className="break-words text-lg font-bold">{data.clientName}</p></div></div>
        {taken.length > 0 && <Lines rows={taken} />}
        <Lines rows={rows} />
        <dl className="mt-4 space-y-2 border-t border-line pt-4 tabular-nums">
          {data.trn && <><div className="flex justify-between"><dt>{t("Before VAT")}</dt><dd>{minor(data.amount - data.vat, data.currency)}</dd></div><div className="flex justify-between"><dt>{t("VAT 5%")}</dt><dd>{minor(data.vat, data.currency)}</dd></div></>}
          <div className="flex justify-between text-lg font-bold"><dt>{t("Total paid")}</dt><dd>{minor(data.amount, data.currency)}</dd></div>
        </dl>
      </article>
    </>
  );
}
