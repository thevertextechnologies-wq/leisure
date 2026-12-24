import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, X } from "lucide-react";
import { MANAGERS } from "../../../shared/config";
import { t } from "../i18n";
import { navigate } from "../router";
import type { Me } from "../types";
import { canOpen } from "./Shell";
import { Button } from "./ui";

type Step = { href?: string; title: string; text: string };

/** Only the screens this person can open. */
function stepsFor(me: Me): Step[] {
  const { role, name } = me.user;
  const isClient = role === "CLIENT";
  const isManager = MANAGERS.includes(role);
  const steps: Step[] = [
    { title: t("Welcome, {name}", { name: name.split(" ")[0] }), text: t("This short tour shows what you can do here. Each step opens its page. You can stop any time and start again from your account menu.") },
    { href: "/dashboard", title: t("Command Centre"), text: t("Your day at a glance: what needs attention, today's schedule and your tasks.") },
    { href: "/membership", title: t("My profile"), text: t("Your membership, receipts, training and progress pictures. Check in with the red button when you are at the gym.") },
    { href: "/clients", title: t("Clients"), text: t("Every client in one place: membership, payments, training, pictures and files. Add a client and give them their own login.") },
    { href: "/checkins", title: t("Check-ins"), text: t("Type a name and check the client in. Clients can also check in from their own phone at the gym.") },
    { href: "/training", title: t("Training"), text: t("Goals, workout plans and sessions for each client, with their weight over time.") },
    { href: "/classes", title: t("Classes"), text: isClient ? t("Book a class, or cancel if you can't come.") : t("The timetable of the week, with who has booked.") },
    { href: "/payments", title: t("Payments"), text: t("Record a payment, print the receipt and see who still owes money.") },
    { href: "/boards", title: t("Task boards"), text: t("Cards for the team's work. Drag them from list to list, and add checklists, comments and files.") },
    { href: "/chat", title: t("Messages"), text: t("Message one colleague, a group or the whole team, with files.") },
    { href: "/tickets", title: t("Tickets"), text: isClient ? t("Ask a question or report a problem. The reply appears here.") : t("Questions and problems from clients and the team, with replies and a status.") },
    { href: "/attendance", title: t("Attendance"), text: isManager ? t("Who came when, hours per person, late arrivals and clients' visits.") : t("Clock in with the red button when you are at the gym. Your days and hours appear here.") },
    { href: "/staff", title: t("Staff"), text: t("Your team with jobs, roles, shifts and documents that expire. Create their logins here.") },
    { href: "/reports", title: t("Reports"), text: t("Income, new clients and busy hours.") },
    { href: "/settings", title: t("Settings"), text: role === "OWNER" ? t("Set the gym's location, switch modules on or off, change your password and turn on two-step sign-in.") : t("Change your picture, password and language, and turn on two-step sign-in.") },
    ...(!isClient && me.assistant && me.user.modules.includes("assistant") ? [{ title: t("Ask AI"), text: t("Ask in any language, with the button at the top. It looks things up and prepares work, and nothing changes until you approve it.") }] : []),
  ];
  return steps.filter((step) => !step.href || canOpen(me, step.href));
}

const seenKey = (me: Me) => `leisure.tour.${me.organizations[0]?.membershipId}`;
export const tourSeen = (me: Me) => localStorage.getItem(seenKey(me)) !== null;

/** A guide in the corner that opens each screen, so people see the real page while they read. */
export function Tour({ me, onClose }: { me: Me; onClose: () => void }) {
  const steps = stepsFor(me);
  const [index, setIndex] = useState(0);
  const step = steps[index];
  const isLast = index === steps.length - 1;
  const move = (by: number) => setIndex((i) => Math.min(steps.length - 1, Math.max(0, i + by)));
  useEffect(() => localStorage.setItem(seenKey(me), "1"), [me]);
  useEffect(() => {
    if (step.href && window.location.pathname !== step.href) navigate(step.href);
  }, [step.href]);
  return (
    <aside role="dialog" aria-label={t("App tour")} onKeyDown={(e) => e.key === "Escape" && onClose()} className="no-print fixed bottom-3 end-3 z-40 w-[min(25rem,calc(100vw-1.5rem))] animate-pop rounded-3xl bg-silk p-5 shadow-2xl ring-1 ring-navy/10">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-gold-soft px-3 py-1 text-xs font-semibold"><Compass size={14} className="text-brand" />{t("App tour")} <bdi dir="ltr" className="tabular-nums">{index + 1}/{steps.length}</bdi></span>
        <button type="button" aria-label={t("Close")} onClick={onClose} className="grid size-9 place-items-center rounded-full hover:bg-gold-soft"><X size={17} /></button>
      </div>
      <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-navy/10"><div className="h-full rounded-full bg-linear-to-r from-brand to-gold transition-[width] duration-300 rtl:bg-linear-to-l" style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
      <div aria-live="polite" className="mt-4 min-h-24"><h2 className="text-lg font-bold">{step.title}</h2><p className="mt-1 text-sm leading-relaxed text-muted">{step.text}</p></div>
      <div className="mt-4 flex justify-between gap-2">
        <Button disabled={index === 0} onClick={() => move(-1)}><ArrowLeft size={15} className="rtl:-scale-x-100" /> {t("Back")}</Button>
        {isLast ? <Button key="end" variant="primary" onClick={onClose}>{t("Finish")}</Button> : <Button key="next" variant="primary" autoFocus onClick={() => move(1)}>{t("Next")} <ArrowRight size={15} className="rtl:-scale-x-100" /></Button>}
      </div>
    </aside>
  );
}
