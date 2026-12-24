/** The Command Centre. Each role only receives the parts it may see; the rest is null. */
import { COACHES, DESK, MANAGERS, MONEY, REPORTS } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { openSince } from "./attendance.js";
import { myCards } from "./boards.js";
import { unreadMessages } from "./chat.js";
import { listClasses } from "./classes.js";
import { getClientStats } from "./clients.js";
import { addDays, dayIn, toDate, todayIn, zonedTime } from "./dates.js";
import { listPayments } from "./payments.js";
import { listTraining } from "./training.js";

type Alert = { level: "high" | "medium" | "info"; title: string; detail: string; href: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Visits: seven days, today's places and the latest arrivals. */
async function getVisits(session: Session, today: string) {
  const { timezone, companyId } = session;
  const from = addDays(today, -6);
  const rows = await db.checkIn.findMany({
    where: { companyId, checkedInAt: { gte: zonedTime(from, "00:00", timezone) } },
    select: { checkedInAt: true, client: { select: { name: true } }, location: { select: { name: true } } },
    orderBy: { checkedInAt: "desc" },
  });
  const byDay = new Map<string, number>();
  const byPlace = new Map<string, number>();
  for (const row of rows) {
    const day = dayIn(row.checkedInAt, timezone);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    const place = row.location?.name ?? "No location";
    byPlace.set(place, (byPlace.get(place) ?? 0) + 1);
  }
  return {
    today: byDay.get(today) ?? 0,
    trend: Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => ({ day, count: byDay.get(day) ?? 0 })),
    places: [...byPlace].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    arrivals: rows.filter((r) => dayIn(r.checkedInAt, timezone) === today).slice(0, 8).map((r) => ({ at: r.checkedInAt, person: r.client.name, place: r.location?.name ?? null })),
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

export async function getDashboard(session: Session) {
  const { companyId, modules, role } = session;
  const today = todayIn(session.timezone);
  const isDesk = DESK.includes(role);
  const isManager = MANAGERS.includes(role);
  const when = <T>(condition: boolean, load: () => Promise<T>) => (condition ? load() : Promise.resolve(null));

  const week = when(COACHES.includes(role) && modules.includes("training"), () => listTraining(session, today));
  const [clients, visits, income, owing, classes, training, cards, waiting, urgent, documents, onDuty, unread] = await Promise.all([
    when(isDesk, () => getClientStats(session)),
    when(isDesk && modules.includes("checkins"), () => getVisits(session, today)),
    when(REPORTS.includes(role) && modules.includes("payments"), () => getIncome(session, today)),
    when(MONEY.includes(role) && modules.includes("payments"), async () => (await listPayments(session)).owing),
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
  ]);

  const plan = await week;
  const now = new Date();
  /** A trainer's own clients, each with the next session. */
  const myClients = plan && role === "TRAINER"
    ? plan.clients.map((c) => ({ id: c.id, name: c.name, photoUrl: c.photoUrl, goal: c.goal, next: plan.sessions.find((s) => s.client.id === c.id && s.status === "PLANNED" && s.startsAt > now)?.startsAt ?? null }))
    : null;
  /** For managers: who looks after whom. */
  const trainers = plan && isManager
    ? plan.trainers.map((trainer) => ({ ...trainer, clients: plan.clients.filter((c) => c.trainerId === trainer.id).map((c) => c.name), sessions: plan.sessions.filter((s) => s.trainer?.id === trainer.id).length }))
    : null;

  const alerts: Alert[] = [];
  const alert = (count: number | null | undefined, level: Alert["level"], title: (n: number) => string, detail: string, href: string) => {
    if (count) alerts.push({ level, title: title(count), detail, href });
  };
  alert(urgent, "high", (n) => plural(n, "urgent ticket"), "Not resolved yet", "/tickets");
  alert(waiting, "high", (n) => `${plural(n, "client")} waiting for a reply`, "Answer their tickets", "/tickets");
  alert(cards?.filter((c) => c.overdue).length, "high", (n) => `${plural(n, "task")} of yours overdue`, "Finish or move the due date", "/boards");
  alert(documents, "high", (n) => `Documents of ${plural(n, "staff member")} expire`, "Within 30 days, or already expired", "/staff");
  alert(owing?.length, "medium", (n) => `${plural(n, "client")} still to pay`, "Open payments to see the amounts", "/payments");
  alert(clients?.counts.expiring, "medium", (n) => `${plural(n, "membership")} ending within 7 days`, "Call them to renew", "/clients");
  alert(unread, "info", (n) => plural(n, "unread message"), "From your team", "/chat");

  return { clients, visits, income, classes, training, cards, onDuty, alerts, myClients, trainers };
}

/** Small numbers next to the menu items. */
export async function getBadges(session: Session) {
  const { companyId, modules, role } = session;
  const [chat, tickets] = await Promise.all([
    modules.includes("chat") ? unreadMessages(session) : 0,
    DESK.includes(role) && modules.includes("tickets") ? db.ticket.count({ where: { companyId, needsReply: true, status: { not: "RESOLVED" } } }) : 0,
  ]);
  return { "/chat": chat, "/tickets": tickets };
}
