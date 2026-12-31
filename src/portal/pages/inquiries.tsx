/** People who asked about a membership: entered at the front desk, counted per day. */
import { useState } from "react";
import { MessageCircleQuestion, Phone, Plus, UserPlus } from "lucide-react";
import { addDays } from "../../../shared/dates";
import { inquirySources } from "../../../shared/config";
import { api, errorText, useApi } from "../api";
import { DateInput } from "../components/calendar";
import { chartColors, Columns, Hint } from "../components/charts";
import { monthDays, named, Pager, step } from "../components/client-months";
import { Badge, Button, Card, ConfirmModal, day, Empty, Field, Form, Input, Loading, Modal, PageHeader, Segmented, Select, Textarea, TextButton, today, toast, weekday } from "../components/ui";
import { t } from "../i18n";
import type { Me } from "../types";

type Status = "OPEN" | "JOINED" | "LOST";
type Inquiry = { id: string; name: string; phone: string | null; source: (typeof inquirySources)[number]; interest: string | null; notes: string | null; askedOn: string; status: Status; byName: string };
const statuses = { OPEN: [t("Open"), "gold"], JOINED: [t("Joined"), "green"], LOST: [t("Not interested"), "grey"] } as const;

function InquiryModal({ me, inquiry, onClose, onSaved }: { me: Me; inquiry: Inquiry | null; onClose: () => void; onSaved: (day: string) => void }) {
  return (
    <Modal title={inquiry ? t("Edit inquiry") : t("Add inquiry")} onClose={onClose}>
      <Form submitLabel={t("Save")} done={t("Saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (values) => { await api(inquiry ? "PUT" : "POST", inquiry ? `/inquiries/${inquiry.id}` : "/inquiries", values); onSaved(values.askedOn); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Full name")}><Input name="name" remember="client" required minLength={2} maxLength={120} autoFocus defaultValue={inquiry?.name} /></Field>
          <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={inquiry?.phone ?? ""} /></Field>
          <Field label={t("How they asked")}><Select name="source" defaultValue={inquiry?.source}>{inquirySources.map((s) => <option key={s} value={s}>{t(s)}</option>)}</Select></Field>
          <Field label={t("Day")}><DateInput name="askedOn" required defaultValue={inquiry?.askedOn ?? today(me.user.timezone)} /></Field>
          <Field label={t("What they asked about")} className="sm:col-span-2"><Input name="interest" maxLength={200} placeholder={t("For example: monthly plan, personal training")} defaultValue={inquiry?.interest ?? ""} /></Field>
          <Field label={t("Notes")} className="sm:col-span-2"><Textarea name="notes" maxLength={1000} defaultValue={inquiry?.notes ?? ""} /></Field>
        </div>
      </Form>
    </Modal>
  );
}

