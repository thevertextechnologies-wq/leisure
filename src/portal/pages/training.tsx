import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Dumbbell, Plus, Target } from "lucide-react";
import { DESK } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { DateInput } from "../components/calendar";
import { Avatar, Badge, Button, Card, clock, ConfirmModal, day as formatDay, Empty, Field, Form, Input, Loading, Modal, PageHeader, Select, shiftDay, Textarea, TextButton, today, weekday } from "../components/ui";
import type { Me, Option, TrainingInfo, TrainingRow } from "../types";

const statuses = { PLANNED: [t("Planned"), "blue"], DONE: [t("Done"), "green"], MISSED: [t("Missed"), "red"] } as const;
type Row = TrainingRow & { client: Option & { photoUrl: string | null } };
type Client = Option & { photoUrl: string | null; goal: string | null; trainingPlan: string | null; trainerId: string | null };
type Training = { sessions: Row[]; clients: Client[]; trainers: Option[] };

export function TrainingPage({ me }: { me: Me }) {
  const { timezone } = me.user;
  const isDesk = DESK.includes(me.user.role);
  const [from, setFrom] = useState(today(timezone));
  const { data, error, reload } = useApi<Training>(`/training?from=${from}`);
  const [editing, setEditing] = useState<{ session?: Row; clientId?: string } | null>(null);
  const [planning, setPlanning] = useState<Client | null>(null);
  const saved = () => { setEditing(null); setPlanning(null); reload(); };
  const days = [...new Set(data?.sessions.map((s) => s.day))];
  const known = new Set(data?.trainers.map((trainer) => trainer.id));
  /** Who looks after whom; clients without a trainer come last. */
  const groups = data ? [
    ...data.trainers.map((trainer) => ({ name: trainer.name, clients: data.clients.filter((c) => c.trainerId === trainer.id) })),
    { name: t("No trainer"), clients: data.clients.filter((c) => !c.trainerId || !known.has(c.trainerId)) },
  ].filter((group) => group.clients.length) : [];
  return (
    <>
      <PageHeader title={t("Training")} subtitle={t("{from} to {from2}", { from: formatDay(from), from2: formatDay(shiftDay(from, 6)) })} action={
        <>
          <Button aria-label={t("Previous week")} onClick={() => setFrom(shiftDay(from, -7))}><ChevronLeft size={16} className="rtl:-scale-x-100" /></Button>
          <Button onClick={() => setFrom(today(timezone))}>{t("This week")}</Button>
          <Button aria-label={t("Next week")} onClick={() => setFrom(shiftDay(from, 7))}><ChevronRight size={16} className="rtl:-scale-x-100" /></Button>
          <Button variant="primary" disabled={!data?.clients.length} onClick={() => setEditing({})}><Plus size={16} /> {t("Add session")}</Button>
        </>
      } />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2 [&>*:last-child]:grow">
          {!data ? <Card><Loading error={error} /></Card> : !days.length ? <Card><Empty>{t("No training sessions in these 7 days.")}</Empty></Card> : days.map((d, i) => (
            <Card key={d} title={weekday(d)} icon={<CalendarDays size={16} />} tone={i ? "gold" : "dark"} delay={i * 50}>
              <ul className="divide-y divide-line">
                {data.sessions.filter((s) => s.day === d).map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                    <span className="w-16 shrink-0 font-semibold tabular-nums sm:w-20">{clock(s.startsAt, timezone)}</span>
                    <Avatar name={s.client.name} url={s.client.photoUrl} />
                    <span className="min-w-24 grow basis-0 sm:basis-40"><span className="block truncate font-semibold">{s.client.name}</span><span className="block truncate text-muted">{[s.title, t("{n} min", { n: s.durationMinutes }), isDesk && s.trainer && t("with {name}", { name: s.trainer.name })].filter(Boolean).join(", ")}</span></span>
                    <span className="flex items-center justify-between gap-4 max-sm:w-full"><Badge tone={statuses[s.status][1]}>{statuses[s.status][0]}</Badge><TextButton onClick={() => setEditing({ session: s })}>{t("View")}</TextButton></span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
        <Card title={isDesk ? t("Clients and trainers") : t("Your clients")} icon={<Dumbbell size={16} />} tone="red" delay={80}>
          {!data ? <Loading error={error} /> : !data.clients.length ? <Empty>{isDesk ? t("No active clients yet.") : t("No clients are assigned to you yet. The front desk does that here.")}</Empty> : (
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {(isDesk ? groups : [{ name: "", clients: data.clients }]).flatMap((group) => [
                group.name && <li key={group.name} className="sticky top-0 z-10 flex justify-between gap-3 bg-silk py-2 text-sm font-bold"><span className="truncate">{group.name}</span><span className="tabular-nums text-muted">{group.clients.length}</span></li>,
                ...group.clients.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-3 text-sm">
                  <Avatar name={c.name} url={c.photoUrl} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.goal ?? t("No goal yet")}</span></span>
                  <TextButton onClick={() => setPlanning(c)}>{t("Plan")}</TextButton>
                </li>
                )),
              ])}
            </ul>
          )}
        </Card>
      </div>
      {editing && data && <SessionModal me={me} {...editing} clients={data.clients} trainers={data.trainers} onClose={() => setEditing(null)} onSaved={saved} />}
      {planning && data && <PlanModal me={me} client={planning} trainers={data.trainers} onClose={() => setPlanning(null)} onSaved={saved} />}
    </>
  );
}

const withCurrent = (options: Option[], current?: Option | null) => (current && !options.some((o) => o.id === current.id) ? [...options, current] : options);

export function PlanModal({ me, client, trainers, onClose, onSaved }: { me: Me; client: { id: string; name: string; goal: string | null; trainingPlan: string | null; trainerId: string | null }; trainers: Option[]; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={t("Training plan of {name}", { name: client.name })} onClose={onClose}>
      <Form done={t("Plan saved")} submitLabel={t("Save plan")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => { await api("PUT", `/clients/${client.id}/training-plan`, v); onSaved(); }}>
        {DESK.includes(me.user.role) && <Field label={t("Trainer")} hint={trainers.length ? t("The trainer then sees this client under Training.") : t("Add trainers under Staff first.")}><Select name="trainerId" defaultValue={client.trainerId ?? ""}><option value="">{t("No trainer")}</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
        <Field label={t("Goal")}><Input name="goal" maxLength={200} placeholder={t("Lose 5 kg by March")} defaultValue={client.goal ?? ""} /></Field>
        <Field label={t("Workout plan")} hint={t("The client sees the goal and the plan.")}><Textarea name="trainingPlan" rows={8} maxLength={6000} defaultValue={client.trainingPlan ?? ""} /></Field>
      </Form>
    </Modal>
  );
}

export function SessionModal({ me, session, clientId, clients, trainers, onClose, onSaved }: { me: Me; session?: TrainingRow & { client: Option }; clientId?: string; clients: Option[]; trainers: Option[]; onClose: () => void; onSaved: () => void }) {
  const { timezone } = me.user;
  const [deleting, setDeleting] = useState(false);
  const only = clients.length === 1 ? clients[0].id : "";
  if (deleting && session) return <ConfirmModal title={t("Delete session")} done={t("Session deleted")} confirmLabel={t("Delete session")} onClose={() => setDeleting(false)} message={t("Delete “{title}” of {name}?", { title: session.title, name: session.client.name })} onConfirm={async () => { await api("DELETE", `/training/${session.id}`); onSaved(); }} />;
  return (
    <Modal title={session ? t("Training session") : t("Add training session")} onClose={onClose}>
      <Form done={t("Session saved")} submitLabel={t("Save session")} footer={session ? <Button variant="danger" onClick={() => setDeleting(true)}>{t("Delete")}</Button> : <Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        await api(session ? "PUT" : "POST", session ? `/training/${session.id}` : "/training", { ...v, durationMinutes: Number(v.durationMinutes), weightKg: v.weightKg ? Number(v.weightKg) : null });
        onSaved();
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Client")}><Select name="clientId" required defaultValue={session?.client.id ?? clientId ?? only}><option value="">{t("Choose a client")}</option>{withCurrent(clients, session?.client).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          {DESK.includes(me.user.role) && <Field label={t("Trainer")}><Select name="trainerId" defaultValue={session?.trainer?.id ?? ""}><option value="">{t("Not set")}</option>{withCurrent(trainers, session?.trainer).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
          <Field label={t("Session")}><Input name="title" remember="session" required minLength={2} maxLength={120} placeholder={t("Upper body")} defaultValue={session?.title} /></Field>
          <Field label={t("Status")}><Select name="status" defaultValue={session?.status ?? "PLANNED"}>{Object.entries(statuses).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</Select></Field>
          <Field label={t("Date")}><DateInput name="day" required defaultValue={session?.day ?? today(timezone)} /></Field>
          <Field label={t("Start time")}><Input name="time" type="time" required defaultValue={session ? new Date(session.startsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timezone }) : ""} /></Field>
          <Field label={t("Length in minutes")}><Input name="durationMinutes" type="number" min={10} max={480} required defaultValue={session?.durationMinutes ?? 60} /></Field>
          <Field label={t("Client's weight in kg")} hint={t("Optional, to follow progress.")}><Input name="weightKg" type="number" min={20} max={400} step={0.1} defaultValue={session?.weightKg ?? ""} /></Field>
          <Field label={t("Exercises and notes")} hint={t("The client sees these.")} className="sm:col-span-2"><Textarea name="notes" rows={5} maxLength={2000} defaultValue={session?.notes ?? ""} /></Field>
        </div>
      </Form>
    </Modal>
  );
}

/** Goal, plan, weight and sessions on a client's profile and in their own portal. */
export function TrainingCard({ info, timezone, action, onOpen, className }: { info: TrainingInfo; timezone: string; action?: React.ReactNode; onOpen?: (s: TrainingRow) => void; className?: string }) {
  const weights = info.training.filter((s) => s.weightKg !== null);
  const change = weights.length > 1 ? Math.round((weights[0].weightKg! - weights[weights.length - 1].weightKg!) * 10) / 10 : 0;
  const done = info.training.filter((s) => s.status === "DONE").length;
  return (
    <Card title={t("Training")} icon={<Dumbbell size={16} />} className={className} action={action}>
      <dl className="grid gap-3 sm:grid-cols-3">
        {([[t("Trainer"), info.trainer?.name ?? t("Not assigned")], [t("Sessions done"), String(done)], [t("Latest weight"), weights.length ? `${weights[0].weightKg} kg${change ? ` (${change > 0 ? "+" : ""}${change} kg)` : ""}` : t("Not recorded")]] as const).map(([k, v]) => <div key={k} className="glass-inset rounded-2xl p-3.5"><dt className="text-sm text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
      </dl>
      {(info.goal || info.trainingPlan) && (
        <div className="mt-4 rounded-2xl bg-gold-soft p-4 text-sm">{info.goal && <p className="flex items-center gap-2 font-semibold"><Target size={16} className="shrink-0 text-brand" /> {info.goal}</p>}{info.trainingPlan && <p className="mt-2 whitespace-pre-wrap break-words">{info.trainingPlan}</p>}</div>
      )}
      {!info.training.length ? <Empty>{t("No training sessions yet.")}</Empty> : (
        <ul className="mt-2 divide-y divide-line">
          {info.training.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 text-sm">
              <span className="min-w-0 grow basis-1/2 sm:basis-56"><span className="flex flex-wrap items-center gap-2 font-semibold">{s.title}<Badge tone={statuses[s.status][1]}>{statuses[s.status][0]}</Badge></span><span className="block text-muted">{[weekday(s.day), clock(s.startsAt, timezone), t("{n} min", { n: s.durationMinutes }), s.trainer && t("with {name}", { name: s.trainer.name }), s.weightKg && `${s.weightKg} kg`].filter(Boolean).join(", ")}</span>{s.notes && <span className="mt-1 block whitespace-pre-wrap break-words">{s.notes}</span>}</span>
              {onOpen && <TextButton onClick={() => onOpen(s)}>{t("View")}</TextButton>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
