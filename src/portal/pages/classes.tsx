import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { api, errorText, useApi } from "../api";
import { t } from "../i18n";
import { DateInput } from "../components/calendar";
import { Alert, Badge, Button, Card, Checkbox, clock, ConfirmModal, day as formatDay, Empty, Field, Form, Input, Loading, Modal, PageHeader, Select, shiftDay, today, weekday } from "../components/ui";
import { MANAGERS } from "../../../shared/config";
import { LocationField } from "../components/locations";
import { Link } from "../router";
import type { Me } from "../types";

type Base = { id: string; name: string; room: string | null; location: { name: string } | null; startsAt: string; day: string; durationMinutes: number; capacity: number; ladiesOnly: boolean; cancelledAt: string | null; trainer: { id: string; name: string } | null };
type OwnerClass = Base & { clients: { id: string; name: string; phone: string | null }[] };
type MyClass = Base & { placesLeft: number; booked: boolean };

function byDay<T extends Base>(classes: T[]) {
  const days = new Map<string, T[]>();
  for (const c of classes) days.set(c.day, [...(days.get(c.day) ?? []), c]);
  return [...days];
}

function ClassInfo({ c, timezone }: { c: Base; timezone: string }) {
  const place = [c.trainer && t("with {name}", { name: c.trainer.name }), c.room, c.location?.name, t("{n} min", { n: c.durationMinutes })].filter(Boolean).join(", ");
  return (
    <div className="flex min-w-0 grow basis-64 gap-4">
      <span className="w-16 shrink-0 font-semibold tabular-nums sm:w-20">{clock(c.startsAt, timezone)}</span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-semibold">{c.name}{c.ladiesOnly && <Badge tone="blue">{t("Ladies only")}</Badge>}{c.cancelledAt && <Badge tone="red">{t("Cancelled")}</Badge>}</span>
        <span className="block text-muted">{place}</span>
      </span>
    </div>
  );
}

