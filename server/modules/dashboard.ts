/** The Command Centre. Each role only receives the parts it may see; the rest is null. */
import { unreadWhatsApp } from "./whatsapp.js";
import { COACHES, DESK, MANAGERS, MONEY, REPORTS } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { openSince } from "./attendance.js";
import { myCardCounts, myCards } from "./boards.js";
import { unreadMessages } from "./chat.js";
import { listClasses } from "./classes.js";
import { getClientStats } from "./clients.js";
import { addDays, dayIn, toDate, todayIn, zonedTime } from "./dates.js";
import { getInquiries } from "./inquiries.js";
import { listPayments } from "./payments.js";
import { getStore } from "./products.js";
import { getGrowth } from "./reports.js";
import { listTraining } from "./training.js";

type Alert = { level: "high" | "medium" | "info"; title: string; detail: string; href: string; count: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Visits: seven days, by place, and today by hour. */
async function getVisits(session: Session, today: string) {
  const { timezone, companyId } = session;
  const from = addDays(today, -6);
  const rows = await db.checkIn.findMany({
    where: { companyId, checkedInAt: { gte: zonedTime(from, "00:00", timezone) } },
    select: { checkedInAt: true, location: { select: { name: true } } },
  });
  const byDay = new Map<string, number>();
  const byPlace = new Map<string, number>();
  const hours = Array<number>(24).fill(0);
  const hourOf = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: timezone });
  for (const row of rows) {
    const day = dayIn(row.checkedInAt, timezone);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    if (day === today) hours[Number(hourOf.format(row.checkedInAt))]++;
    const place = row.location?.name ?? "No location";
    byPlace.set(place, (byPlace.get(place) ?? 0) + 1);
  }
  return {
    today: byDay.get(today) ?? 0,
    trend: Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({ day, count: byDay.get(day) ?? 0 })),
    places: [...byPlace].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    /** 24 numbers, from midnight. */
    hours,
  };
}

/** This month so far, against the same days of last month. */
async function getIncome(session: Session, today: string) {
  const month = `${today.slice(0, 7)}-01`;
  const lastMonth = `${addDays(month, -1).slice(0, 7)}-01`;
  const sameDay = [addDays(lastMonth, Number(today.slice(8)) - 1), addDays(month, -1)].sort()[0];
  const sum = async (from: string, to: string) =>
    (await db.payment.aggregate({ where: { companyId: session.companyId, voidedAt: null, paidOn: { gte: toDate(from), lte: toDate(to) } }, _sum: { amount: true } }))._sum.amount ?? 0;
  const [current, previous] = await Promise.all([sum(month, today), sum(lastMonth, sameDay)]);
  return { month: current, previous };
}

const expiringDocuments = (session: Session, today: string) => {
  const soon = { lte: toDate(addDays(today, 30)) };
  return db.staff.count({ where: { companyId: session.companyId, isActive: true, OR: [{ emiratesIdExpiry: soon }, { visaExpiry: soon }, { certificateExpiry: soon }] } });
};

const when = <T>(condition: boolean, load: () => Promise<T>) => (condition ? load() : Promise.resolve(null));

