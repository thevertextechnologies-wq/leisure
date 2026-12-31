import { Fragment, type ReactNode } from "react";
import { AlertTriangle, Boxes, CalendarDays, CalendarX, Clock, CreditCard, Dumbbell, HeartPulse, Info, KanbanSquare, MapPin, MessageCircleQuestion, PackageX, ScanLine, Shirt, ShoppingCart, Ticket, TrendingUp, Trophy, UserPlus, Users, Wallet } from "lucide-react";
import { DESK, MANAGERS, paymentMethods } from "../../../shared/config";
import { useApi } from "../api";
import { typeName } from "../business";
import { locale, t, tServer } from "../i18n";
import { BriefCard } from "../components/assistant";
import { asParts, chartColors, Columns, DayChart, Donut, Hint, PieTile, stateColors, type Part } from "../components/charts";
import { membershipParts, monthLabel } from "../components/client-graphs";
import { Button, buttonClass, Card, clock, cn, CountUp, Empty, IconBox, PageLoading, planLabel, weekday, type Tone, toneClass } from "../components/ui";
import { Link } from "../router";
import type { ClientRow, Me } from "../types";

type PerDay = { day: string; count: number }[];
type Sold = { amount: number; units: number };
type Item = { id: string; name: string; sku: string; size: string | null };
type Store = {
  products: number; units: number; value: number | null; low: number; out: number; running: (Item & { quantity: number })[]; types: { type: string; units: number }[];
  sales: { today: Sold; month: Sold; days: (Sold & { day: string })[]; months: (Sold & { month: string })[]; methods: { method: keyof typeof paymentMethods; amount: number }[]; best: (Item & Sold)[] } | null;
};
type Dashboard = {
  /** Only in a store. */
  store: Store | null;
  at: string;
  clients: { counts: { clients: number; running: number; expiring: number; expired: number; upcoming: number; none: number; newToday: number; newThisMonth: number; renewedThisMonth: number }; expiring: ClientRow[]; plans: { name: string; count: number }[]; ending: PerDay; joined: PerDay } | null;
  inquiries: { today: number; open: number; days: PerDay; latest: { id: string; name: string; phone: string | null; interest: string | null }[] } | null;
  visits: { today: number; trend: PerDay; places: { name: string; count: number }[]; hours: number[] } | null;
  income: { month: number; previous: number } | null;
  /** Everything received so far, and what memberships still owe. */
  money: { received: number; due: number } | null;
  growth: { months: { month: string; amount: number; joined: number; renewed: number }[]; methods: { method: keyof typeof paymentMethods; amount: number }[] | null } | null;
  classes: { id: string; name: string; startsAt: string; day: string; capacity: number; clients: unknown[] }[] | null;
  sessionDays: PerDay | null;
  trainers: { id: string; name: string; clients: number; sessions: number }[] | null;
  myClients: { total: number; planned: number } | null;
  tasks: { done: number; overdue: number; open: number } | null;
  tickets: { open: number; inProgress: number; resolved: number } | null;
  staff: number | null;
  onDuty: unknown[] | null;
  alerts: { level: "high" | "medium" | "info"; title: string; detail: string; href: string; count: number }[];
};

function Tile({ label, icon, tone, delay, children, note }: { label: string; icon: ReactNode; tone: Tone; delay: number; children: ReactNode; note?: ReactNode }) {
  return (
    <div className={cn("animate-reveal rounded-3xl p-4 sm:p-5", tone === "dark" ? "dark-panel border border-navy shadow-[0_20px_44px_-26px_rgb(26_31_41/0.6)]" : `tone-tile ${toneClass[tone]}`)} style={{ animationDelay: `${Math.min(delay / 3, 150)}ms` }}>
      <div className="flex items-center justify-between gap-2"><span className={cn("text-sm", tone === "dark" ? "text-silk/80" : "text-ink/75")}>{label}</span><IconBox filled tone={tone}>{icon}</IconBox></div>
      <p className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{children}</p>
      {note && <p className={cn("mt-1 text-xs", tone === "dark" ? "text-silk/75" : "text-ink/70")}>{note}</p>}
    </div>
  );
}

