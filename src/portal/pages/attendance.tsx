import { useEffect, useState } from "react";
import { ClipboardList, Clock, ScanLine, Users } from "lucide-react";
import { DESK, MANAGERS, type Role } from "../../../shared/config";
import { api, useApi, usePolling } from "../api";
import { t } from "../i18n";
import { CLOCK_EVENT } from "../components/Shell";
import { MonthInput } from "../components/calendar";
import { Avatar, Badge, Button, Card, clock, cn, ConfirmModal, day, duration, Empty, Field, Form, Input, Loading, Modal, PageHeader, Segmented, TextButton, today } from "../components/ui";
import { roleName } from "../business";
import { RoleBadge } from "./staff";
import type { Me } from "../types";

type Entry = { id: string; person: string; role?: Role | null; day: string; clockInAt: string; clockOutAt: string | null; inLocation: string | null; outLocation: string | null; outOutside: boolean; missedClockOut: boolean; minutes: number | null; late: number; corrected: boolean };
type Month = { month: string; records: Entry[]; totals: { person: string; role: Role | null; days: number; minutes: number; late: number }[] };

function Entries({ rows, timezone, named, onEdit, onDelete }: { rows: Entry[]; timezone: string; named?: boolean; onEdit?: (e: Entry) => void; onDelete?: (e: Entry) => void }) {
  if (!rows.length) return <Empty>{t("No attendance yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <span className="min-w-0 grow basis-2/5 sm:basis-56">
            <span className="flex flex-wrap items-center gap-2 font-semibold">{named ? r.person : day(r.day)}{named && r.role && <RoleBadge role={r.role} />}{r.late > 0 && <Badge tone="gold">{t("{duration} late", { duration: duration(r.late) })}</Badge>}{r.corrected && <Badge tone="blue">{t("Corrected")}</Badge>}{r.outOutside && <Badge tone="gold">{t("Clocked out elsewhere")}</Badge>}{r.missedClockOut && <Badge tone="red">{t("No clock-out")}</Badge>}</span>
            <span className="block text-muted">{[named && day(r.day), r.inLocation].filter(Boolean).join(", ")}</span>
          </span>
          <span className="flex items-center gap-4 max-sm:flex-col-reverse max-sm:items-end max-sm:gap-0 max-sm:self-start">
            <span className="tabular-nums max-sm:text-muted">{t("{from} to {until}", { from: clock(r.clockInAt, timezone), until: r.clockOutAt ? clock(r.clockOutAt, timezone) : r.missedClockOut ? "–" : t("now") })}</span>
            <span className="text-end font-semibold tabular-nums sm:w-24">{r.minutes === null ? "" : duration(r.minutes)}</span>
          </span>
          {onEdit && onDelete && <span className="flex gap-3 max-sm:w-full max-sm:gap-6"><TextButton onClick={() => onEdit(r)}>{t("Correct times")}</TextButton><TextButton danger onClick={() => onDelete(r)}>{t("Delete")}</TextButton></span>}
        </li>
      ))}
    </ul>
  );
}

type View = "team" | "clients" | "mine";