export async function getDashboard(session: Session) {
  const { companyId, modules, role } = session;
  const today = todayIn(session.timezone);
  const isDesk = DESK.includes(role);
  const withClients = modules.includes("clients");
  const isManager = MANAGERS.includes(role);

  const week = when(COACHES.includes(role) && modules.includes("training"), () => listTraining(session, today));
  const [clients, visits, income, money, classes, training, cards, waiting, urgent, documents, onDuty, unread, locations, store, inquiries] = await Promise.all([
    when(isDesk && withClients, () => getClientStats(session)),
    when(isDesk && modules.includes("checkins"), () => getVisits(session, today)),
    when(REPORTS.includes(role) && modules.includes("payments"), () => getIncome(session, today)),
    when(MONEY.includes(role) && modules.includes("payments"), async () => { const { owing, totals } = await listPayments(session); return { owing: owing.length, received: totals.received, due: totals.due }; }),
    when(COACHES.includes(role) && modules.includes("classes"), async () => (await listClasses(session, today)).classes.filter((c) => !c.cancelledAt && (!isDesk || c.day === today)).slice(0, 12)),
    week.then((w) => w && w.sessions.filter((s) => !isDesk || s.day === today).slice(0, 12)),
    when(modules.includes("tasks"), () => myCards(session, 8)),
    when(isDesk && modules.includes("tickets"), () => db.ticket.count({ where: { companyId, needsReply: true, status: { not: "RESOLVED" } } })),
    when(isDesk && modules.includes("tickets"), () => db.ticket.count({ where: { companyId, priority: "URGENT", status: { not: "RESOLVED" } } })),
    when(isManager && modules.includes("staff"), () => expiringDocuments(session, today)),
    when(isManager && modules.includes("attendance"), () =>
      db.attendance.findMany({
        where: { companyId, clockOutAt: null, clockInAt: { gt: openSince() } },
        select: { id: true, personName: true, clockInAt: true, clockInLocation: { select: { name: true } } },
        orderBy: { clockInAt: "asc" },
      }),
    ),
    when(modules.includes("chat"), () => unreadMessages(session)),
    when(role === "OWNER" && (modules.includes("attendance") || modules.includes("checkins")), () => db.location.count({ where: { companyId } })),
    when(modules.includes("products"), () => getStore(session)),
    when(isDesk && withClients, () => getInquiries(session)),
  ]);

  const plan = await week;
  const now = new Date();
  /** A trainer's own clients: how many have a session planned in the next 7 days. */
  const myClients = plan && role === "TRAINER"
    ? { total: plan.clients.length, planned: plan.clients.filter((c) => plan.sessions.some((s) => s.client.id === c.id && s.status === "PLANNED" && s.startsAt > now)).length }
    : null;
  /** Sessions on each of the next 7 days. */
  const sessionDays = plan && Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((day) => ({ day, count: plan.sessions.filter((s) => s.day === day).length }));
  /** For managers: how busy each trainer is. */
  const trainers = plan && isManager
    ? plan.trainers.map((trainer) => ({ ...trainer, clients: plan.clients.filter((c) => c.trainerId === trainer.id).length, sessions: plan.sessions.filter((s) => s.trainer?.id === trainer.id).length }))
    : null;

  const alerts: Alert[] = [];
  const alert = (count: number | null | undefined, level: Alert["level"], title: (n: number) => string, detail: string, href: string) => {
    if (count) alerts.push({ level, title: title(count), detail, href, count });
  };
  if (locations === 0) alert(1, "high", () => "Office location is not set", "Nobody can clock in until you set it", "/settings/location");
  alert(urgent, "high", (n) => plural(n, "urgent ticket"), "Not resolved yet", "/tickets");
  alert(waiting, "high", (n) => `${plural(n, "client")} waiting for a reply`, "Answer their tickets", "/tickets");
  alert(cards?.filter((c) => c.overdue).length, "high", (n) => `${plural(n, "task")} of yours overdue`, "Finish or move the due date", "/boards");
  alert(documents, "high", (n) => `Documents of ${plural(n, "staff member")} expire`, "Within 30 days, or already expired", "/staff");
  alert(money?.owing, "medium", (n) => `${plural(n, "client")} still to pay`, "Open payments to see the amounts", "/payments");
  alert(store?.out, "medium", (n) => `${plural(n, "product")} out of stock`, "Order more, or hide them", "/products");
  alert(store?.low, "medium", (n) => `${plural(n, "product")} running low`, "Only a few pieces left", "/products");
  alert(clients?.counts.expiring, "medium", (n) => `${plural(n, "membership")} ending within 7 days`, "Call them to renew", "/clients");
  alert(unread, "info", (n) => plural(n, "unread message"), "From your team", "/chat");

  return { clients, visits, income, money, classes, training, cards, onDuty, alerts, myClients, sessionDays, trainers, store, inquiries };
}

/** The dashboard with the numbers that only the graphs of the Command Centre need. */
export async function getCommandCentre(session: Session) {
  const { companyId, modules, role } = session;
  const withMoney = modules.includes("payments");
  const [dashboard, growth, tasks, tickets, staff] = await Promise.all([
    getDashboard(session),
    when(REPORTS.includes(role) && modules.includes("clients"), async () => {
      const { months, methods } = await getGrowth(session);
      return { months: months.map(({ month, amount, joined, renewed }) => ({ month, amount: withMoney ? amount : 0, joined, renewed })), methods: withMoney ? methods : null };
    }),
    when(modules.includes("tasks"), () => myCardCounts(session)),
    when(DESK.includes(role) && modules.includes("tickets"), async () => {
      const rows = await db.ticket.groupBy({ by: ["status"], where: { companyId }, _count: true });
      const count = (status: (typeof rows)[number]["status"]) => rows.find((r) => r.status === status)?._count ?? 0;
      return { open: count("OPEN"), inProgress: count("IN_PROGRESS"), resolved: count("RESOLVED") };
    }),
    when(MANAGERS.includes(role) && modules.includes("attendance"), () => db.staff.count({ where: { companyId, isActive: true } })),
  ]);
  return { ...dashboard, growth, tasks, tickets, staff, at: new Date() };
}

/** Small numbers next to the menu items. */
export async function getBadges(session: Session) {
  const { companyId, modules, role } = session;
  const [chat, tickets, whatsapp] = await Promise.all([
    modules.includes("chat") ? unreadMessages(session) : 0,
    DESK.includes(role) && modules.includes("tickets") ? db.ticket.count({ where: { companyId, needsReply: true, status: { not: "RESOLVED" } } }) : 0,
    role === "OWNER" && modules.includes("clients") ? unreadWhatsApp(session) : 0,
  ]);
  return { "/chat": chat, "/tickets": tickets, "/whatsapp": whatsapp };
}
