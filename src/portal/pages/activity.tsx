import { useState } from "react";
import { Bot, Building2, CalendarDays, Clock, CreditCard, Dumbbell, History, IdCard, KanbanSquare, LogIn, MapPin, Megaphone, MessageCircle, Package, ScanLine, ShieldAlert, Tag, UserCog, UserRound, Users, Wallet, type LucideIcon } from "lucide-react";
import { api, errorText, LIVE, useApi } from "../api";
import { isStore } from "../business";
import { t, tServer } from "../i18n";
import { Avatar, Button, Card, clock, cn, day, Empty, IconBox, Loading, PageHeader, toast, today, weekday, shiftDay, type Tone } from "../components/ui";
import type { Me } from "../types";

type Entry = { id: string; action: string; detail: string | null; createdAt: string; user: { name: string; photoUrl: string | null } | null };

const names: Record<string, string> = {
  "auth.login": t("Signed in"), "auth.login.failed": t("Failed sign-in"), "auth.twostep.on": t("Turned on two-step sign-in"), "auth.twostep.off": t("Turned off two-step sign-in"), "auth.account": t("Changed their account"), "client.create": t("Added a client"), "client.update": t("Changed a client"), "client.delete": t("Deleted a client"), "client.active": t("Reactivated a client"), "client.inactive": t("Set a client to inactive"),
  "inquiry.create": t("Added an inquiry"), "inquiry.update": t("Changed an inquiry"), "inquiry.delete": t("Deleted an inquiry"),
  "client.login.create": t("Created a client login"), "client.password.reset": t("Set a new client password"), "client.membership.add": t("Added a membership"), "client.membership.change": t("Changed a membership"), "client.membership.delete": t("Removed a membership"),
  "client.file.add": t("Added a file"), "client.file.delete": t("Deleted a file"), "client.photo.remove": t("Removed a client's picture"), "checkin.delete": t("Removed a visit"), "organization.logo.remove": t("Removed the logo"),
  "payment.create": t("Recorded a payment"), "payment.void": t("Cancelled a payment"), "credit.add": t("Changed a client's credit"), "staff.save": t("Saved a staff member"), "staff.delete": t("Deleted a staff member"), "staff.login.create": t("Created a staff login"), "staff.login.update": t("Changed a staff login"),
  "attendance.correct": t("Corrected attendance"), "attendance.delete": t("Deleted attendance"), "organization.modules": t("Changed modules"), "organization.create": t("Added an organization"), "organization.update": t("Changed the organization"), "announcement.save": t("Saved an announcement"), "announcement.delete": t("Deleted an announcement"),
  "class.create": t("Added classes"), "class.cancel": t("Cancelled a class"), "board.delete": t("Deleted a board"), "card.delete": t("Deleted a card"), "location.save": t("Saved a location"), "location.delete": t("Deleted a location"), "plan.create": t("Added a plan"), "plan.update": t("Changed a plan"), "plan.delete": t("Deleted a plan"),
  "product.create": t("Added a product"), "product.update": t("Changed a product"), "product.delete": t("Deleted a product"), "product.photo.set": t("Added a product picture"), "product.photo.remove": t("Removed a product picture"),
  "stock.sold": t("Recorded a sale"), "stock.received": t("Received stock"), "stock.returned": t("Took back a sale"), "stock.damaged": t("Took damaged pieces out"), "stock.counted": t("Corrected the stock"),
  "whatsapp.link": t("Started linking WhatsApp"), "whatsapp.unlink": t("Unlinked WhatsApp"), "whatsapp.settings": t("Changed the payment reminders"),
  "assistant.create_task": t("Approved an AI task"), "assistant.reply_to_ticket": t("Approved an AI ticket reply"), "assistant.post_announcement": t("Approved an AI announcement"), "assistant.schedule_training": t("Approved an AI training session"), "assistant.message_team": t("Approved an AI team message"),
};
/** "class.cancel" → "Class cancel", for actions without a sentence of their own. */
const describe = (action: string) => names[action] ?? action.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());


const icons: [string, LucideIcon][] = [
  ["auth.login.failed", ShieldAlert], ["auth.login", LogIn], ["auth", UserRound], ["client.membership", IdCard], ["client", UserRound], ["inquiry", MessageCircle], ["checkin", ScanLine], ["payment", CreditCard], ["credit", Wallet], ["plan", Tag], ["product", Package], ["stock", Package], ["staff", UserCog], ["attendance", Clock],
  ["class", CalendarDays], ["board", KanbanSquare], ["card", KanbanSquare], ["announcement", Megaphone], ["location", MapPin], ["organization", Building2], ["assistant", Bot], ["training", Dumbbell], ["whatsapp", MessageCircle],
];
const iconOf = (action: string) => icons.find(([start]) => action.startsWith(start))?.[1] ?? History;
/** The colour says what happened: green is new, red is gone or refused, gold is a change, black is a sign-in. */
const toneOf = (action: string): Tone =>
  /failed|delete|void|cancel|remove|unlink|inactive|damaged|\.off$/.test(action) ? "red" : action === "auth.login" ? "grey" : /create|add|active|sold|received|\.on$|^assistant/.test(action) ? "green" : "gold";

