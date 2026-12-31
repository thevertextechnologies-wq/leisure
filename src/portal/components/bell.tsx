import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { api, useApi, usePolling } from "../api";
import { t } from "../i18n";
import { inApp } from "../native";
import { Link } from "../router";
import type { Me } from "../types";
import { RemindButton, timeLeft } from "./subscription";
import { Avatar, cn, dateTime, day, Empty, minor, toast } from "./ui";

type Notice = { id: string; kind: "EXPIRING" | "EXPIRED" | "NEW_CLIENT" | "RENEWED" | "DUE"; endDate: string | null; amount: number | null; at: string; read: boolean; client: { id: string; name: string; photoUrl: string | null; phone: string | null } };

/** In the owner's app: a WhatsApp message that went out to a client. */
type Sent = { id: string; body: string; media: string | null; reminder: boolean; failed: boolean; at: string; client: { id: string; name: string; photoUrl: string | null } };
const sentSentence = ({ client: { name }, reminder, failed }: Sent) => failed ? t("The WhatsApp message to {name} was not sent.", { name }) : reminder ? t("A payment reminder went to {name} on WhatsApp.", { name }) : t("A WhatsApp message went to {name}.", { name });
const SEEN = "leisure.sentSeen";
function seenBefore(): string[] | null {
  try { return JSON.parse(localStorage.getItem(SEEN) ?? "null"); } catch { return null; }
}
/** What was sent lately and what of it is new on this phone. Anywhere but in the app it asks nothing. */
function useSent(me: Me) {
  const on = inApp && me.user.role === "OWNER" && me.user.modules.includes("clients");
  const [sent, setSent] = useState<Sent[]>([]);
  const [seen, setSeen] = useState(seenBefore);
  const load = useCallback(() => {
    if (on) api<{ messages: Sent[] }>("GET", "/whatsapp/sent").then(({ messages }) => setSent((old) => (JSON.stringify(old) === JSON.stringify(messages) ? old : messages)), () => {});
  }, [on]);
  useEffect(load, [load]);
  usePolling(load, on ? 30 : 0, true);
  const said = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!sent.length) return;
    if (said.current) sent.filter((m) => !said.current!.has(m.id)).slice(0, 2).forEach((m) => toast(sentSentence(m), false, "news"));
    said.current = new Set([...(said.current ?? []), ...sent.map((m) => m.id)]);
  }, [sent]);
  const markSeen = () => {
    const ids = sent.map((m) => m.id);
    setSeen(ids);
    try { localStorage.setItem(SEEN, JSON.stringify(ids)); } catch { /* then they count as new again next time */ }
  };
  return { sent, isNew: (id: string) => !seen?.includes(id), markSeen };
}

/** True once per browser session. */
function firstLook() {
  try {
    if (sessionStorage.getItem("leisure.bell")) return false;
    sessionStorage.setItem("leisure.bell", "1");
  } catch { /* without storage it is said each time */ }
  return true;
}

function sentence(n: Notice, own: boolean, currency: string) {
  if (n.kind === "DUE") return own ? t("{amount} is left to pay. Please pay at the front desk.", { amount: minor(n.amount ?? 0, currency) }) : t("{name} still has to pay {amount}.", { name: n.client.name, amount: minor(n.amount ?? 0, currency) });
  const values = { name: n.client.name, date: day(n.endDate) };
  if (own) return t(n.kind === "EXPIRING" ? "Your membership ends on {date}. Renew it at the front desk." : n.kind === "EXPIRED" ? "Your membership ended on {date}. Renew it to continue." : "Your membership is renewed until {date}.", values);
  if (n.kind === "NEW_CLIENT") return t("{name} is a new client, with a membership until {date}.", values);
  return t(n.kind === "EXPIRING" ? "The membership of {name} ends on {date}." : n.kind === "EXPIRED" ? "The membership of {name} ended on {date}." : "{name} renewed until {date}.", values);
}

