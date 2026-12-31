import { type ReactNode, useState } from "react";
import { addDays } from "../../../shared/dates";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, TrendingUp, UserPlus, Wallet } from "lucide-react";
import { locale, t } from "../i18n";
import { Link } from "../router";
import type { ClientRow } from "../types";
import { chartColors, Columns, Hint } from "./charts";
import { Avatar, Badge, Card, cn, day, Empty, minor, planLabel, weekday } from "./ui";

export const named = (month: string, style: "short" | "long", year?: "numeric") => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(locale, { month: style, year, timeZone: "UTC" });
/** The month such as "2026-12" that is `by` months away. */
export const step = (month: string, by: number) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + by, 1)).toISOString().slice(0, 7);

/** All days of a month such as "2026-12". */
export const monthDays = (month: string) => Array.from({ length: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);

export function Pager({ text, before, after, back, next, onBack, onNext }: { text: string; before: string; after: string; back: boolean; next: boolean; onBack: () => void; onNext: () => void }) {
  const button = "grid size-10 shrink-0 place-items-center rounded-full transition hover:bg-gold-soft disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center justify-between gap-1">
      <button type="button" aria-label={before} disabled={!back} onClick={onBack} className={button}><ChevronLeft size={18} className="rtl:-scale-x-100" /></button>
      <b aria-live="polite" className="text-base font-semibold">{text}</b>
      <button type="button" aria-label={after} disabled={!next} onClick={onNext} className={button}><ChevronRight size={18} className="rtl:-scale-x-100" /></button>
    </div>
  );
}

const newClients = (n: number) => (n === 1 ? t("1 new client") : t("{n} new clients", { n }));