const groups: { key: string; label: string; icon: LucideIcon; test: RegExp }[] = [
  { key: "all", label: t("Everything"), icon: History, test: /./ },
  { key: "clients", label: t("Clients"), icon: Users, test: /^(client|checkin)/ },
  { key: "products", label: t("Products"), icon: Package, test: /^product/ },
  { key: "sales", label: t("Sales and stock"), icon: Wallet, test: /^stock/ },
  { key: "money", label: t("Money"), icon: Wallet, test: /^(payment|credit|plan)/ },
  { key: "team", label: t("Team"), icon: UserCog, test: /^(staff|attendance|class|board|card|announcement|assistant)/ },
  { key: "sign", label: t("Sign-ins"), icon: LogIn, test: /^auth/ },
  { key: "settings", label: t("Settings"), icon: Building2, test: /^(organization|location|whatsapp)/ },
];
const groupsHere = () => groups.filter((g) => !(isStore() ? ["clients", "money"] : ["products", "sales"]).includes(g.key));
const detailOf = (a: Entry) => a.detail && (a.action.startsWith("auth.login") ? tServer(a.detail) : a.detail.replace(/\b\d{4}-\d\d-\d\d\b/g, (date) => day(date)));

type Line = Entry & { times: number };
/** The same thing done again right after shows once, with how often: several sign-ins in a row are one line. */
function byDay(rows: Entry[], timezone: string) {
  const days: { day: string; lines: Line[] }[] = [];
  for (const row of rows) {
    const date = new Date(row.createdAt).toLocaleDateString("en-CA", { timeZone: timezone });
    if (days.at(-1)?.day !== date) days.push({ day: date, lines: [] });
    const current = days.at(-1)!;
    const last = current.lines.at(-1);
    if (last && last.action === row.action && last.detail === row.detail && last.user?.name === row.user?.name) last.times++;
    else current.lines.push({ ...row, times: 1 });
  }
  return days;
}

export function ActivityPage({ me }: { me: Me }) {
  const { timezone } = me.user;
  const [older, setOlder] = useState<Entry[]>([]);
  // With older pages below, new lines at the top would leave a gap in between.
  const { data, error } = useApi<Entry[]>("/activity", { every: older.length ? 0 : LIVE });
  const [ended, setEnded] = useState(false);
  const [group, setGroup] = useState("all");
  const rows = [...(data ?? []), ...older];
  const chosen = groups.find((g) => g.key === group)!;
  const now = today(timezone);
  const heading = (date: string) => (date === now ? t("Today") : date === shiftDay(now, -1) ? t("Yesterday") : weekday(date));
  const more = () =>
    api<Entry[]>("GET", `/activity?before=${encodeURIComponent(rows[rows.length - 1].createdAt)}`).then((next) => { setOlder([...older, ...next]); setEnded(next.length < 100); }, (e) => toast(errorText(e), true));
  const days = byDay(rows.filter((a) => chosen.test.test(a.action)), timezone);
  return (
    <>
      <PageHeader title={t("Activity log")} subtitle={t("Who did what in {companyName}", { companyName: me.user.companyName })} />
      {!data ? <Loading error={error} /> : !rows.length ? <Card><Empty>{t("Nothing recorded yet.")}</Empty></Card> : (
        <>
          <div role="group" aria-label={t("Activity log")} className="glass mb-5 grid grid-cols-2 gap-1.5 rounded-3xl p-2 sm:grid-cols-3 lg:grid-cols-6">
            {groupsHere().map(({ key, label, icon: Icon, test }) => (
              <button key={key} type="button" aria-pressed={key === group} onClick={() => setGroup(key)} className={cn("flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl p-2 text-start text-sm transition", key === group ? "bg-navy text-silk shadow-md" : "hover:bg-gold-soft")}>
                <IconBox filled={key === group} tone={key === group ? "gold" : "grey"} className="size-8"><Icon size={16} /></IconBox>
                <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
                <span className={cn("pe-1 text-xs tabular-nums", key === group ? "text-gold" : "text-muted")}>{rows.filter((a) => test.test(a.action)).length}</span>
              </button>
            ))}
          </div>
          {!days.length && <Card><Empty>{t("Nothing recorded yet.")}</Empty></Card>}
          <div className="space-y-5">
            {days.map(({ day: date, lines }) => (
              <Card key={date} title={heading(date)} icon={<CalendarDays size={16} />} tone={date === now ? "dark" : "gold"} action={<span className={cn("rounded-full px-3 py-1 text-xs font-semibold tabular-nums", date === now ? "bg-silk/15 text-silk" : "bg-silk text-ink/80")}>{day(date)}</span>}>
                <ol>
                  {lines.map((a) => {
                    const Icon = iconOf(a.action);
                    const detail = detailOf(a);
                    return (
                      <li key={a.id} className="group relative flex gap-3 pb-4 text-sm last:pb-0 sm:gap-4">
                        <span aria-hidden className="absolute bottom-0 start-[1.1rem] top-9 w-0.5 bg-line group-last:hidden" />
                        <IconBox filled tone={toneOf(a.action)} className="relative rounded-full"><Icon size={16} /></IconBox>
                        <div className="flex min-w-0 flex-1 items-start justify-between gap-x-4 gap-y-1 rounded-2xl max-sm:flex-col sm:flex-wrap px-2 py-1 transition group-hover:bg-gold-soft/60">
                          <div className="min-w-0 max-w-full">
                            <p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{describe(a.action)}</b>{a.times > 1 && <span className="rounded-full bg-navy/7 px-2 py-0.5 text-xs font-semibold tabular-nums"><bdi dir="ltr">×{a.times}</bdi></span>}</p>
                            {detail && <p className="mt-0.5 break-words text-ink/80">{detail}</p>}
                          </div>
                          <p className="flex items-center gap-2 text-xs text-muted"><Avatar name={a.user?.name ?? "?"} url={a.user?.photoUrl ?? null} size="size-7" />{a.user?.name ?? t("Deleted login")}<span aria-hidden>·</span><span className="tabular-nums">{clock(a.createdAt, timezone)}</span></p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Card>
            ))}
          </div>
          {data.length === 100 && !ended && <div className="mt-5 text-center"><Button onClick={more}>{t("Show older")}</Button></div>}
        </>
      )}
    </>
  );
}
