import type { ReactNode } from "react";
import { AlertTriangle, ArrowRight, CalendarDays, Dumbbell, HeartPulse, Info, KanbanSquare, MapPin, ScanLine, TrendingUp, UserPlus, Users, Wallet } from "lucide-react";
import { MANAGERS, type Priority } from "../../../shared/config";
import { useApi, usePolling } from "../api";
import { locale, t, tServer } from "../i18n";
import { BriefCard } from "../components/assistant";
import { DayChart, BarTable } from "../components/charts";
import { Avatar, Button, buttonClass, Card, clock, cn, CountUp, dateTime, day, Empty, IconBox, KindBadge, PageLoading, PriorityBadge, weekday, type Tone } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me, Option } from "../types";

type Entry = { id: string; startsAt: string; day: string };
type Dashboard = {
  myClients: { id: string; name: string; photoUrl: string | null; goal: string | null; next: string | null }[] | null;
  trainers: { id: string; name: string; clients: string[]; sessions: number }[] | null;
  clients: { counts: { clients: number; running: number; expiring: number; expired: number; newThisMonth: number; renewedThisMonth: number }; expiring: ClientRow[]; expired: ClientRow[]; recent: ClientRow[] } | null;
  visits: { today: number; trend: { day: string; count: number }[]; places: { name: string; count: number }[]; arrivals: { at: string; person: string; place: string | null }[] } | null;
  income: { month: number; previous: number } | null;
  classes: (Entry & { name: string; capacity: number; clients: Option[]; trainer: Option | null })[] | null;
  training: (Entry & { title: string; status: string; client: Option; trainer: Option | null })[] | null;
  cards: { id: string; title: string; priority: Priority; dueOn: string | null; overdue: boolean; list: string; board: Option }[] | null;
  onDuty: { id: string; personName: string; clockInAt: string; clockInLocation: { name: string } | null }[] | null;
  alerts: { level: "high" | "medium" | "info"; title: string; detail: string; href: string }[];
};