export function InquiriesPage({ me, onAddClient }: { me: Me; /** Opens the client form with what is already known. */ onAddClient: (start: { name: string; phone: string | null; inquiryId: string }) => void }) {
  const { data, error, reload } = useApi<Inquiry[]>("/inquiries");
  const now = today(me.user.timezone);
  const [picked, setPicked] = useState(now);
  const [view, setView] = useState<"DAY" | Status>("DAY");
  const [editing, setEditing] = useState<Inquiry | "new" | null>(null);
  const [deleting, setDeleting] = useState<Inquiry | null>(null);
  const all = data ?? [];
  const counts = new Map<string, number>();
  for (const i of all) counts.set(i.askedOn, (counts.get(i.askedOn) ?? 0) + 1);
  const count = (d: string) => counts.get(d) ?? 0;
  const sum = (list: string[]) => list.reduce((n, d) => n + count(d), 0);
  const first = [now, ...counts.keys()].sort()[0];
  const month = picked.slice(0, 7);
  const days = monthDays(month);
  const totals: [string, number][] = [[t("Today"), count(now)], [t("Yesterday"), count(addDays(now, -1))], [t("Last 7 days"), sum(Array.from({ length: 7 }, (_, i) => addDays(now, -i)))], [t("This month"), sum(monthDays(now.slice(0, 7)))]];
  const rows = all.filter((i) => (view === "DAY" ? i.askedOn === picked : i.status === view));
  const openMonth = (to: string) => setPicked(to === now.slice(0, 7) ? now : [...counts.keys()].filter((d) => d.startsWith(to)).sort().pop() ?? `${to}-01`);
  const setStatus = (i: Inquiry, status: Status) => api("PUT", `/inquiries/${i.id}/status`, { status }).then(() => { toast(t("Saved")); reload(); }, (e) => toast(errorText(e), true));
  return (
    <>
      <PageHeader title={t("Inquiries")} subtitle={t("People who asked, and are not clients yet")} action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> {t("Add inquiry")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <div className="space-y-5">
          <Card title={t("Inquiries by day")} icon={<MessageCircleQuestion size={16} />} tone="gold">
            <Hint>{t("Press a day to see who asked on it.")}</Hint>
            <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
              {totals.map(([name, n]) => <div key={name} className="flex flex-col-reverse rounded-2xl bg-gold-soft px-4 py-2.5"><dt className="text-xs text-ink/75">{name}</dt><dd className="text-2xl font-bold tabular-nums">{n}</dd></div>)}
            </dl>
            <Pager text={`${named(month, "long", "numeric")} · ${sum(days)}`} before={t("Previous month")} after={t("Next month")} back={month > first.slice(0, 7)} next={month < now.slice(0, 7)} onBack={() => openMonth(step(month, -1))} onNext={() => openMonth(step(month, 1))} />
            <Columns label={t("Inquiries by day")} height={230} series={[{ name: t("Inquiries"), color: chartColors[0] }]} picked={days.indexOf(picked)} onPick={(i) => { setPicked(days[i]); setView("DAY"); }}
              rows={days.map((d) => ({ label: String(+d.slice(8)), title: weekday(d), values: [count(d)] }))} />
          </Card>
          <Card>
            <Segmented label={t("Show")} value={view} onChange={setView} options={[["DAY", t("By day")], ...(Object.keys(statuses) as Status[]).map((s) => [s, `${statuses[s][0]} (${all.filter((i) => i.status === s).length})`] as const)]} />
            {view === "DAY" && <div className="mt-3"><Pager text={day(picked)} before={t("Previous day")} after={t("Next day")} back={picked > first} next={picked < now} onBack={() => setPicked(addDays(picked, -1))} onNext={() => setPicked(addDays(picked, 1))} /></div>}
            {!rows.length ? <Empty>{view === "DAY" ? t("Nobody asked on this day.") : t("No inquiries here.")}</Empty> : (
              <ul className="mt-2 divide-y divide-line">
                {rows.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4 text-sm">
                    <div className="min-w-0 flex-1 basis-60">
                      <p className="flex flex-wrap items-center gap-2"><b className="break-words text-base font-semibold">{i.name}</b><Badge tone={statuses[i.status][1]}>{statuses[i.status][0]}</Badge></p>
                      {i.phone && <a href={`tel:${i.phone.replace(/[^\d+]/g, "")}`} className="mt-1 inline-flex min-h-8 items-center gap-1.5 font-medium text-brand-dark"><Phone size={14} /><span dir="ltr">{i.phone}</span></a>}
                      {i.interest && <p className="break-words">{i.interest}</p>}
                      {i.notes && <p className="whitespace-pre-wrap break-words text-muted">{i.notes}</p>}
                      <p className="mt-1 text-xs text-muted">{t(i.source)} · {day(i.askedOn)} · {t("Entered by {name}", { name: i.byName })}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      {i.status !== "JOINED" && <Button onClick={() => onAddClient({ name: i.name, phone: i.phone, inquiryId: i.id })}><UserPlus size={16} /> {t("Make a client")}</Button>}
                      {i.status === "OPEN" ? <TextButton onClick={() => setStatus(i, "LOST")}>{t("Not interested")}</TextButton> : <TextButton onClick={() => setStatus(i, "OPEN")}>{t("Open again")}</TextButton>}
                      <TextButton onClick={() => setEditing(i)}>{t("Edit")}</TextButton>
                      <TextButton danger onClick={() => setDeleting(i)}>{t("Delete")}</TextButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      {editing && <InquiryModal me={me} inquiry={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(d) => { setEditing(null); setPicked(d); setView("DAY"); reload(); }} />}
      {deleting && <ConfirmModal title={t("Delete inquiry")} done={t("Deleted")} confirmLabel={t("Delete")} onClose={() => setDeleting(null)} message={t("The inquiry of {name} is deleted for good.", { name: deleting.name })} onConfirm={async () => { await api("DELETE", `/inquiries/${deleting.id}`); setDeleting(null); reload(); }} />}
    </>
  );
}
