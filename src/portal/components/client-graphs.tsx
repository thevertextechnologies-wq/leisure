/** The graphs above the clients' list and on one client's page. Everything is counted from the live records. */
import { CalendarDays, CalendarX, Clock, Dumbbell, HeartPulse, IdCard, Scale, TrendingUp, Users, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { daysBetween } from "../../../shared/dates";
import { locale, t } from "../i18n";
import type { ClientDetail, ClientRow, Me } from "../types";
import { ClientDays, ClientMonths } from "./client-months";
import { asParts, chartColors, Columns, Donut, Hint, PieTile, stateColors, TrendLine } from "./charts";
import { Card, cn, day, minor, planLabel, today, type Tone, usePhone } from "./ui";

export const monthLabel = (month: string, year?: "numeric") => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(locale, { month: "short", year, timeZone: "UTC" });
/** Six months such as "2026-12", from `first` months away from this one. */
function sixMonths(now: string, first: number) {
  const [year, month] = now.split("-").map(Number);
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(year, month - 1 + first + i, 1)).toISOString().slice(0, 7));
}
const perMonth = (months: string[], values: (month: string) => number[]) => months.map((m) => ({ label: monthLabel(m), title: monthLabel(m, "numeric"), values: values(m) }));

export const membershipParts = (n: { running: number; expiring: number; expired: number; upcoming: number; none: number }) => [
  { label: t("Running"), value: n.running - n.expiring, color: stateColors.good }, { label: t("Ending soon"), value: n.expiring, color: stateColors.soon },
  { label: t("Expired"), value: n.expired, color: stateColors.bad }, { label: t("Upcoming"), value: n.upcoming, color: stateColors.info }, { label: t("No membership"), value: n.none, color: stateColors.none },
];

type GraphProps = { title: string; hint: string; icon: ReactNode; tone: Tone; wide?: boolean; full?: boolean; quarter?: boolean; /** On a phone and a tablet over the whole width. */ lead?: boolean; children: ReactNode };
/** One graph. On a phone the circles become small tiles, two in a row. */
function Graph({ title, hint, icon, tone, wide, full, quarter, lead, children }: GraphProps) {
  const phone = usePhone();
  if (phone && !wide && !full && !lead) return <PieTile title={title} icon={icon} tone={tone}>{children}</PieTile>;
  // The four circles share their rows, so those next to each other stand at the same height.
  const size = full ? "col-span-2 lg:col-span-12" : wide ? "col-span-2 lg:col-span-6" : quarter ? "row-span-3 grid grid-rows-subgrid gap-y-0 lg:col-span-6 xl:col-span-3" : cn("lg:col-span-4", lead && "max-lg:col-span-2");
  return <Card title={title} icon={icon} tone={tone} className={size}><Hint>{hint}</Hint>{children}</Card>;
}

export function ClientsGraphs({ me, clients }: { me: Me; clients: ClientRow[] }) {
  const now = today(me.user.timezone);
  const active = clients.filter((c) => c.status === "ACTIVE");
  const count = (test: (c: ClientRow) => boolean) => active.filter(test).length;
  const state = (value: ClientRow["membership"]["state"]) => count((c) => c.membership.state === value);
  const running = active.filter((c) => c.membership.state === "ACTIVE" || c.membership.state === "EXPIRING");
  const plans = new Map<string, number>();
  for (const { membership } of running) plans.set(membership.planName ?? "", (plans.get(membership.planName ?? "") ?? 0) + 1);
  const owing = count((c) => c.balance > 0);
  const joined = clients.filter((c) => c.joinedOn <= now);
  const latest = sixMonths(now, -5).slice(1).reverse().map((m, i) => ({ label: monthLabel(m, "numeric"), value: joined.filter((c) => c.joinedOn.startsWith(m)).length, color: chartColors[i] }));
  const earlier = joined.length - latest.reduce((sum, m) => sum + m.value, 0);
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-12">
      <Graph quarter title={t("Memberships")} hint={t("Who can train now, and who must renew.")} icon={<HeartPulse size={16} />} tone="green"><Donut parts={membershipParts({ running: running.length, expiring: state("EXPIRING"), expired: state("EXPIRED"), upcoming: state("UPCOMING"), none: state("NONE") })} total={t("Active clients")} empty={t("Add your first client to get started.")} /></Graph>
      <Graph quarter title={t("Running memberships by plan")} hint={t("Which plan your clients choose.")} icon={<Users size={16} />} tone="gold"><Donut parts={asParts([...plans].map(([name, value]) => ({ label: planLabel(name), value })).sort((a, b) => b.value - a.value))} total={t("Running memberships")} empty={t("No running memberships.")} /></Graph>
      {me.user.modules.includes("payments")
        ? <Graph quarter title={t("Clients with money to pay")} hint={t("Who has paid everything, and who has not.")} icon={<Wallet size={16} />} tone="red"><Donut parts={[{ label: t("Nothing to pay"), value: active.length - owing, color: stateColors.good }, { label: t("Money to pay"), value: owing, color: stateColors.bad }]} total={t("Active clients")} empty={t("Add your first client to get started.")} /></Graph>
        : <Graph quarter title={t("New and renewed")} hint={t("First membership, or came back for more.")} icon={<TrendingUp size={16} />} tone="blue"><Donut parts={[{ label: t("New clients"), value: count((c) => c.kind === "NEW"), color: chartColors[0] }, { label: t("Renewed"), value: count((c) => c.kind === "RENEWAL"), color: chartColors[1] }]} total={t("Clients")} empty={t("No running memberships.")} /></Graph>}
      <Graph quarter title={t("Clients by month")} hint={t("In which month your clients joined.")} icon={<CalendarDays size={16} />} tone="blue"><Donut parts={[...latest, ...(earlier ? [{ label: t("Earlier"), value: earlier, color: stateColors.none }] : [])]} total={t("All clients")} empty={t("Add your first client to get started.")} /></Graph>
      <ClientDays clients={clients} now={now} currency={me.user.modules.includes("payments") ? me.user.currency : null} />
      <ClientMonths clients={clients} now={now} />
      <Graph full title={t("Memberships ending per month")} hint={t("How many must renew in each month.")} icon={<CalendarX size={16} />} tone="red"><Columns label={t("Memberships ending per month")} series={[{ name: t("Memberships"), color: stateColors.soon }]} rows={perMonth(sixMonths(now, 0), (m) => [count((c) => !!c.membership.endDate?.startsWith(m) && c.membership.endDate >= now)])} /></Graph>
    </div>
  );
}

