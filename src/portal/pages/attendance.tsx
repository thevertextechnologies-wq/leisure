import { useEffect, useState } from "react";
import { MANAGERS } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { CLOCK_EVENT } from "../components/Shell";
import { Badge, Button, Card, clock, ConfirmModal, day, duration, Empty, Field, Form, Input, Loading, Modal, PageHeader, Segmented, TextButton, today } from "../components/ui";
import type { Me } from "../types";

type Entry = { id: string; person: string; day: string; clockInAt: string; clockOutAt: string | null; inLocation: string | null; outLocation: string | null; outOutside: boolean; missedClockOut: boolean; minutes: number | null; corrected: boolean };
type Month = { month: string; records: Entry[]; totals: { person: string; days: number; minutes: number }[] };

function Entries({ rows, timezone, named, onEdit, onDelete }: { rows: Entry[]; timezone: string; named?: boolean; onEdit?: (e: Entry) => void; onDelete?: (e: Entry) => void }) {
  if (!rows.length) return <Empty>{t("No attendance yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <span className="min-w-0 grow basis-56">
            <span className="flex flex-wrap items-center gap-2 font-semibold">{named ? r.person : day(r.day)}{r.corrected && <Badge tone="blue">{t("Corrected")}</Badge>}{r.outOutside && <Badge tone="gold">{t("Clocked out elsewhere")}</Badge>}{r.missedClockOut && <Badge tone="red">{t("No clock-out")}</Badge>}</span>
            <span className="block text-muted">{[named && day(r.day), r.inLocation].filter(Boolean).join(", ")}</span>
          </span>
          <span className="tabular-nums">{t("{from} to {until}", { from: clock(r.clockInAt, timezone), until: r.clockOutAt ? clock(r.clockOutAt, timezone) : r.missedClockOut ? "–" : t("now") })}</span>
          <span className="w-24 text-end font-semibold tabular-nums">{r.minutes === null ? "" : duration(r.minutes)}</span>
          {onEdit && onDelete && <span className="flex gap-3"><TextButton onClick={() => onEdit(r)}>{t("Correct times")}</TextButton><TextButton danger onClick={() => onDelete(r)}>{t("Delete")}</TextButton></span>}
        </li>
      ))}
    </ul>
  );
}

export function AttendancePage({ me }: { me: Me }) {
  const isManager = MANAGERS.includes(me.user.role);
  const [view, setView] = useState<"team" | "mine">(isManager ? "team" : "mine");
  return (
    <>
      <PageHeader title={t("Attendance")} subtitle={t("Clock in with the button at the top of the page when you are at a location")} action={isManager && <Segmented label={t("Show")} options={[["team", t("Team")], ["mine", t("Mine")]]} value={view} onChange={setView} />} />
      {view === "team" ? <TeamAttendance me={me} /> : <OwnAttendance me={me} />}
    </>
  );
}

function useClockRefresh(reload: () => void) {
  useEffect(() => {
    window.addEventListener(CLOCK_EVENT, reload);
    return () => window.removeEventListener(CLOCK_EVENT, reload);
  }, [reload]);
}

function OwnAttendance({ me }: { me: Me }) {
  const { data, error, reload } = useApi<{ recent: Entry[] }>("/my/attendance");
  useClockRefresh(reload);
  return <Card title={t("Your latest days")}>{!data ? <Loading error={error} /> : <Entries rows={data.recent} timezone={me.user.timezone} />}</Card>;
}

const time = (value: string, timeZone: string) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });

function TeamAttendance({ me }: { me: Me }) {
  const { timezone } = me.user;
  const [month, setMonth] = useState(today(timezone).slice(0, 7));
  const { data, error, reload } = useApi<Month>(`/attendance?month=${month}`);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  useClockRefresh(reload);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-3">
      <Card title={t("Hours this month")} action={<Input aria-label={t("Month")} type="month" required value={month} max={today(timezone).slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="mt-0! w-auto!" />}>
        {!data ? <Loading error={error} /> : !data.totals.length ? <Empty>{t("No attendance in this month.")}</Empty> : (
          <ul className="divide-y divide-line">{data.totals.map((row) => <li key={row.person} className="flex justify-between gap-3 py-2.5 text-sm"><span className="min-w-0 truncate font-semibold">{row.person}</span><span className="shrink-0 tabular-nums text-muted">{t(row.days === 1 ? "{n} day" : "{n} days", { n: row.days })}, <b className="text-ink">{duration(row.minutes)}</b></span></li>)}</ul>
        )}
      </Card>
      <Card title={t("Records")} className="lg:col-span-2">{!data ? <Loading error={error} /> : <Entries named rows={data.records} timezone={timezone} onEdit={setEditing} onDelete={setDeleting} />}</Card>
      {editing && (
        <Modal title={`${editing.person}, ${day(editing.day)}`} onClose={() => setEditing(null)}>
          <Form done={t("Times corrected")} submitLabel={t("Save times")} footer={<Button onClick={() => setEditing(null)}>{t("Cancel")}</Button>} onSubmit={async (v) => { await api("PUT", `/attendance/${editing.id}`, v); setEditing(null); reload(); }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("Clock in")}><Input name="clockIn" type="time" required defaultValue={time(editing.clockInAt, timezone)} /></Field>
              <Field label={t("Clock out")} hint={t("Earlier than the clock-in means after midnight.")}><Input name="clockOut" type="time" defaultValue={editing.clockOutAt ? time(editing.clockOutAt, timezone) : ""} /></Field>
            </div>
            <p className="text-sm text-muted">{t("The record is marked as corrected, and the change goes into the activity log.")}</p>
          </Form>
        </Modal>
      )}
      {deleting && <ConfirmModal title={t("Delete record")} confirmLabel={t("Delete record")} onClose={() => setDeleting(null)} message={t("Delete the record of {person} on {day}?", { person: deleting.person, day: day(deleting.day) })} onConfirm={async () => { await api("DELETE", `/attendance/${deleting.id}`); setDeleting(null); reload(); }} />}
    </div>
  );
}
