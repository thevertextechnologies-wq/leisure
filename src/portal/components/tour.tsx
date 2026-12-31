import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, Compass, CreditCard, MapPin, Package, PartyPopper, Tags, UserPlus, X } from "lucide-react";
import { DESK, MANAGERS } from "../../../shared/config";
import { isStore } from "../business";
import { isRtl, t } from "../i18n";
import { navigate } from "../router";
import type { Me } from "../types";
import { canOpen } from "./Shell";
import { Button, cn } from "./ui";

/** `at` names the part of the screen that lights up: an element with data-tour. Without it the card stands in the middle. */
type Step = { chapter: string; href?: string; at?: string; title: string; text: string; tip?: string; when?: boolean };

/** Only what this person can open. */
function stepsFor(me: Me): Step[] {
  const { role, modules } = me.user;
  const isClient = role === "CLIENT";
  const isOwner = role === "OWNER";
  const isManager = MANAGERS.includes(role);
  const isDesk = DESK.includes(role);
  const start = t("Start");
  const clients = t("Clients");
  const store = isStore();
  const team = t("Team");
  const manage = t("Manage");
  const steps: Step[] = [
    { chapter: start, at: "menu", title: t("The menu"), text: t("Every page is here, in groups. You only see what your job needs.") },
    { chapter: start, href: "/dashboard", at: "live", title: t("Command Centre"), text: t("Your numbers in plain words. They update by themselves every few seconds."), tip: t("The green dot shows that the numbers are live.") },
    { chapter: start, href: "/dashboard", at: "circles", title: t("Everything in one line"), text: store ? t("Each circle shows one thing, such as stock or sales. The colours and numbers under it say what is what.") : t("Each circle shows one thing, such as memberships or money. The colours and numbers under it say what is what."), tip: t("Point at a colour, or tap it, to see its share.") },
    { chapter: start, href: "/dashboard", at: "todo", title: t("What to do now"), text: t("Start here every day. Press a bar to open the page where you can solve it.") },
    { chapter: start, href: "/membership", at: "page", title: t("My profile"), text: t("Your membership, receipts, training and progress pictures. Check in with the red button when you are at the gym.") },
    { chapter: start, at: "checkin", when: isClient, title: t("Check in"), text: t("Press this when you arrive. It works only at the gym, so keep location switched on.") },
    { chapter: t("Store"), href: "/products", at: "add-product", when: isDesk, title: t("Add product"), text: t("Name, type, SKU, quantity and price in one form. A picture can be added right after."), tip: t("Give every size its own SKU, so you know exactly what is left.") },
    { chapter: t("Store"), href: "/products", at: "page", title: t("Products"), text: isDesk ? t("Press Sell when something is sold, and Stock when pieces come in, come back or are damaged. The numbers follow by themselves.") : t("Look up a product, its price and how many pieces are left.") },
    { chapter: clients, href: "/clients", at: "add-client", title: t("Add client"), text: t("Name, plan and first payment in one form. The expiry date is worked out from the plan."), tip: t("Give the client a login there too, so they see their own profile.") },
    { chapter: clients, href: "/clients", at: "client-search", title: t("Find anyone"), text: t("Type a name, phone or email. Open a client to see their days left, payments, visits and training as graphs.") },
    { chapter: clients, href: "/checkins", at: "page", title: t("Check-ins"), text: t("Type a name and check the client in. Clients can also check in from their own phone at the gym.") },
    { chapter: clients, href: "/training", at: "page", title: t("Training"), text: t("Goals, workout plans and sessions for each client, with their weight over time.") },
    { chapter: clients, href: "/classes", at: "page", title: t("Classes"), text: isClient ? t("Book a class, or cancel if you can't come.") : t("The timetable of the week, with who has booked.") },
    { chapter: clients, href: "/plans", at: "page", title: t("Subscriptions"), text: t("Set the price of each length once. It is then filled in for every new client.") },
    { chapter: clients, href: "/payments", at: "page", title: t("Payments"), text: t("Record a payment, print the receipt and see who still owes money.") },
    { chapter: clients, href: "/whatsapp", at: "page", title: "WhatsApp", text: t("Link your phone once with a QR code. Clients get a reminder one day before their payment, and you answer them from here.") },
    { chapter: team, href: "/boards", at: "page", title: t("Task boards"), text: t("Cards for the team's work. Drag them from list to list, and add checklists, comments and files.") },
    { chapter: team, href: "/chat", title: t("Messages"), at: "page", text: t("Message one colleague, a group or the whole team, with files.") },
    { chapter: team, href: "/tickets", at: "page", title: t("Tickets"), text: isClient ? t("Ask a question or report a problem. The reply appears here.") : store ? t("Questions and problems inside the team, with replies and a status.") : t("Questions and problems from clients and the team, with replies and a status.") },
    { chapter: team, at: "clock", when: !isClient && modules.includes("attendance"), title: t("Clock in"), text: t("Press this when you arrive and again when you leave. It works only at the office location.") },
    { chapter: team, href: "/attendance", at: "page", title: t("Attendance"), text: store ? isManager ? t("Who came when, hours per person and late arrivals.") : t("Clock in with the red button when you are at work. Your days and hours appear here.") : isManager ? t("Who came when, hours per person, late arrivals and clients' visits.") : t("Clock in with the red button when you are at the gym. Your days and hours appear here.") },
    { chapter: team, href: "/staff", at: "page", title: t("Staff"), text: t("Your team with jobs, roles, shifts and documents that expire. Create their logins here.") },
    { chapter: manage, href: "/reports", at: "page", title: t("Reports"), text: t("Income, new clients and busy hours.") },
    { chapter: manage, href: "/settings/location", at: "settings", when: isOwner, title: t("Office location"), text: t("Stand in your office and press one button. After that, attendance works only there."), tip: t("Use your phone for this: its position is more exact than a computer's.") },
    { chapter: manage, href: "/settings/security", at: "settings", title: t("Security"), text: t("Change your password, turn on two-step sign-in and see where you are signed in.") },
    { chapter: manage, at: "bell", when: !store && (isDesk || isClient), title: t("Notices"), text: isClient ? t("Before your membership ends, you are told here.") : t("Seven days before a membership ends, you are told here.") },
    { chapter: manage, at: "ai", when: !isClient && me.assistant && modules.includes("assistant"), title: t("Ask AI"), text: t("Ask in any language, with the button at the top. It looks things up and prepares work, and nothing changes until you approve it.") },
    { chapter: manage, at: "account", title: t("Your account"), text: t("Your settings, the language and this tour are in this menu.") },
  ];
  return steps.filter((step) => step.when !== false && (!step.href || canOpen(me, step.href)));
}