export function ClientGraphs({ me, client }: { me: Me; client: ClientDetail }) {
  const { timezone, currency, modules } = me.user;
  const now = today(timezone);
  const cash = (n: number) => minor(n, currency);
  const period = client.subscriptions.find((p) => p.state === "ACTIVE") ?? [...client.subscriptions].reverse().find((p) => p.state === "UPCOMING") ?? client.subscriptions[0];
  const past = sixMonths(now, -5);
  // Both ends count: a plan from the 1st to the 30th has 30 days. Today is a used day.
  const days = period ? Math.max(0, daysBetween(period.startDate, period.endDate) + 1) : 0;
  const left = period ? Math.min(days, Math.max(0, daysBetween(now, period.endDate))) : 0;
  const sessions = (status: ClientDetail["training"][number]["status"]) => client.training.filter((s) => s.status === status).length;
  const weights = client.training.filter((s) => s.weightKg !== null).reverse();
  const { visits } = client;
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-12">
      <Graph lead={modules.includes("payments") === modules.includes("training")} title={t("Days of the plan")} hint={t("How much of the plan is left.")} icon={<IdCard size={16} />} tone="red">
        <Donut parts={[{ label: t("Days left"), value: left, color: stateColors.good }, { label: t("Days used"), value: days - left, color: stateColors.none }]} total={period ? planLabel(period.planName) : t("Days")} empty={t("No membership yet.")} />
        {period && <p className="mt-3 text-center text-xs text-muted">{t("{from} to {until}", { from: day(period.startDate), until: day(period.endDate) })}</p>}
      </Graph>
      {modules.includes("payments") && <Graph title={t("Money for this plan")} hint={t("What was paid, and what is still open.")} icon={<Wallet size={16} />} tone="green"><Donut parts={[{ label: t("Paid"), value: period?.paid ?? 0, color: stateColors.good }, { label: t("Left to pay"), value: period?.due ?? 0, color: stateColors.bad }]} total={t("Price")} format={cash} empty={t("Nothing to pay.")} /></Graph>}
      {modules.includes("training") && <Graph title={t("Training sessions")} hint={t("Personal training done, planned and missed.")} icon={<Dumbbell size={16} />} tone="gold"><Donut parts={[{ label: t("Done"), value: sessions("DONE"), color: stateColors.good }, { label: t("Planned"), value: sessions("PLANNED"), color: stateColors.info }, { label: t("Missed"), value: sessions("MISSED"), color: stateColors.bad }]} total={t("Sessions")} empty={t("No sessions yet.")} /></Graph>}
      {visits && <Graph wide title={t("Visits per month")} hint={t("How often this client came.")} icon={<Clock size={16} />} tone="blue"><Columns label={t("Visits per month")} series={[{ name: t("Visits"), color: chartColors[0] }]} rows={perMonth(past, (m) => [visits.months[m] ?? 0])} /></Graph>}
      {modules.includes("payments") && <Graph wide title={t("Paid per month")} hint={t("Money received from this client.")} icon={<Wallet size={16} />} tone="green"><Columns label={t("Paid per month")} series={[{ name: t("Paid"), color: chartColors[3] }]} format={(n) => `${currency} ${n.toLocaleString("en-US")}`} rows={perMonth(past, (m) => [client.payments.filter((p) => !p.voided && p.paidOn.startsWith(m)).reduce((sum, p) => sum + p.amount, 0) / 100])} /></Graph>}
      {weights.length > 0 && <Card title={t("Weight")} icon={<Scale size={16} />} tone="gold" className="col-span-2 lg:col-span-12"><Hint>{t("From the training sessions, oldest first.")}</Hint><TrendLine label={t("Weight")} format={(n) => `${n} kg`} points={weights.map((s) => ({ title: day(s.day), value: s.weightKg! }))} /></Card>}
    </div>
  );
}