export function AttendancePage({ me }: { me: Me }) {
  const isManager = MANAGERS.includes(me.user.role);
  const [view, setView] = useState<View>(isManager ? "team" : "mine");
  const views: [View, string][] = [
    ...(isManager ? [["team", t("Team")] as [View, string]] : []),
    ...(DESK.includes(me.user.role) && me.user.modules.includes("checkins") ? [["clients", t("Clients")] as [View, string]] : []),
    ["mine", t("Mine")],
  ];
  return (
    <>
      <PageHeader title={t("Attendance")} subtitle={t("Clock in with the button at the top of the page when you are at a location")} action={views.length > 1 && <Segmented label={t("Show")} options={views} value={view} onChange={setView} />} />
      {view === "team" ? <TeamAttendance me={me} /> : view === "clients" ? <ClientAttendance me={me} /> : <OwnAttendance me={me} />}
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
  return <Card title={t("Your latest days")} icon={<Clock size={16} />} tone="dark">{!data ? <Loading error={error} /> : <Entries rows={data.recent} timezone={me.user.timezone} />}</Card>;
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
    <div className="grid gap-5 lg:grid-cols-5">
      <Card title={t("Hours this month")} icon={<Clock size={16} />} tone="gold" action={<MonthInput aria-label={t("Month")} value={month} max={today(timezone).slice(0, 7)} onChange={setMonth} className="w-44" />} className="lg:col-span-2">
        {!data ? <Loading error={error} /> : !data.totals.length ? <Empty>{t("No attendance in this month.")}</Empty> : (
          <ul className="divide-y divide-line">{data.totals.map((row) => <li key={row.person} className="flex justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><span className="block truncate font-semibold">{row.person}</span><span className="block text-xs text-muted">{[row.role && roleName(row.role), row.late > 0 && t("Late: {n}x", { n: row.late })].filter(Boolean).join(", ")}</span></span><span className="shrink-0 tabular-nums text-muted">{t(row.days === 1 ? "{n} day" : "{n} days", { n: row.days })}, <b className="text-ink">{duration(row.minutes)}</b></span></li>)}</ul>
        )}
      </Card>
      <Card title={t("Records")} icon={<ClipboardList size={16} />} tone="dark" className="lg:col-span-3">{!data ? <Loading error={error} /> : <Entries named rows={data.records} timezone={timezone} onEdit={setEditing} onDelete={setDeleting} />}</Card>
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
      {deleting && <ConfirmModal title={t("Delete record")} done={t("Record deleted")} confirmLabel={t("Delete record")} onClose={() => setDeleting(null)} message={t("Delete the record of {person} on {day}?", { person: deleting.person, day: day(deleting.day) })} onConfirm={async () => { await api("DELETE", `/attendance/${deleting.id}`); setDeleting(null); reload(); }} />}
    </div>
  );
}

type VisitMonth = {
  clients: { id: string; name: string; photoUrl: string | null; visits: number; last: string | null }[];
  visits: { id: string; at: string; day: string; name: string; photoUrl: string | null; location: string | null }[];
};

/** Clients' check-ins of one month. Choosing a client shows only their visits. */
function ClientAttendance({ me }: { me: Me }) {
  const { timezone } = me.user;
  const [month, setMonth] = useState(today(timezone).slice(0, 7));
  const [client, setClient] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, reload } = useApi<VisitMonth>(`/checkins/month?month=${month}${client ? `&client=${client}` : ""}`);
  usePolling(reload, 60);
  const people = useKept(data?.clients);
  const chosen = people?.find((c) => c.id === client);
  const total = chosen ? chosen.visits : people?.reduce((sum, c) => sum + c.visits, 0) ?? 0;
  const count = (n: number) => n === 1 ? t("1 visit") : t("{n} visits", { n });
  const q = search.trim().toLowerCase();
  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card title={t("Visits this month")} icon={<Users size={16} />} tone="gold" action={<MonthInput aria-label={t("Month")} value={month} max={today(timezone).slice(0, 7)} onChange={setMonth} className="w-44" />} className="lg:col-span-2">
        {!people ? <Loading error={error} /> : !people.length ? <Empty>{t("No clients yet.")}</Empty> : (
          <>
            <Input aria-label={t("Find a client")} type="search" placeholder={t("Find a client")} value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0! mb-2" />
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {people.filter((c) => c.name.toLowerCase().includes(q)).map((c) => (
                <li key={c.id}>
                  <button type="button" aria-pressed={c.id === client} onClick={() => setClient(c.id === client ? "" : c.id)} className={cn("flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-start text-sm transition hover:bg-gold-soft", c.id === client && "bg-gold-soft")}>
                    <Avatar name={c.name} url={c.photoUrl} size="size-8" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                    <span className={cn("shrink-0 tabular-nums", c.visits ? "font-semibold" : "text-muted")}>{count(c.visits)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <Card title={chosen ? chosen.name : t("All clients")} icon={<ScanLine size={16} />} tone="dark" className="lg:col-span-3" action={chosen && <TextButton onClick={() => setClient("")}>{t("Show all")}</TextButton>}>
        {!data ? <Loading error={error} /> : !data.visits.length ? <Empty>{t("No visits in this month.")}</Empty> : (
          <>
            <ul className="max-h-[35rem] divide-y divide-line overflow-y-auto">
              {data.visits.map((v) => (
                <li key={v.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Avatar name={v.name} url={v.photoUrl} size="size-8" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{v.name}</span><span className="block truncate text-muted">{[day(v.day), v.location].filter(Boolean).join(", ")}</span></span>
                  <span className="tabular-nums">{clock(v.at, timezone)}</span>
                </li>
              ))}
            </ul>
            {total > data.visits.length && <p className="mt-3 text-sm text-muted">{t("The latest {n} visits are shown. Choose a client to see theirs.", { n: data.visits.length })}</p>}
          </>
        )}
      </Card>
    </div>
  );
}

/** Keeps the last value on screen while the next one loads. */
function useKept<T>(value: T | undefined) {
  const [kept, setKept] = useState(value);
  useEffect(() => { if (value) setKept(value); }, [value]);
  return value ?? kept;
}