function Tile({ label, icon, tone, delay, children, note }: { label: string; icon: ReactNode; tone: Tone; delay: number; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="glass animate-reveal rounded-3xl p-4 sm:p-5" style={{ animationDelay: `${Math.min(delay / 3, 150)}ms` }}>
      <div className="flex items-center justify-between gap-2"><span className="text-sm text-muted">{label}</span><IconBox tone={tone}>{icon}</IconBox></div>
      <p className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{children}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

const alertTones = { high: "red", medium: "gold", info: "blue" } as const;

export function DashboardPage({ me, onAddClient }: { me: Me; onAddClient: () => void }) {
  const { data, error, reload } = useApi<Dashboard>("/dashboard");
  usePolling(reload, 60);
  if (!data) return <PageLoading error={error} />;
  const { timezone, currency } = me.user;
  const { clients, visits, income, classes, training, cards, onDuty, alerts, myClients, trainers } = data;
  const isTrainer = me.user.role === "TRAINER";
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: timezone }).format(now));
  const schedule = [
    ...(classes ?? []).map((c) => ({ ...c, title: c.name, detail: [t("{n} of {total} booked", { n: c.clients.length, total: c.capacity }), !isTrainer && c.trainer?.name].filter(Boolean).join(", "), href: "/classes", icon: <CalendarDays size={16} />, tone: "blue" as Tone })),
    ...(training ?? []).map((s) => ({ ...s, detail: !isTrainer && s.trainer ? t("{client}, with {trainer}", { client: s.client.name, trainer: s.trainer.name }) : s.client.name, href: "/training", icon: <Dumbbell size={16} />, tone: "gold" as Tone })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const names = (people: { name: string }[]) => people.slice(0, 5).map((p) => p.name).join(", ");
  const facts = [
    ...alerts.slice(0, 4).map((a) => tServer(a.title)),
    !!clients?.expiring.length && `${t("Ending soon")}: ${names(clients.expiring)}`,
    visits && `${t("Visits today")}: ${visits.today}`,
    income && `${t("Income this month")}: ${currency} ${Math.round(income.month / 100).toLocaleString("en-US")}`,
  ].filter((fact): fact is string => !!fact);
  const change = income?.previous ? Math.round(((income.month - income.previous) / income.previous) * 100) : null;

  return (
    <div className="space-y-5">
      <section className="dark-panel relative animate-reveal overflow-hidden rounded-3xl p-6 sm:p-8">
        <div aria-hidden className="absolute -right-16 -top-24 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.42),transparent_65%)]" />
        <div aria-hidden className="absolute -bottom-32 right-40 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.38),transparent_65%)] [animation-delay:-6s]" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm font-semibold text-gold">{t("{companyName} Command Centre", { companyName: me.user.companyName })}</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{t(hour < 12 ? "Good morning, {name}" : hour < 18 ? "Good afternoon, {name}" : "Good evening, {name}", { name: me.user.name.split(" ")[0] })}</h1>
            <p className="mt-2 text-silk/80">{now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: timezone })}{onDuty && `, ${t("{n} of the team on duty", { n: onDuty.length })}`}</p>
          </div>
          {clients && (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={onAddClient}><UserPlus size={16} /> {t("Add client")}</Button>
              {visits && <Link href="/checkins" className={buttonClass("plain", "text-ink")}><ScanLine size={16} /> {t("Check in")}</Link>}
            </div>
          )}
        </div>
      </section>

      {(clients || income) && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {clients && <><Tile label={t("Active clients")} icon={<Users size={18} />} tone="blue" delay={60} note={t("{n} new, {n2} renewed this month", { n: clients.counts.newThisMonth, n2: clients.counts.renewedThisMonth })}><CountUp value={clients.counts.clients} /></Tile>
          <Tile label={t("Running memberships")} icon={<HeartPulse size={18} />} tone="green" delay={120} note={t("{n} expired", { n: clients.counts.expired })}><CountUp value={clients.counts.running} /></Tile></>}
          {visits && <Tile label={t("Visits today")} icon={<ScanLine size={18} />} tone="gold" delay={180} note={t("{n} in 7 days", { n: visits.trend.reduce((a, d) => a + d.count, 0) })}><CountUp value={visits.today} /></Tile>}
          {income ? <Tile label={t("Income this month")} icon={<Wallet size={18} />} tone="red" delay={240} note={change === null ? t("No income in the same days last month") : t(change >= 0 ? "Up {n}% on the same days last month" : "Down {n}% on the same days last month", { n: Math.abs(change) })}><CountUp value={income.month / 100} format={(n) => `${currency} ${Math.round(n).toLocaleString("en-US")}`} /></Tile>
            : clients && <Tile label={t("Expiring in 7 days")} icon={<TrendingUp size={18} />} tone="red" delay={240}><CountUp value={clients.counts.expiring} /></Tile>}
        </div>
      )}

      {me.assistant && me.user.modules.includes("assistant") && MANAGERS.includes(me.user.role) && <BriefCard me={me} facts={facts} />}

      <div className="grid gap-5 lg:grid-cols-12">
        {visits && <Card title={t("Visits in the last 7 days")} icon={<ScanLine size={16} />} className="lg:col-span-7" delay={280}><DayChart data={visits.trend} /></Card>}
        <Card title={t("Needs attention")} icon={<AlertTriangle size={16} />} tone="red" className={visits ? "lg:col-span-5" : "lg:col-span-6"} delay={320}>
          {!alerts.length ? <Empty>{t("All clear. Nothing needs you right now.")}</Empty> : (
            <ul className="space-y-2">
              {alerts.map((a) => (
                <li key={a.title}>
                  <Link href={a.href} className="glass-inset flex items-center gap-3 rounded-2xl p-3 text-sm transition hover:border-gold hover:bg-gold-soft">
                    <IconBox tone={alertTones[a.level]}>{a.level === "info" ? <Info size={16} /> : <AlertTriangle size={16} />}</IconBox>
                    <span className="min-w-0 flex-1"><span className="block font-semibold">{tServer(a.title)}</span><span className="block text-muted">{tServer(a.detail)}</span></span><ArrowRight size={16} className="shrink-0 text-muted rtl:-scale-x-100" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {(classes || training) && (
          <Card title={isTrainer ? t("Your next 7 days") : t("Today's schedule")} icon={<CalendarDays size={16} />} tone="blue" className="lg:col-span-6" delay={360}>
            {!schedule.length ? <Empty>{isTrainer ? t("Nothing planned for you yet.") : t("No classes or training today.")}</Empty> : (
              <ul className="divide-y divide-line">
                {schedule.map((s) => (
                  <li key={s.id}><Link href={s.href} className="flex items-center gap-3 py-2.5 text-sm hover:text-brand">
                    <IconBox tone={s.tone}>{s.icon}</IconBox>
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{s.title}</span><span className="block truncate text-muted">{s.detail}</span></span>
                    <span className="shrink-0 text-end font-semibold tabular-nums">{clock(s.startsAt, timezone)}{isTrainer && <span className="block text-xs font-normal text-muted">{weekday(s.day)}</span>}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {cards && (
          <Card title={t("Your tasks")} icon={<KanbanSquare size={16} />} tone="green" className="lg:col-span-6" delay={400} action={<Link href="/boards" className="text-sm font-semibold text-brand hover:underline">{t("All boards")}</Link>}>
            {!cards.length ? <Empty>{t("No open tasks for you.")}</Empty> : (
              <ul className="divide-y divide-line">
                {cards.map((c) => (
                  <li key={c.id}><Link href={`/boards/${c.board.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-brand">
                    <span className="min-w-0"><span className="block truncate font-semibold">{c.title}</span><span className={cn("block truncate", c.overdue ? "font-medium text-red-700" : "text-muted")}>{c.board.name}{c.dueOn && `, ${t(c.overdue ? "overdue since {day}" : "due {day}", { day: day(c.dueOn) })}`}</span></span><PriorityBadge value={c.priority} />
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {myClients && (
          <Card title={t("Your clients")} icon={<Users size={16} />} tone="gold" className="lg:col-span-6" delay={380} action={<Link href="/training" className="text-sm font-semibold text-brand hover:underline">{t("Training")}</Link>}>
            {!myClients.length ? <Empty>{t("No clients are assigned to you yet. The front desk does that here.")}</Empty> : (
              <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                {myClients.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <Avatar name={c.name} url={c.photoUrl} size="size-9" />
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="block truncate text-muted">{c.goal ?? t("No goal yet")}</span></span>
                    <span className="shrink-0 text-end text-xs text-muted">{c.next ? dateTime(c.next, timezone) : t("No session planned")}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {trainers && trainers.length > 0 && (
          <Card title={t("Trainers and their clients")} icon={<Dumbbell size={16} />} tone="gold" className="lg:col-span-12" delay={420} action={<Link href="/training" className="text-sm font-semibold text-brand hover:underline">{t("Training")}</Link>}>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {trainers.map((trainer) => (
                <li key={trainer.id} className="glass-inset rounded-2xl p-3 text-sm">
                  <span className="flex items-center justify-between gap-2"><b className="min-w-0 truncate font-semibold">{trainer.name}</b><span className="shrink-0 text-muted">{t("Clients: {n}", { n: trainer.clients.length })}</span></span>
                  <span className="mt-1 line-clamp-2 text-muted">{trainer.clients.join(", ") || t("No clients yet.")}</span>
                  <span className="mt-1 block text-xs text-muted">{t("Sessions in the next 7 days: {n}", { n: trainer.sessions })}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {onDuty && (
          <Card title={t("On duty now")} icon={<MapPin size={16} />} tone="green" className="lg:col-span-4" delay={440} action={<Link href="/attendance" className="text-sm font-semibold text-brand hover:underline">{t("Attendance")}</Link>}>
            {!onDuty.length ? <Empty>{t("Nobody is clocked in.")}</Empty> : (
              <ul className="space-y-3">
                {onDuty.map((p) => <li key={p.id} className="flex items-center gap-3 text-sm"><Avatar name={p.personName} url={null} size="size-9" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.personName}</span><span className="block truncate text-muted">{p.clockInLocation?.name}</span></span><span className="tabular-nums text-muted">{clock(p.clockInAt, timezone)}</span></li>)}
              </ul>
            )}
          </Card>
        )}
        {visits && (
          <Card title={t("Latest arrivals")} icon={<ScanLine size={16} />} className="lg:col-span-4" delay={480}>
            {!visits.arrivals.length ? <Empty>{t("No visits yet today.")}</Empty> : (
              <ul className="space-y-3">{visits.arrivals.map((a, i) => <li key={i} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0"><span className="block truncate font-semibold">{a.person}</span>{a.place && <span className="block truncate text-muted">{a.place}</span>}</span><span className="tabular-nums text-muted">{clock(a.at, timezone)}</span></li>)}</ul>
            )}
          </Card>
        )}
        {visits && visits.places.length > 1 && <Card title={t("Visits by location, 7 days")} icon={<MapPin size={16} />} tone="blue" className="lg:col-span-4" delay={500}><BarTable head={[t("Location"), t("Visits")]} rows={visits.places.map((p) => ({ label: p.name === "No location" ? t("No location") : p.name, value: p.count, text: String(p.count) }))} /></Card>}
        {clients && <ClientList title={t("Ending soon")} rows={clients.expiring} empty={t("Nobody ends in the next 7 days.")} delay={520} />}
        {clients && <ClientList title={t("Recently expired")} rows={clients.expired} empty={t("No expired memberships.")} delay={540} />}
        {clients && <ClientList title={t("Newest clients")} rows={clients.recent} empty={t("Add your first client to get started.")} joined delay={560} />}
      </div>
    </div>
  );
}

function ClientList({ title, rows, empty, joined, delay }: { title: string; rows: ClientRow[]; empty: string; joined?: boolean; delay: number }) {
  return (
    <Card title={title} icon={<Users size={16} />} tone="grey" className="lg:col-span-4" delay={delay}>
      {!rows.length ? <Empty>{empty}</Empty> : (
        <ul className="-mx-2">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/clients/${c.id}`} className="flex min-h-12 items-center gap-3 rounded-2xl px-2 text-sm hover:bg-gold-soft">
                <Avatar name={c.name} url={c.photoUrl} size="size-8" /><span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                <KindBadge kind={joined ? c.kind : null} /><span className="shrink-0 text-muted">{day(joined ? c.joinedOn : c.membership.endDate)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
