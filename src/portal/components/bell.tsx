import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { api, useApi, usePolling } from "../api";
import { t } from "../i18n";
import { Link } from "../router";
import type { Me } from "../types";
import { RemindButton, timeLeft } from "./subscription";
import { Avatar, cn, day, Empty, minor, toast } from "./ui";

type Notice = { id: string; kind: "EXPIRING" | "EXPIRED" | "NEW_CLIENT" | "RENEWED" | "DUE"; endDate: string | null; amount: number | null; at: string; read: boolean; client: { id: string; name: string; photoUrl: string | null; phone: string | null } };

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
  const { data, reload } = useApi<{ unread: number; notices: Notice[] }>("/notices");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  usePolling(reload, 30);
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
  const unread = data?.unread ?? 0;
  const toggle = () => {
    // Read once the list was looked at: the marks stay while it is open.
    if (open || !unread) reload();
    else void api("POST", "/notices/read").catch(() => {});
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
          {!data?.notices.length ? <Empty>{t("No notifications.")}</Empty> : (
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