const inMoneyRound = (currency: string) => (n: number) => `${currency} ${Math.round(n).toLocaleString("en-US")}`;
/** Products side by side: the longer the bar, the more pieces. */
function Bars({ rows, color }: { rows: { id: string; name: string; value: number }[]; color: string }) {
  const most = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.id} className="text-sm">
          <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate" title={r.name}><bdi>{r.name}</bdi></span><b className="shrink-0 tabular-nums">{t(r.value === 1 ? "{n} piece" : "{n} pieces", { n: r.value.toLocaleString("en-US") })}</b></span>
          <span aria-hidden className="mt-1 block h-3 rounded-e bg-ink/5"><span className="block h-full rounded-e transition-all duration-500" style={{ width: `${(r.value / most) * 100}%`, background: color }} /></span>
        </li>
      ))}
    </ul>
  );
}

const alertColors = { high: stateColors.bad, medium: stateColors.soon, info: stateColors.info };
const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" });
const hourName = (hour: number) => new Date(Date.UTC(2000, 0, 1, hour)).toLocaleTimeString(locale, { hour: "numeric", hour12: true, timeZone: "UTC" });
const More = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-sm font-semibold text-brand hover:underline">{children}</Link>;

export function DashboardPage({ me, onAddClient }: { me: Me; onAddClient: () => void }) {
  const { data, error } = useApi<Dashboard>("/dashboard");
  if (!data) return <PageLoading error={error} />;
  const { timezone, currency } = me.user;
  const { clients, visits, income, money, growth, classes, sessionDays, trainers, myClients, tasks, tickets, staff, onDuty, alerts, store, inquiries } = data;
  const sales = store?.sales;
  const isTrainer = me.user.role === "TRAINER";
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: timezone }).format(now));
  const names = (people: { name: string }[]) => people.slice(0, 5).map((p) => p.name).join(", ");
  const facts = [
    ...alerts.slice(0, 4).map((a) => tServer(a.title)),
    !!clients?.expiring.length && `${t("Ending soon")}: ${names(clients.expiring)}`,
    visits && `${t("Visits today")}: ${visits.today}`,
    sales && `${t("Sales this month")}: ${currency} ${Math.round(sales.month.amount / 100).toLocaleString("en-US")}`,
    income && `${t("Income this month")}: ${currency} ${Math.round(income.month / 100).toLocaleString("en-US")}`,
  ].filter((fact): fact is string => !!fact);
  /** Without the currency, which stands in the middle of the circle. */
  const cash = (n: number) => (n / 100).toLocaleString("en-US", n >= 10_000_000 ? { notation: "compact" } : { maximumFractionDigits: 2 });
  const wide = (title: string, hint: string, icon: ReactNode, tone: Tone, children: ReactNode, action?: ReactNode) => (last: boolean) => <Card title={title} icon={icon} tone={tone} action={action} className={last ? "lg:col-span-2" : undefined}><Hint>{hint}</Hint>{children}</Card>;
  const pie = (title: string, icon: ReactNode, tone: Tone, parts: Part[], total: string, empty: string, action?: ReactNode, format?: (n: number) => string) => (
    <PieTile key={title} title={title} icon={icon} tone={tone} className="min-w-40 flex-1 snap-start lg:min-w-0 2xl:p-4">
      <Donut parts={parts} total={total} empty={empty} format={format} />
      {action && <p className="mt-auto pt-2 text-center text-xs">{action}</p>}
    </PieTile>
  );
  const perDay = (rows: PerDay, name: string, color: string) => <Columns numbers label={name} series={[{ name, color }]} rows={rows.map((d) => ({ label: shortDay(d.day), title: weekday(d.day), values: [d.count] }))} />;
  const inMoney = (n: number) => `${currency} ${n.toLocaleString("en-US")}`;
  const itemName = (p: Item) => [p.name, p.size, p.sku].filter(Boolean).join(", ");
  // The hours the gym is usually open, and any other hour somebody came.
  const hours = (visits?.hours ?? []).map((count, h) => ({ label: hourName(h), values: [count], h })).filter(({ h, values }) => values[0] || (h >= 6 && h <= 22));
  const most = Math.max(...alerts.map((a) => a.count), 1);

  const sections: { tour?: string; title: string; graphs: (ReturnType<typeof wide> | false | null | undefined)[] }[] = [
    { tour: "todo", title: t("What to do now"), graphs: [
      wide(t("Needs attention"), t("Do these first. Press one to open it."), <AlertTriangle size={16} />, "red", !alerts.length ? <Empty>{t("All clear. Nothing needs you right now.")}</Empty> : (
        <div className="space-y-1.5">
          {alerts.map((a) => (
            <Link key={a.title} href={a.href} title={tServer(a.detail)} className="block rounded-xl px-2 py-1.5 text-sm transition hover:bg-gold-soft">
              <span className="flex items-center gap-1.5">{a.level === "info" ? <Info size={14} className="text-muted" /> : <AlertTriangle size={14} className="text-muted" />}{tServer(a.title)}</span>
              <span className="mt-1 block h-3.5 rounded-e bg-ink/5"><span className="block h-full rounded-e transition-all duration-500" style={{ width: `${(a.count / most) * 100}%`, background: alertColors[a.level] }} /></span>
            </Link>
          ))}
        </div>
      )),
    ] },
    { title: t("Sales"), graphs: [
      sales && wide(t("Sales in the last 7 days"), t("Money from sales on each day, less refunds."), <ShoppingCart size={16} />, "gold", <Columns label={t("Sales in the last 7 days")} series={[{ name: t("Sales"), color: chartColors[0] }]} format={inMoney} rows={sales.days.map((d) => ({ label: shortDay(d.day), title: weekday(d.day), values: [Math.max(0, d.amount) / 100] }))} />, <More href="/products">{t("Products")}</More>),
      sales && wide(t("Sales per month"), t("Money from sales in each month, less refunds."), <TrendingUp size={16} />, "dark", <Columns label={t("Sales per month")} series={[{ name: t("Sales"), color: chartColors[0] }]} format={inMoney} rows={sales.months.map((m) => ({ label: monthLabel(m.month), title: monthLabel(m.month, "numeric"), values: [Math.max(0, m.amount) / 100] }))} />),
    ] },
    { title: t("Stock"), graphs: [
      sales && wide(t("Best sellers, 30 days"), t("The products that sold the most pieces."), <Trophy size={16} />, "green", !sales.best.length ? <Empty>{t("No sales yet. Press Sell next to a product to record one.")}</Empty> : <Bars rows={sales.best.map((b) => ({ id: b.id, name: itemName(b), value: b.units }))} color={stateColors.good} />),
      store && wide(t("Running out"), t("The products with the fewest pieces left."), <PackageX size={16} />, "red", !store.running.length ? <Empty>{store.products ? t("Every product has enough pieces.") : t("No products yet. Add the first one with its type, SKU and quantity.")}</Empty> : <Bars rows={store.running.map((p) => ({ id: p.id, name: itemName(p), value: p.quantity }))} color={stateColors.soon} />, <More href="/products">{t("Products")}</More>),
    ] },
    { title: t("Clients"), graphs: [
      clients && wide(t("New clients in the last 7 days"), t("How many joined on each day."), <UserPlus size={16} />, "gold", perDay(clients.joined, t("New clients"), chartColors[0]), <More href="/clients">{t("Clients")}</More>),
      inquiries && wide(t("Inquiries in the last 7 days"), t("How many people asked on each day."), <MessageCircleQuestion size={16} />, "blue", <>
        {perDay(inquiries.days, t("Inquiries"), chartColors[1])}
        <p className="mt-3 text-sm font-semibold">{t("Asked today")}: {inquiries.today}</p>
        {inquiries.latest.length > 0 && <ul className="mt-1 divide-y divide-line text-sm">{inquiries.latest.map((i) => <li key={i.id} className="flex flex-wrap justify-between gap-x-4 py-2"><b className="min-w-0 break-words font-medium">{i.name}</b><span className="min-w-0 break-words text-muted">{i.phone ? <span dir="ltr">{i.phone}</span> : i.interest}</span></li>)}</ul>}
      </>, <More href="/inquiries">{t("Inquiries")}</More>),
      growth && wide(t("New clients and renewals"), t("Who joined for the first time, and who came back for more."), <TrendingUp size={16} />, "dark", <Columns label={t("New clients and renewals")} series={[{ name: t("New clients"), color: chartColors[0] }, { name: t("Renewals"), color: chartColors[1] }]} rows={growth.months.map((m) => ({ label: monthLabel(m.month), title: monthLabel(m.month, "numeric"), values: [m.joined, m.renewed] }))} />),
      clients && wide(t("Memberships ending in the next 7 days"), t("How many end on each day. Call them to renew."), <CalendarX size={16} />, "red", perDay(clients.ending, t("Memberships"), stateColors.soon), <More href="/clients">{t("Clients")}</More>),
    ] },
    { title: t("Visits"), graphs: [
      visits && wide(t("Visits in the last 7 days"), t("How many clients came on each day."), <ScanLine size={16} />, "gold", <DayChart data={visits.trend} />, <More href="/checkins">{t("Check-ins")}</More>),
      visits && wide(t("Visits today by hour"), t("When the gym is busy today."), <Clock size={16} />, "dark", <Columns label={t("Visits today by hour")} series={[{ name: t("Visits"), color: chartColors[0] }]} rows={hours} />),
    ] },
    { title: t("Money"), graphs: [
      growth?.methods && wide(t("Income per month"), t("Money received in each month."), <Wallet size={16} />, "dark", <Columns label={t("Income per month")} series={[{ name: t("Income"), color: chartColors[0] }]} format={(n) => `${currency} ${n.toLocaleString("en-US")}`} rows={growth.months.map((m) => ({ label: monthLabel(m.month), title: monthLabel(m.month, "numeric"), values: [m.amount / 100] }))} />, <More href="/payments">{t("Payments")}</More>),
    ] },
    { title: t("Classes and training"), graphs: [
      classes && wide(isTrainer ? t("Your classes, next 7 days") : t("Places in today's classes"), t("How many places are booked, and how many are still free."), <CalendarDays size={16} />, "blue", !classes.length ? <Empty>{t("No classes planned.")}</Empty>
        : <Columns stacked label={t("Classes")} series={[{ name: t("Booked"), color: chartColors[0] }, { name: t("Free"), color: stateColors.none }]} rows={classes.map((c) => ({ label: c.name, title: `${c.name}, ${isTrainer ? `${shortDay(c.day)} ` : ""}${clock(c.startsAt, timezone)}`, values: [c.clients.length, Math.max(0, c.capacity - c.clients.length)] }))} />, <More href="/classes">{t("Classes")}</More>),
      sessionDays && wide(t("Training sessions, next 7 days"), t("Personal training planned for each day."), <Dumbbell size={16} />, "gold", perDay(sessionDays, t("Sessions"), chartColors[2]), <More href="/training">{t("Training")}</More>),
      !!trainers?.length && wide(t("Trainers and their clients"), t("How busy each trainer is."), <Dumbbell size={16} />, "gold", <Columns label={t("Trainers and their clients")} series={[{ name: t("Clients"), color: chartColors[0] }, { name: t("Sessions, next 7 days"), color: chartColors[1] }]} rows={trainers.map((x) => ({ label: x.name.split(" ")[0], title: x.name, values: [x.clients, x.sessions] }))} />, <More href="/training">{t("Training")}</More>),
    ] },
  ];
  const shown = sections.map(({ tour, title, graphs }) => ({ tour, title, graphs: graphs.filter((graph) => !!graph) })).filter((section) => section.graphs.length > 0);
  const pies = [
    store && pie(t("Stock"), <Boxes size={16} />, "green", [{ label: t("Enough"), value: store.products - store.low - store.out, color: stateColors.good }, { label: t("Running low"), value: store.low, color: stateColors.soon }, { label: t("Out of stock"), value: store.out, color: stateColors.bad }], t("Products"), t("No products yet."), <More href="/products">{t("Products")}</More>),
    store && pie(t("Pieces by type"), <Shirt size={16} />, "gold", asParts(store.types.map((x) => ({ label: typeName(x.type), value: x.units }))), t("Pieces"), t("Nothing in stock yet.")),
    sales && pie(t("Sales this month by payment method"), <CreditCard size={16} />, "blue", sales.methods.map((m, i) => ({ label: t(paymentMethods[m.method]), value: Math.max(0, m.amount), color: chartColors[i] })), currency, t("No sales this month."), undefined, cash),
    clients && pie(t("Memberships"), <HeartPulse size={16} />, "green", membershipParts(clients.counts), t("Clients"), t("Add your first client to get started."), <More href="/clients">{t("Clients")}</More>),
    growth?.methods && pie(t("This month by payment method"), <CreditCard size={16} />, "blue", (Object.keys(paymentMethods) as (keyof typeof paymentMethods)[]).map((key, i) => ({ label: t(paymentMethods[key]), value: growth.methods!.find((m) => m.method === key)?.amount ?? 0, color: chartColors[i] })), currency, t("No payments this month."), undefined, cash),
    money && pie(t("Received and still to pay"), <Wallet size={16} />, "red", [{ label: t("Received"), value: money.received, color: stateColors.good }, { label: t("Still to pay"), value: money.due, color: stateColors.bad }], currency, t("No payments yet."), <More href="/payments">{t("Payments")}</More>, cash),
    visits && pie(t("Visits by location, 7 days"), <MapPin size={16} />, "gold", asParts(visits.places.map((p) => ({ label: p.name === "No location" ? t("No location") : p.name, value: p.count }))), t("Visits"), t("No visits recorded yet.")),
    clients && pie(t("Running memberships by plan"), <Users size={16} />, "red", asParts(clients.plans.map((p) => ({ label: planLabel(p.name), value: p.count }))), t("Running"), t("No running memberships.")),
    onDuty && staff !== null && pie(t("On duty now"), <MapPin size={16} />, "green", [{ label: t("On duty"), value: onDuty.length, color: stateColors.good }, { label: t("Off duty"), value: Math.max(0, staff - onDuty.length), color: stateColors.none }], t("Team"), t("Nobody is clocked in."), <More href="/attendance">{t("Attendance")}</More>),
    myClients && pie(t("Your clients"), <Users size={16} />, "gold", [{ label: t("Session planned"), value: myClients.planned, color: stateColors.good }, { label: t("No session planned"), value: myClients.total - myClients.planned, color: stateColors.soon }], t("Clients"), t("No clients are assigned to you yet. The front desk does that here."), <More href="/training">{t("Training")}</More>),
    tickets && pie(t("Tickets"), <Ticket size={16} />, "red", [{ label: t("Open"), value: tickets.open, color: stateColors.bad }, { label: t("In progress"), value: tickets.inProgress, color: stateColors.soon }, { label: t("Resolved"), value: tickets.resolved, color: stateColors.good }], t("Tickets"), t("No tickets yet."), <More href="/tickets">{t("Tickets")}</More>),
    tasks && pie(t("Your tasks"), <KanbanSquare size={16} />, "green", [{ label: t("Done"), value: tasks.done, color: stateColors.good }, { label: t("Overdue"), value: tasks.overdue, color: stateColors.bad }, { label: t("Open"), value: tasks.open, color: stateColors.info }], t("Tasks"), t("No tasks for you yet."), <More href="/boards">{t("All boards")}</More>),
  ].filter((graph) => !!graph);
  /** The most important numbers in plain sentences. */
  const inShort = [
    sales && t("Sold today: {n} pieces for {amount}.", { n: sales.today.units, amount: `${currency} ${cash(sales.today.amount)}` }),
    sales && t("Sold this month: {n} pieces for {amount}.", { n: sales.month.units, amount: `${currency} ${cash(sales.month.amount)}` }),
    store && t("In stock: {n} pieces of {n2} products.", { n: store.units.toLocaleString("en-US"), n2: store.products }),
    clients && t("New clients today: {n}.", { n: clients.counts.newToday }),
    inquiries && t("Inquiries today: {n}.", { n: inquiries.today }),
    clients && t("{n} of {total} clients have a running membership.", { n: clients.counts.running, total: clients.counts.clients }),
    !!clients?.counts.expiring && t("Ending within 7 days: {n}.", { n: clients.counts.expiring }),
    !!clients?.counts.expired && t("Expired: {n}.", { n: clients.counts.expired }),
    visits && t("Visits today: {n}.", { n: visits.today }),
    income && t("Received this month: {amount}.", { amount: `${currency} ${cash(income.month)}` }),
    money && (money.due ? t("Still to pay: {amount}.", { amount: `${currency} ${cash(money.due)}` }) : t("Nobody owes money.")),
  ].filter((sentence): sentence is string => !!sentence);
  const change = income?.previous ? Math.round(((income.month - income.previous) / income.previous) * 100) : null;

  return (
    <div className="space-y-5">
      <section data-tour="live" className="dark-panel relative animate-reveal overflow-hidden rounded-3xl p-6 sm:p-8">
        <div aria-hidden className="absolute -right-16 -top-24 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.42),transparent_65%)]" />
        <div aria-hidden className="absolute -bottom-32 right-40 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.38),transparent_65%)] [animation-delay:-6s]" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm font-semibold text-gold">{t("{companyName} Command Centre", { companyName: me.user.companyName })}</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{t(hour < 12 ? "Good morning, {name}" : hour < 18 ? "Good afternoon, {name}" : "Good evening, {name}", { name: me.user.name.split(" ")[0] })}</h1>
            <p className="mt-2 text-silk/80">{now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: timezone })}{onDuty && `, ${t("{n} of the team on duty", { n: onDuty.length })}`}</p>
            {inShort.length > 0 && <p className="mt-3 max-w-2xl text-base font-medium leading-relaxed">{inShort.join(" ")}</p>}
            <p role="status" className="mt-3 inline-flex items-center gap-2 rounded-full bg-silk/10 px-3 py-1 text-xs text-silk/90">
              <span aria-hidden className={cn("size-2 rounded-full", error ? "bg-gold" : "animate-pulse bg-leaf")} />
              {t(error ? "No connection. Numbers from {time}" : "Live, updated at {time}", { time: new Date(data.at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: timezone }) })}
            </p>
          </div>
          {store && DESK.includes(me.user.role) && <Link href="/products" className={buttonClass("primary")}><ShoppingCart size={16} /> {t("Products and sales")}</Link>}
          {clients && (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={onAddClient}><UserPlus size={16} /> {t("Add client")}</Button>
              {inquiries && <Link href="/inquiries" className={buttonClass("plain", "text-ink")}><MessageCircleQuestion size={16} /> {t("Inquiries")}</Link>}
              {visits && <Link href="/checkins" className={buttonClass("plain", "text-ink")}><ScanLine size={16} /> {t("Check in")}</Link>}
            </div>
          )}
        </div>
      </section>

      {store && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {sales ? <><Tile label={t("Sales today")} icon={<ShoppingCart size={18} />} tone="dark" delay={60} note={t("{n} pieces sold", { n: sales.today.units })}><CountUp value={sales.today.amount / 100} format={inMoneyRound(currency)} /></Tile>
          <Tile label={t("Sales this month")} icon={<Wallet size={18} />} tone="red" delay={120} note={t("{n} pieces sold", { n: sales.month.units })}><CountUp value={sales.month.amount / 100} format={inMoneyRound(currency)} /></Tile></>
            : <><Tile label={t("Products for sale")} icon={<Shirt size={18} />} tone="dark" delay={60}><CountUp value={store.products} /></Tile>
          <Tile label={t("Out of stock")} icon={<PackageX size={18} />} tone="red" delay={120}><CountUp value={store.out} /></Tile></>}
          <Tile label={t("Pieces in stock")} icon={<Boxes size={18} />} tone="green" delay={180} note={store.value === null ? undefined : t("Worth {amount}", { amount: `${currency} ${cash(store.value)}` })}><CountUp value={store.units} /></Tile>
          <Tile label={t("Running low")} icon={<AlertTriangle size={18} />} tone="gold" delay={240} note={sales ? t("{n} out of stock", { n: store.out }) : undefined}><CountUp value={store.low} /></Tile>
        </div>
      )}

      {(clients || income) && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {clients && <><Tile label={t("Active clients")} icon={<Users size={18} />} tone="dark" delay={60} note={t("{n} new, {n2} renewed this month", { n: clients.counts.newThisMonth, n2: clients.counts.renewedThisMonth })}><CountUp value={clients.counts.clients} /></Tile>
          <Tile label={t("Running memberships")} icon={<HeartPulse size={18} />} tone="green" delay={120} note={t("{n} expired", { n: clients.counts.expired })}><CountUp value={clients.counts.running} /></Tile></>}
          {visits && <Tile label={t("Visits today")} icon={<ScanLine size={18} />} tone="gold" delay={180} note={t("{n} in 7 days", { n: visits.trend.reduce((a, d) => a + d.count, 0) })}><CountUp value={visits.today} /></Tile>}
          {income ? <Tile label={t("Income this month")} icon={<Wallet size={18} />} tone="red" delay={240} note={change === null ? t("No income in the same days last month") : t(change >= 0 ? "Up {n}% on the same days last month" : "Down {n}% on the same days last month", { n: Math.abs(change) })}><CountUp value={income.month / 100} format={(n) => `${currency} ${Math.round(n).toLocaleString("en-US")}`} /></Tile>
            : clients && <Tile label={t("Expiring in 7 days")} icon={<TrendingUp size={18} />} tone="red" delay={240}><CountUp value={clients.counts.expiring} /></Tile>}
        </div>
      )}

      {/* All circles in one line; on a phone the line scrolls sideways. */}
      {pies.length > 0 && <div data-tour="circles" className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-3 2xl:gap-4">{pies}</div>}

      {me.assistant && me.user.modules.includes("assistant") && MANAGERS.includes(me.user.role) && <BriefCard me={me} facts={facts} />}

      {shown.map(({ tour, title, graphs }) => (
        <section key={title} data-tour={tour} aria-label={title}>
          <h2 className="mb-3 mt-8 flex items-center gap-2.5 text-xl font-bold tracking-tight"><span aria-hidden className="h-5 w-1.5 rounded-full bg-gradient-to-b from-brand to-gold" />{title}</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            {graphs.map((graph, i) => <Fragment key={i}>{graph(i === graphs.length - 1 && i % 2 === 0)}</Fragment>)}
          </div>
        </section>
      ))}
    </div>
  );
}