/** News for this person: memberships that end soon, are over, are new or were renewed, and money still open. */
export function NoticeBell({ me }: { me: Me }) {
  const { data, reload } = useApi<{ unread: number; notices: Notice[] }>("/notices", { every: 30, always: true });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // What arrives while the portal is open is also said on the screen; what was waiting is counted once per visit.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const fresh = data.notices.filter((n) => !n.read && !known.current?.has(n.id));
    if (known.current) fresh.slice(0, 2).forEach((n) => toast(sentence(n, me.user.role === "CLIENT", me.user.currency), false, "news"));
    else if (data.unread && firstLook()) toast(data.unread === 1 ? t("You have 1 new notification") : t("You have {n} new notifications", { n: data.unread }), false, "news");
    known.current = new Set([...(known.current ?? []), ...data.notices.map((n) => n.id)]);
  }, [data, me]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const own = me.user.role === "CLIENT";
  const { sent, isNew, markSeen } = useSent(me);
  const unread = (data?.unread ?? 0) + sent.filter((m) => isNew(m.id)).length;
  const toggle = () => {
    // Read once the list was looked at: the marks stay while it is open.
    if (open || !unread) reload();
    else void api("POST", "/notices/read").catch(() => {});
    if (open) markSeen();
    setOpen(!open);
  };
  return (
    <div ref={box} className="sm:relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button type="button" aria-expanded={open} aria-label={unread ? t("Notifications, {n} new", { n: unread }) : t("Notifications")} onClick={toggle} className="relative grid size-10 shrink-0 place-items-center rounded-full hover:bg-gold-soft">
        <Bell size={18} />{unread > 0 && <span aria-hidden className="absolute end-0.5 top-0.5 grid min-w-4.5 place-items-center rounded-full bg-brand px-1 text-[0.7rem] font-bold leading-[1.125rem] text-silk">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label={t("Notifications")} className="absolute end-0 top-full z-30 mt-3 max-h-[70dvh] w-96 max-w-full animate-pop overflow-y-auto rounded-3xl bg-silk p-3 shadow-2xl ring-1 ring-navy/10 sm:max-w-none">
          <h2 className="px-2 pb-2 pt-1 font-semibold">{t("Notifications")}</h2>
          {sent.length > 0 && (
            <ul aria-label="WhatsApp" className="mb-1 space-y-1">
              {sent.slice(0, 10).map((m) => (
                <li key={m.id} className={cn("rounded-2xl p-2", isNew(m.id) && "bg-gold-soft")}>
                  <Link href={`/clients/${m.client.id}`} onClick={() => { markSeen(); setOpen(false); }} className="flex min-w-0 items-center gap-3">
                    <Avatar name={m.client.name} url={m.client.photoUrl} size="size-9" />
                    <span className="min-w-0 flex-1 text-sm"><span className={cn("block break-words font-medium", m.failed && "text-red-700")}>{sentSentence(m)}</span>{m.body && <span dir="auto" className="line-clamp-2 text-xs text-muted">{m.body}</span>}<span className="block text-xs text-muted">{dateTime(m.at, me.user.timezone)}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {!data?.notices.length ? !sent.length && <Empty>{t("No notifications.")}</Empty> : (
            <ul className="space-y-1">
              {data.notices.map((n) => {
                const ending = n.kind === "EXPIRING" || n.kind === "EXPIRED";
                const text = <><Avatar name={n.client.name} url={n.client.photoUrl} size="size-9" /><span className="min-w-0 flex-1 text-sm"><span className="block break-words font-medium">{sentence(n, own, me.user.currency)}</span><span className={cn("block text-xs", n.kind === "EXPIRED" || n.kind === "DUE" ? "font-medium text-red-700" : "text-muted")}>{n.kind === "DUE" ? t("Payment pending") : ending && n.endDate ? timeLeft(n.endDate, me.user.timezone) : day(n.at)}</span></span></>;
                return (
                  <li key={n.id} className={cn("flex items-center gap-2 rounded-2xl p-2", !n.read && "bg-gold-soft")}>
                    <Link href={own ? "/membership" : `/clients/${n.client.id}`} onClick={() => setOpen(false)} className="flex min-w-0 flex-1 items-center gap-3">{text}</Link>
                    {!own && n.kind === "DUE" && <RemindButton me={me} name={n.client.name} phone={n.client.phone} due={n.amount ?? 0} compact />}
                    {!own && ending && <RemindButton me={me} name={n.client.name} phone={n.client.phone} membership={n} compact />}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