export function ClassesPage({ me }: { me: Me }) {
  const { timezone, role } = me.user;
  const canEdit = MANAGERS.includes(role);
  const isTrainer = role === "TRAINER";
  const [from, setFrom] = useState(today(timezone));
  const { data, error, reload } = useApi<{ classes: OwnerClass[]; trainers: { id: string; name: string }[] }>(`/classes?from=${from}`);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<OwnerClass | null>(null);
  const [cancelling, setCancelling] = useState<OwnerClass | null>(null);
  return (
    <>
      <PageHeader title={t("Classes")} subtitle={t("{from} to {from2}", { from: formatDay(from), from2: formatDay(shiftDay(from, 6)) })} action={
        <>
          <Button aria-label={t("Previous week")} onClick={() => setFrom(shiftDay(from, -7))}><ChevronLeft size={16} className="rtl:-scale-x-100" /></Button>
          <Button onClick={() => setFrom(today(timezone))}>{t("This week")}</Button>
          <Button aria-label={t("Next week")} onClick={() => setFrom(shiftDay(from, 7))}><ChevronRight size={16} className="rtl:-scale-x-100" /></Button>
          {canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> {t("Add class")}</Button>}
        </>
      } />
      {!data ? <Loading error={error} /> : !data.classes.length ? <Card><Empty>{isTrainer ? t("You have no classes in these 7 days.") : t("No classes in these 7 days.")}</Empty></Card> : (
        <div className="space-y-5">
          {byDay(data.classes).map(([day, classes], i) => (
            <Card key={day} title={weekday(day)} icon={<CalendarDays size={16} />} tone={i ? "gold" : "dark"}>
              <ul className="divide-y divide-line">
                {classes.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm sm:gap-y-3">
                    <ClassInfo c={c} timezone={timezone} />
                    <span className="flex items-center gap-4 max-sm:w-full max-sm:justify-between max-sm:ps-20">
                      <button type="button" className="font-medium text-brand hover:underline" onClick={() => setViewing(c)}>{t("{n} of {n2} booked", { n: c.clients.length, n2: c.capacity })}</button>
                      {canEdit && !c.cancelledAt && new Date(c.startsAt) > new Date() && <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => setCancelling(c)}>{t("Cancel class")}</button>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {adding && data && (
        <Modal title={t("Add class")} onClose={() => setAdding(false)}>
          <Form done={t("Class added")} submitLabel={t("Add class")} footer={<Button onClick={() => setAdding(false)}>{t("Cancel")}</Button>} onSubmit={async (v) => {
            await api("POST", "/classes", { ...v, durationMinutes: Number(v.durationMinutes), capacity: Number(v.capacity), weeks: Number(v.weeks), ladiesOnly: v.ladiesOnly === "on" });
            setAdding(false);
            reload();
          }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("Class name")}><Input name="name" remember="class" required minLength={2} maxLength={80} placeholder={t("Yoga")} /></Field>
              <Field label={t("Trainer")} hint={data.trainers.length ? undefined : t("Add trainers under Staff.")}><Select name="trainerId"><option value="">{t("Not set")}</option>{data.trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
              <Field label={t("Date")}><DateInput name="day" required min={today(timezone)} defaultValue={from < today(timezone) ? today(timezone) : from} /></Field>
              <Field label={t("Start time")}><Input name="time" type="time" required /></Field>
              <Field label={t("Length in minutes")}><Input name="durationMinutes" type="number" min={10} max={480} required defaultValue={60} /></Field>
              <Field label={t("Places")}><Input name="capacity" type="number" min={1} max={500} required defaultValue={15} /></Field>
              <Field label={t("Room")}><Input name="room" maxLength={60} /></Field>
              <LocationField />
              <Field label={t("Repeat weekly")} hint={t("1 means only once.")}><Input name="weeks" type="number" min={1} max={26} required defaultValue={1} /></Field>
            </div>
            <Checkbox name="ladiesOnly" label={t("Ladies only")} />
          </Form>
        </Modal>
      )}
      {viewing && (
        <Modal title={`${viewing.name}, ${weekday(viewing.day)}`} onClose={() => setViewing(null)}>
          {!viewing.clients.length ? <Empty>{t("Nobody has booked yet.")}</Empty> : <ul className="divide-y divide-line text-sm">{viewing.clients.map((c) => <li key={c.id} className="flex justify-between gap-4 py-2.5">{isTrainer ? <span className="font-medium">{c.name}</span> : <Link href={`/clients/${c.id}`} className="font-medium text-brand hover:underline">{c.name}</Link>}<span className="text-muted">{c.phone}</span></li>)}</ul>}
        </Modal>
      )}
      {cancelling && (
        <ConfirmModal title={t("Cancel class")} done={t("Class cancelled")} confirmLabel={t("Cancel this class")} onClose={() => setCancelling(null)}
          message={t("{name} on {day} has {n} booked. Clients see it as cancelled in their portal, but get no message, so call them if it is soon.", { name: cancelling.name, day: weekday(cancelling.day), n: cancelling.clients.length })}
          onConfirm={async () => { await api("DELETE", `/classes/${cancelling.id}`); setCancelling(null); reload(); }} />
      )}
    </>
  );
}

export function MyClassesPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<MyClass[]>("/my/classes");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  async function change(c: MyClass) {
    setBusy(c.id);
    setProblem("");
    await api(c.booked ? "DELETE" : "PUT", `/my/classes/${c.id}`).catch((e) => setProblem(errorText(e)));
    reload();
    setBusy("");
  }
  return (
    <>
      <PageHeader title={t("Classes")} subtitle={t("The next two weeks")} />
      {problem && <div className="mb-4"><Alert>{problem}</Alert></div>}
      {!data ? <Loading error={error} /> : !data.length ? <Card><Empty>{t("No classes are planned yet.")}</Empty></Card> : (
        <div className="space-y-5">
          {byDay(data).map(([day, classes], i) => (
            <Card key={day} title={weekday(day)} icon={<CalendarDays size={16} />} tone={i ? "gold" : "dark"}>
              <ul className="divide-y divide-line">
                {classes.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm sm:gap-y-3">
                    <ClassInfo c={c} timezone={me.user.timezone} />
                    {!c.cancelledAt && (
                      <span className="flex items-center gap-3 max-sm:w-full max-sm:justify-between max-sm:ps-20">
                        <span className="text-muted">{c.booked ? t("You're booked") : c.placesLeft ? t("{n} places left", { n: c.placesLeft }) : t("Full")}</span>
                        {(c.booked || c.placesLeft > 0) && <Button variant={c.booked ? "plain" : "primary"} disabled={busy !== ""} onClick={() => change(c)}>{c.booked ? t("Cancel booking") : t("Book")}</Button>}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