function People({ rows, side = (c) => day(c.joinedOn) }: { rows: ClientRow[]; /** What stands at the end of a row. */ side?: (c: ClientRow) => ReactNode }) {
  return (
    <ul className="max-h-64 divide-y divide-line overflow-y-auto">
      {rows.map((c) => (
        <li key={c.id}>
          <Link href={`/clients/${c.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-2.5 text-sm transition hover:bg-gold-soft">
            <Avatar name={c.name} url={c.photoUrl} />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.membership.planName ? planLabel(c.membership.planName) : t("No plan")}</span></span>
            <span className="shrink-0 text-end text-muted">{side(c)}{c.status === "INACTIVE" && <span className="mt-1 block"><Badge tone="grey">{t("Inactive")}</Badge></span>}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const boxes = { green: "bg-emerald-600/[0.07]", red: "bg-red-600/[0.06]", gold: "bg-gold-soft/70" };
/** One of the lists of the chosen day. */
function DayList({ title, hint, icon, tone, rows, empty, side }: { title: string; hint: string; icon: ReactNode; tone: keyof typeof boxes; rows: ClientRow[]; empty: string; side?: (c: ClientRow) => ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-2xl p-3 sm:p-4", boxes[tone])}>
      <h3 className="flex items-center gap-2 px-2 text-base font-semibold">{icon}<span className="min-w-0 flex-1">{title}</span><span className="text-2xl font-bold tabular-nums">{rows.length}</span></h3>
      <p className="mb-2 px-2 text-xs text-ink/75">{hint}</p>
      {!rows.length ? <Empty>{empty}</Empty> : <People rows={rows} side={side} />}
    </section>
  );
}

/**
 * How many clients joined on each day of a month. Under it the chosen day: who joined, who still has to pay and who must renew.
 * Today shows every open payment and the renewals of the next 7 days, any other day only its own.
 */
export function ClientDays({ clients, now, currency }: { clients: ClientRow[]; /** Today. */ now: string; /** Without it the payments are not shown. */ currency: string | null }) {
  const [picked, setPicked] = useState(now);
  const joined = new Map<string, ClientRow[]>();
  for (const c of clients) joined.set(c.joinedOn, [...(joined.get(c.joinedOn) ?? []), c]);
  const known = [...joined.keys(), now].sort();
  const active = clients.filter((c) => c.status === "ACTIVE");
  const isToday = picked === now;
  const owing = active.filter((c) => c.balance > 0 && (isToday || c.owedSince === picked)).sort((a, b) => b.balance - a.balance);
  const ends = (c: ClientRow) => c.membership.endDate ?? "";
  const renewing = active.filter((c) => (isToday ? c.membership.state === "EXPIRING" : ends(c) === picked)).sort((a, b) => ends(a).localeCompare(ends(b)) || a.name.localeCompare(b.name));
  // The pages reach from the first to the last day on which anything happens.
  const all = [...known, ...active.flatMap((c) => [c.membership.endDate, c.balance > 0 ? c.owedSince : null]).filter((d) => !!d) as string[]].sort();
  const [first, last] = [all[0], all[all.length - 1]];
  const count = (d: string) => joined.get(d)?.length ?? 0;
  const month = picked.slice(0, 7);
  const days = monthDays(month);
  const rows = [...(joined.get(picked) ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  /** Another month opens on its latest day with a new client. */
  const openMonth = (to: string) => setPicked(to === now.slice(0, 7) ? now : known.filter((d) => d.startsWith(to)).pop() ?? `${to}-01`);
  const sum = (list: string[]) => list.reduce((n, d) => n + count(d), 0);
  const totals: [string, number][] = [[t("Today"), count(now)], [t("Yesterday"), count(addDays(now, -1))], [t("Last 7 days"), sum(Array.from({ length: 7 }, (_, i) => addDays(now, -i)))], [t("This month"), clients.filter((c) => c.joinedOn.startsWith(now.slice(0, 7))).length]];
  return (
    <Card title={t("Clients day by day")} icon={<CalendarDays size={16} />} tone="gold" className="col-span-2 lg:col-span-12">
      <Hint>{t("Press a day to see its new clients, payments and renewals.")}</Hint>
      <h3 className="mb-2 text-sm font-semibold">{t("New clients")}</h3>
      <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {totals.map(([name, n]) => <div key={name} className="flex flex-col-reverse rounded-2xl bg-gold-soft px-4 py-2.5"><dt className="text-xs text-ink/75">{name}</dt><dd className="text-2xl font-bold tabular-nums">{n}</dd></div>)}
      </dl>
      <Pager text={`${named(month, "long", "numeric")} · ${newClients(sum(days))}`} before={t("Previous month")} after={t("Next month")} back={month > first.slice(0, 7)} next={month < last.slice(0, 7)} onBack={() => openMonth(step(month, -1))} onNext={() => openMonth(step(month, 1))} />
      <Columns label={t("New clients by day")} height={250} series={[{ name: t("New clients"), color: chartColors[0] }]} picked={days.indexOf(picked)} onPick={(i) => setPicked(days[i])}
        rows={days.map((d) => ({ label: String(+d.slice(8)), title: weekday(d), values: [count(d)] }))} />
      <div className="mt-4 border-t border-line pt-3">
        <Pager text={day(picked)} before={t("Previous day")} after={t("Next day")} back={picked > first} next={picked < last} onBack={() => setPicked(addDays(picked, -1))} onNext={() => setPicked(addDays(picked, 1))} />
        {/* The key takes the lists back to their top on another day. */}
        <div key={picked} className={cn("mt-3 grid items-start gap-3 sm:gap-4", currency ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
          <DayList title={t("New clients")} hint={t("Joined on this day.")} icon={<UserPlus size={18} />} tone="green" rows={rows} empty={t("Nobody joined on this day.")} />
          {currency && <DayList title={t("Payment pending")} hint={isToday ? t("Everyone who still has to pay.") : t("Unpaid memberships that started on this day.")} icon={<Wallet size={18} />} tone="red" rows={owing} empty={isToday ? t("Nobody owes money.") : t("No open payment from this day.")}
            side={(c) => <><b className="block font-semibold tabular-nums text-red-800">{minor(c.balance, currency)}</b>{c.owedSince && <span className="text-xs">{t("Since {date}", { date: day(c.owedSince) })}</span>}</>} />}
          <DayList title={t("Renewal due")} hint={isToday ? t("Memberships ending in the next 7 days") : t("Memberships ending on this day.")} icon={<RefreshCw size={18} />} tone="gold" rows={renewing} empty={isToday ? t("No membership ends in the next 7 days.") : t("No membership ends on this day.")} side={(c) => (c.membership.endDate === now ? t("Ends today") : day(c.membership.endDate!))} />
        </div>
      </div>
    </Card>
  );
}

/** A year of new clients, and who joined in the chosen month. Goes back to the month the first client joined. */
export function ClientMonths({ clients, now }: { clients: ClientRow[]; /** Today. */ now: string }) {
  const current = now.slice(0, 7);
  const [month, setMonth] = useState(current);
  const joined = new Map<string, ClientRow[]>();
  for (const c of clients) joined.set(c.joinedOn.slice(0, 7), [...(joined.get(c.joinedOn.slice(0, 7)) ?? []), c]);
  const known = [...joined.keys(), current].sort();
  const [first, last] = [known[0], known[known.length - 1]];
  const count = (m: string) => joined.get(m)?.length ?? 0;
  const year = month.slice(0, 4);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const total = months.reduce((sum, m) => sum + count(m), 0);
  const rows = [...(joined.get(month) ?? [])].sort((a, b) => b.joinedOn.localeCompare(a.joinedOn) || a.name.localeCompare(b.name));
  /** Another year opens on its latest month with a new client. */
  const openYear = (to: number) => setMonth(String(to) === current.slice(0, 4) ? current : known.filter((m) => m.startsWith(`${to}-`)).pop() ?? `${to}-12`);
  const more = rows.length - count(step(month, -1));
  const before = named(step(month, -1), "long");
  return (
    <Card title={t("New clients by month")} icon={<TrendingUp size={16} />} tone="blue" className="col-span-2 lg:col-span-12">
      <Hint>{t("Press a month to see who joined in it.")}</Hint>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0">
          <Pager text={`${year} · ${newClients(total)}`} before={t("Previous year")} after={t("Next year")} back={year > first.slice(0, 4)} next={year < last.slice(0, 4)} onBack={() => openYear(+year - 1)} onNext={() => openYear(+year + 1)} />
          <Columns label={t("New clients by month")} height={290} series={[{ name: t("New clients"), color: chartColors[0] }]} picked={months.indexOf(month)} onPick={(i) => setMonth(months[i])}
            rows={months.map((m) => ({ label: named(m, "short"), title: named(m, "long", "numeric"), values: [count(m)] }))} />
        </div>
        <div className="min-w-0 rounded-2xl bg-navy/[0.03] p-3 sm:p-4">
          <Pager text={named(month, "long", "numeric")} before={t("Previous month")} after={t("Next month")} back={month > first} next={month < last} onBack={() => setMonth(step(month, -1))} onNext={() => setMonth(step(month, 1))} />
          <p className="mb-2 text-center text-sm text-muted">
            <b className="font-semibold text-ink">{newClients(rows.length)}</b>{" · "}
            {more > 0 ? t("{n} more than in {month}", { n: more, month: before }) : more < 0 ? t("{n} fewer than in {month}", { n: -more, month: before }) : t("Same as in {month}", { month: before })}
          </p>
          {!rows.length ? <Empty>{t("Nobody joined in this month.")}</Empty> : (
            <People key={month} rows={rows} />
          )}
        </div>
      </div>
    </Card>
  );
}