const seenKey = (me: Me) => `leisure.tour2.${me.organizations[0]?.membershipId}`;
export const tourSeen = (me: Me) => localStorage.getItem(seenKey(me)) !== null;

type Box = { top: number; left: number; width: number; height: number };
const isPhone = () => innerWidth < 640;

/** The named part that is really on the screen: the menu, for example, is a bar on a computer and a button on a phone. */
const find = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour~="${name}"]`)].find((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== "hidden";
  });

/** The card stands at the bottom, always in the same place. The page scrolls so that the lit part is above it. */
const EDGE = 12;
const BAR = 96;
/** How far the card stands above the lower edge: on a phone above the bar with the daily pages. */
const floorGap = () => (isPhone() ? EDGE + (document.querySelector<HTMLElement>("nav.fixed")?.offsetHeight ?? 0) : EDGE * 2);

/** Finds the part once the page stands still, brings it into view, and then holds it there. Null: nothing to light up (yet). */
function useSpot(step: Step | undefined, cardHeight: () => number): Box | null {
  const [spot, setSpot] = useState<Box | null>(null);
  useEffect(() => {
    if (!step?.at) return setSpot(null);
    let frame = 0;
    let seen: HTMLElement | undefined;
    let shown = false;
    let last = { top: 0, scroll: 0, key: "" };
    let still = performance.now();
    let found = still;
    const started = still;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const now = performance.now();
      const target = window.location.pathname === (step.href ?? window.location.pathname) ? find(step.at!) : undefined;
      if (!target) {
        // A page that is loading swaps its parts: the light waits a moment before it goes out.
        if (now - (shown ? found : started) > (shown ? 600 : 2500)) { shown = false; setSpot(null); }
        return;
      }
      found = now;
      if (target !== seen) { seen = target; still = now; last = { top: 0, scroll: 0, key: "" }; }
      const fixed = !!target.closest("aside, header.sticky, nav.fixed");
      let r = target.getBoundingClientRect();
      const key = [r.top + window.scrollY, r.left, r.width, r.height].map(Math.round).join();
      if (key !== last.key) still = now;
      if (!shown) {
        last = { top: r.top, scroll: window.scrollY, key };
        if (now - still < 200 && now - started < 2000) return;
        const free = innerHeight - cardHeight() - floorGap() - EDGE;
        if (!fixed && (r.top < BAR || r.bottom > free)) {
          scrollBy({ top: r.top - BAR - 12, behavior: "instant" });
          // The page is still too short to scroll that far: its records are on the way.
          if (target.getBoundingClientRect().top > BAR + 14 && now - started < 2500) return;
        }
        shown = true;
      } else if (key === last.key && r.top === last.top) return;
      // Something above it grew while the page was loading: the part stays where it was.
      else if (!fixed && window.scrollY === last.scroll && Math.abs(r.top - last.top) > 2) scrollBy({ top: r.top - last.top, behavior: "instant" });
      r = target.getBoundingClientRect();
      last = { top: r.top, scroll: window.scrollY, key: [r.top + window.scrollY, r.left, r.width, r.height].map(Math.round).join() };
      setSpot({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [step, cardHeight]);
  return spot;
}

/** At the bottom in the middle. On top only when the part itself is at the very end of a page. Measured from the bottom, so a longer text does not move the buttons. */
function place(spot: Box | null, card: { width: number; height: number }, centre: boolean): CSSProperties {
  const left = (innerWidth - card.width) / 2;
  if (centre) return { left, bottom: Math.max(EDGE, (innerHeight - card.height) / 2) };
  const edge = innerHeight - floorGap();
  const covered = spot && spot.top > edge - card.height - 48 && spot.top < edge && spot.left < left + card.width && spot.left + spot.width > left;
  return { left, bottom: covered ? innerHeight - card.height - EDGE : floorGap() };
}

/** Lights up the real parts of the app one after the other and explains them. */
export function Tour({ me, onClose }: { me: Me; onClose: () => void }) {
  const [steps] = useState(() => stepsFor(me));
  /** -1 is the welcome, steps.length the end. */
  const [index, setIndex] = useState(-1);
  const step: Step | undefined = steps[index];
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardHeight] = useState(() => () => card.current?.offsetHeight ?? 0);
  const spot = useSpot(step, cardHeight);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const move = (by: number) => setIndex((i) => Math.min(steps.length, Math.max(-1, i + by)));
  const open = (href: string) => { onClose(); navigate(href); };

  // Before the card is measured below: a closed dialog has no size.
  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    localStorage.setItem(seenKey(me), "1");
  }, [me]);
  useEffect(() => {
    if (step?.href && window.location.pathname !== step.href) navigate(step.href);
    card.current?.querySelector<HTMLElement>("[data-next]")?.focus({ preventScroll: true });
  }, [step, index]);
  useLayoutEffect(() => {
    const settle = () => card.current && setStyle(place(spot, { width: card.current.offsetWidth, height: card.current.offsetHeight }, !step));
    settle();
    window.addEventListener("resize", settle);
    return () => window.removeEventListener("resize", settle);
  }, [spot, index, step]);

  const chapters = [...new Set(steps.map((s) => s.chapter))].map((name) => {
    const first = steps.findIndex((s) => s.chapter === name);
    const count = steps.filter((s) => s.chapter === name).length;
    return { name, first, done: Math.min(1, Math.max(0, (index + 1 - first) / count)) };
  });
  // The light keeps a margin, and stays inside the window and clear of the card.
  const light = spot && (() => {
    const top = Math.max(6, spot.top - 8);
    const left = Math.max(6, spot.left - 8);
    const right = Math.min(innerWidth - 6, spot.left + spot.width + 8);
    const side = (innerWidth - (card.current?.offsetWidth ?? 0)) / 2;
    const under = right > side && left < innerWidth - side;
    const cardTop = innerHeight - cardHeight() - floorGap() - 14;
    const floor = under && top < cardTop - 24 ? cardTop : innerHeight - 6;
    return { top, left, width: right - left, height: Math.max(24, Math.min(floor, spot.top + spot.height + 8) - top) };
  })();
  const actions: [string, string, typeof MapPin][] = isStore() ? [...(me.user.role === "OWNER" ? [["/settings/location", t("Set your office location"), MapPin] as [string, string, typeof MapPin]] : []), ...(DESK.includes(me.user.role) ? [["/products", t("Add your products"), Package] as [string, string, typeof MapPin]] : []), ...(canOpen(me, "/staff") ? [["/staff", t("Add your team"), UserPlus] as [string, string, typeof MapPin]] : [])]
    : me.user.role === "OWNER" ? [["/settings/location", t("Set your office location"), MapPin], ["/plans", t("Set your prices"), Tags], ["/clients", t("Add your clients"), UserPlus]]
    : DESK.includes(me.user.role) ? [["/clients", t("Add your clients"), UserPlus], ["/payments", t("Payments"), CreditCard]] : [];

  return (
    <dialog
      ref={dialog} aria-label={t("App tour")} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        move((e.key === "ArrowRight") !== isRtl ? 1 : -1);
      }}
      className="no-print fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden bg-transparent text-ink backdrop:bg-transparent! backdrop:backdrop-blur-none! open:animate-none!"
    >
      {/* The dark around the light is its shadow, so both move as one. */}
      <div aria-hidden className={cn("pointer-events-none absolute rounded-3xl shadow-[0_0_0_200vmax_rgb(12_15_20/0.66)] transition-all duration-500 ease-out", light && "ring-[3px] ring-gold")} style={light ?? { top: "50%", left: "50%", width: 0, height: 0 }}>
        {light && <span className="absolute -inset-1.5 animate-pulse rounded-[1.8rem] ring-2 ring-gold/50" />}
      </div>

      <div ref={card} style={style} className={cn("absolute max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-3xl bg-silk shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)] transition-[bottom] duration-500 ease-out", step ? "w-[min(25rem,calc(100vw-1.5rem))]" : "w-[min(34rem,calc(100vw-1.5rem))]")}>
        {step ? (
          <div className="p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-gold-soft px-3 py-1 text-xs font-semibold"><Compass size={14} className="text-brand" />{step.chapter} <bdi dir="ltr" className="tabular-nums text-muted">{index + 1}/{steps.length}</bdi></span>
              <button type="button" onClick={onClose} className="min-h-9 rounded-full px-3 text-xs font-semibold text-muted hover:bg-gold-soft hover:text-ink">{t("End tour")}</button>
            </div>
            <div className="mt-3 flex gap-1.5">
              {chapters.map((c) => (
                <button key={c.name} type="button" title={c.name} aria-label={c.name} onClick={() => setIndex(c.first)} className="group flex h-6 flex-1 items-center">
                  <span className="h-1.5 w-full overflow-hidden rounded-full bg-navy/10 transition group-hover:bg-navy/20"><span className="block h-full rounded-full bg-linear-to-r from-brand to-gold transition-[width] duration-500 rtl:bg-linear-to-l" style={{ width: `${c.done * 100}%` }} /></span>
                </button>
              ))}
            </div>
            <div key={index} aria-live="polite" className="mt-2 animate-reveal">
              <h2 className="text-xl font-bold tracking-tight">{step.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.text}</p>
              {step.tip && <p className="mt-3 rounded-2xl bg-sky-soft px-3.5 py-2.5 text-xs font-medium text-sky-dark">{step.tip}</p>}
            </div>
            <div className="mt-5 flex justify-between gap-2">
              <Button onClick={() => move(-1)}><ArrowLeft size={15} className="rtl:-scale-x-100" /> {t("Back")}</Button>
              <Button data-next variant="primary" onClick={() => move(1)}>{t("Next")} <ArrowRight size={15} className="rtl:-scale-x-100" /></Button>
            </div>
          </div>
        ) : (
          <>
            <div className="dark-panel relative overflow-hidden px-6 pb-7 pt-8 text-center sm:px-10">
              <div aria-hidden className="absolute -right-16 -top-24 size-64 animate-float rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.5),transparent_65%)]" />
              <div aria-hidden className="absolute -bottom-28 -left-16 size-64 animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.45),transparent_65%)] [animation-delay:-6s]" />
              {index >= 0 && <Confetti />}
              <button type="button" aria-label={t("Close")} onClick={onClose} className="absolute end-3 top-3 z-10 grid size-10 place-items-center rounded-full text-silk/80 hover:bg-white/10"><X size={18} /></button>
              <span className="relative mx-auto grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-gold to-brand text-white shadow-[0_0_40px_rgb(241_169_52/0.5)]">{index < 0 ? <Compass size={30} /> : <PartyPopper size={30} />}</span>
              <h2 className="relative mt-4 text-3xl font-bold tracking-tight">{index < 0 ? t("Welcome, {name}", { name: me.user.name.split(" ")[0] }) : t("You are ready")}</h2>
              <p className="relative mx-auto mt-2 max-w-sm text-sm leading-relaxed text-silk/80">{index < 0 ? t("A short tour through the real pages. The part we talk about lights up. You can stop any time.") : t("You can start this tour again from your account menu.")}</p>
            </div>
            <div className="p-5 sm:p-7">
              {index < 0 ? (
                <ul className="grid grid-cols-2 gap-2">
                  {chapters.map((c, i) => <li key={c.name}><button type="button" onClick={() => setIndex(c.first)} className="glass-inset flex min-h-12 w-full items-center gap-2.5 rounded-2xl px-3 text-start text-sm font-semibold transition hover:border-gold hover:bg-gold-soft"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-gold text-xs font-bold text-navy-deep">{i + 1}</span>{c.name}</button></li>)}
                </ul>
              ) : actions.length > 0 && (
                <>
                  <p className="mb-2.5 text-sm font-semibold">{t("Good first steps")}</p>
                  <ul className="grid gap-2">{actions.map(([href, label, Icon]) => <li key={href}><button type="button" onClick={() => open(href)} className="glass-inset flex min-h-13 w-full items-center gap-3 rounded-2xl px-3 text-start text-sm font-semibold transition hover:border-gold hover:bg-gold-soft"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-soft text-gold-dark"><Icon size={17} /></span><span className="flex-1">{label}</span><ArrowRight size={16} className="text-muted rtl:-scale-x-100" /></button></li>)}</ul>
                </>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2">
                {index < 0 ? <><Button onClick={onClose}>{t("Not now")}</Button><Button data-next variant="primary" onClick={() => move(1)}>{t("Start the tour")}</Button></>
                  : <><Button onClick={() => setIndex(-1)}>{t("Start again")}</Button><Button data-next variant="primary" onClick={onClose}>{t("Finish")}</Button></>}
              </div>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

const colors = ["#f1a934", "#cb3f30", "#6da643", "#3572a6", "#fffdf9"];
const Confetti = () => (
  <div aria-hidden className="absolute inset-0">
    {Array.from({ length: 28 }, (_, i) => <span key={i} className="absolute -top-3 h-2.5 w-1.5 animate-confetti rounded-[2px]" style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i * 113) % 900}ms`, rotate: `${(i * 47) % 180}deg` }} />)}
  </div>
);
