import { useEffect, useRef, useState, type ReactNode } from "react";
import { Activity, BarChart3, Building2, CalendarDays, ChevronDown, Clock, Compass, CreditCard, Dumbbell, IdCard, KanbanSquare, LayoutDashboard, Languages, LogOut, MapPin, Megaphone, Menu, MessageCircle, MessageCircleQuestion, MessagesSquare, Plus, ScanLine, Settings, Sparkles, Tags, TicketCheck, UserCog, Users, Pencil, Package } from "lucide-react";
import { appName, businessKinds, COACHES, countries, DESK, MANAGERS, MONEY, REPORTS, TEAM, type BusinessKind, type ModuleKey, type Role } from "../../../shared/config";
import { api, errorText, prefetch, useApi, usePolling } from "../api";
import { isStore, roleName } from "../business";
import { currentPosition } from "../geo";
import { language, type Language, languages, setLanguage, t } from "../i18n";
import { inApp } from "../native";
import { Link, usePath } from "../router";
import type { Me } from "../types";
import { Assistant } from "./assistant";
import { NoticeBell } from "./bell";
import { Tour, tourSeen } from "./tour";
import { Avatar, Brand, Button, buttonClass, cn, Field, Form, Input, Modal, Select, thumbnail, toast, Toasts, Textarea, toastAfterReload } from "./ui";

type NavItem = { href: string; label: string; icon: typeof Users; roles: Role[]; module?: ModuleKey };
const CLIENT: Role[] = ["CLIENT"];
const EVERYONE: Role[] = [...TEAM, "CLIENT"];
const navigation: { title: string; items: NavItem[] }[] = [
  { title: "", items: [
    { href: "/dashboard", label: t("Command Centre"), icon: LayoutDashboard, roles: TEAM },
    { href: "/membership", label: t("My profile"), icon: IdCard, roles: CLIENT },
  ] },
  { title: t("Store"), items: [
    { href: "/products", label: t("Products"), icon: Package, roles: TEAM, module: "products" },
  ] },
  { title: t("Clients"), items: [
    { href: "/clients", label: t("Clients"), icon: Users, roles: DESK, module: "clients" },
    { href: "/inquiries", label: t("Inquiries"), icon: MessageCircleQuestion, roles: DESK, module: "clients" },
    { href: "/checkins", label: t("Check-ins"), icon: ScanLine, roles: DESK, module: "checkins" },
    { href: "/training", label: t("Training"), icon: Dumbbell, roles: COACHES, module: "training" },
    { href: "/classes", label: t("Classes"), icon: CalendarDays, roles: [...COACHES, "CLIENT"], module: "classes" },
    { href: "/plans", label: t("Subscriptions"), icon: Tags, roles: DESK, module: "clients" },
    { href: "/payments", label: t("Payments"), icon: CreditCard, roles: MONEY, module: "payments" },
    { href: "/whatsapp", label: "WhatsApp", icon: MessageCircle, roles: ["OWNER"], module: "clients" },
  ] },
  { title: t("Team"), items: [
    { href: "/boards", label: t("Task boards"), icon: KanbanSquare, roles: TEAM, module: "tasks" },
    { href: "/chat", label: t("Messages"), icon: MessagesSquare, roles: TEAM, module: "chat" },
    { href: "/tickets", label: t("Tickets"), icon: TicketCheck, roles: EVERYONE, module: "tickets" },
    { href: "/announcements", label: t("Announcements"), icon: Megaphone, roles: EVERYONE, module: "announcements" },
    { href: "/attendance", label: t("Attendance"), icon: Clock, roles: TEAM, module: "attendance" },
    { href: "/staff", label: t("Staff"), icon: UserCog, roles: MANAGERS, module: "staff" },
  ] },
  { title: t("Manage"), items: [
    { href: "/reports", label: t("Reports"), icon: BarChart3, roles: REPORTS, module: "reports" },
    { href: "/activity", label: t("Activity log"), icon: Activity, roles: ["OWNER"] },
    { href: "/settings", label: t("Settings"), icon: Settings, roles: EVERYONE },
  ] },
];

export const canOpen = (me: Me, path: string) => {
  // WhatsApp is on the website only. The app just tells in the bell what was sent.
  if (inApp && (path === "/whatsapp" || path.startsWith("/whatsapp/"))) return false;
  const item = navigation.flatMap((g) => g.items).find((i) => path === i.href || path.startsWith(`${i.href}/`));
  return !!item && item.roles.includes(me.user.role) && (!item.module || me.user.modules.includes(item.module));
};

/** What a screen loads first, so its menu item can start loading it early. */
const firstRequests: Record<string, string> = {
  "/": "/dashboard", "/dashboard": "/dashboard", "/membership": "/my/membership", "/clients": "/clients", "/inquiries": "/inquiries", "/checkins": "/clients", "/plans": "/plans", "/products": "/products", "/payments": "/payments", "/boards": "/boards",
  "/chat": "/chat", "/tickets": "/tickets", "/announcements": "/announcements", "/attendance": "/my/attendance", "/staff": "/staff", "/reports": "/reports", "/whatsapp": "/whatsapp",
};
export const screenData = (path: string): string | undefined => firstRequests[path];
const warm = (path: string) => {
  const request = screenData(path);
  if (request) prefetch(request);
};

/** Full reload: every screen starts clean in the newly active organization. */
const openHome = () => window.location.assign("/");

export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const path = usePath();
  const [menu, setMenu] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const [tour, setTour] = useState(false);
  // The first time on this device, once the first screen is there.
  useEffect(() => {
    if (tourSeen(me)) return;
    const timer = setTimeout(() => setTour(true), 1200);
    return () => clearTimeout(timer);
  }, [me]);
  const isTeam = me.user.role !== "CLIENT";
  const groups = navigation
    .map((group) => ({ ...group, title: isTeam ? group.title : "", items: group.items.filter((item) => canOpen(me, item.href)) }))
    .filter((group) => group.items.length);

  return (
    <div className="min-h-dvh print:ps-0 lg:ps-[272px]">
      <Backdrop />
      <Toasts />
      {menu && <div className="fixed inset-0 z-30 bg-navy-deep/50 lg:hidden" onClick={() => setMenu(false)} />}

      <WithBadges isTeam={isTeam}>{(badges) => <>
      <aside data-tour="menu" className={cn("dark-panel fixed inset-y-3 start-3 z-40 flex w-[248px] flex-col rounded-3xl p-4 shadow-[0_24px_60px_-20px_rgb(15_19_26/0.7)] ring-1 ring-white/10 transition-transform duration-300 lg:visible", !menu && "invisible max-lg:-translate-x-[110%] max-lg:rtl:translate-x-[110%]")}>
        <Brand className="px-1 pb-4" />
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-2.5">
          {me.user.logoUrl ? <img src={thumbnail(me.user.logoUrl, "fit")} alt="" className="size-9 rounded-xl bg-silk object-contain" /> : <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold"><Building2 size={17} /></span>}
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{me.user.companyName}</span><span className="block text-xs text-white/65">{roleName(me.user.role)}</span></span>
        </div>
        <Nav groups={groups} path={path} badges={badges} onNavigate={() => setMenu(false)} />
      </aside>
      <BottomBar items={groups.flatMap((g) => g.items)} path={path} badges={badges} menu={menu} onMenu={() => setMenu(true)} />
      </>}</WithBadges>

      <header className="no-print sticky top-0 z-20 px-3 pt-3 sm:px-5 lg:px-6">
        <div className="glass flex items-center gap-2 rounded-full p-1.5 max-sm:gap-1.5">
          <button type="button" data-tour="menu" onClick={() => setMenu(true)} aria-label={t("Open menu")} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-gold-soft max-sm:hidden lg:hidden"><Menu size={20} /></button>
          <div className="min-w-0 flex-1">{/* A phone has no room for the name: it is in the menu, and on the tabs below. */}
            <img src="/favicon.svg" alt={appName} className="ms-1 size-9 max-[379px]:hidden sm:hidden" />
            <span className="block truncate px-1 text-sm font-semibold max-sm:hidden lg:hidden">{me.user.companyName}</span><OrganizationTabs me={me} className="max-lg:hidden" /></div>
          {isTeam ? me.user.modules.includes("attendance") && <ClockButton /> : me.user.modules.includes("checkins") && <CheckInButton />}
          {canOpen(me, "/whatsapp") && <WhatsAppButton path={path} />}
          {isTeam && me.assistant && me.user.modules.includes("assistant") && <Button data-tour="ai" variant="dark" aria-expanded={assistant} onClick={() => setAssistant(!assistant)} aria-label={t("AI assistant")} className="shrink-0 max-sm:size-10 max-sm:p-0! lg:max-xl:size-10 lg:max-xl:p-0!"><Sparkles size={16} className="text-gold" /><span className="max-sm:hidden lg:max-xl:hidden">{t("Ask AI")}</span></Button>}
          {me.user.modules.includes("clients") && <span data-tour="bell"><NoticeBell me={me} /></span>}
          <ProfileMenu me={me} onTour={() => { setMenu(false); setAssistant(false); setTour(true); }} />
        </div>
      </header>
      {/* On a phone it scrolls away with the page: only the bar stays on top. */}
      <OrganizationTabs me={me} className="no-print mx-3 mt-2 sm:mx-5 lg:hidden" />
      {assistant && <Assistant me={me} onClose={() => setAssistant(false)} />}
      {tour && <Tour me={me} onClose={() => setTour(false)} />}
      <main className="mx-auto max-w-7xl px-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:px-5 sm:pb-10 lg:px-6 print:pb-0">{children}</main>
    </div>
  );
}

/** Soft moving light behind everything. */
export const Backdrop = () => (
  <div aria-hidden className="no-print pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[linear-gradient(120deg,#f6f3ea,#fbf8f1_48%,#fdf1e6)]">
    <div className="absolute -left-[12%] -top-[22%] size-[70vmax] animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.13),transparent_62%)]" />
    <div className="absolute -bottom-[28%] -right-[16%] size-[65vmax] animate-float rounded-full bg-[radial-gradient(circle,rgb(53_114_166/0.15),transparent_62%)] [animation-delay:-7s]" />
  </div>
);

function Nav({ groups, path, badges, onNavigate }: { groups: { title: string; items: NavItem[] }[]; path: string; badges: Record<string, number>; onNavigate: () => void }) {
  return (
    <nav aria-label={t("Menu")} className="-me-2 mt-4 flex-1 space-y-4 overflow-y-auto pe-2 [scrollbar-color:rgb(241_169_52/0.5)_transparent]">
      <Groups {...{ groups, path, onNavigate, badges }} />
    </nav>
  );
}

function WithBadges({ isTeam, children }: { isTeam: boolean; children: (badges: Record<string, number>) => ReactNode }) {
  return isTeam ? <TeamBadges>{children}</TeamBadges> : children({});
}
function TeamBadges({ children }: { children: (badges: Record<string, number>) => ReactNode }) {
  const { data, reload } = useApi<Record<string, number>>("/badges", { every: 30, always: true });
  const path = usePath();
  useEffect(reload, [path, reload]);
  return children(data ?? {});
}

/** What people open most, in this order. The first four they may open stand in the bar at the bottom of a phone. */
const daily = ["/dashboard", "/membership", "/products", "/clients", "/checkins", "/payments", "/training", "/classes", "/chat", "/tickets", "/announcements", "/boards", "/attendance"];

/** Only on phones: the daily pages under the thumb, and the whole menu behind the last button. */
function BottomBar({ items, path, badges, menu, onMenu }: { items: NavItem[]; path: string; badges: Record<string, number>; menu: boolean; onMenu: () => void }) {
  const shown = daily.flatMap((href) => items.find((i) => i.href === href) ?? []).slice(0, 4);
  const here = (href: string) => path === href || path.startsWith(`${href}/`);
  const rest = items.filter((i) => !shown.includes(i));
  const waiting = rest.reduce((sum, i) => sum + (badges[i.href] ?? 0), 0);
  const button = (active: boolean) => cn("flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl px-0.5 text-[0.7rem] font-semibold leading-tight transition active:bg-white/10", active ? "text-gold" : "text-silk/80");
  const picture = (Icon: typeof Users, active: boolean, count: number) => (
    <span className={cn("relative grid h-7 w-11 place-items-center rounded-full transition", active && "bg-gold/15")}>
      <Icon size={20} />
      {count > 0 && <span className="absolute -top-1 end-0 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[0.65rem] font-bold leading-4 text-white">{count > 99 ? "99+" : count}<span className="sr-only">{" "}{t("new")}</span></span>}
    </span>
  );
  return (
    <nav aria-label={t("Quick menu")} className="dark-panel no-print fixed inset-x-0 bottom-0 z-20 rounded-t-3xl px-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-12px_32px_-12px_rgb(15_19_26/0.5)] ring-1 ring-white/10 sm:hidden">
      <ul className="grid auto-cols-fr grid-flow-col">
        {shown.map(({ href, label, icon }) => (
          <li key={href} className="min-w-0">
            <Link href={href} onPointerDown={() => warm(href)} aria-current={here(href) ? "page" : undefined} className={button(here(href))}>{picture(icon, here(href), badges[href] ?? 0)}<span className="max-w-full truncate">{href === "/dashboard" ? t("Home") : label}</span></Link>
          </li>
        ))}
        <li className="min-w-0"><button type="button" data-tour="menu" aria-expanded={menu} aria-label={t("Open menu")} onClick={onMenu} className={button(rest.some((i) => here(i.href)))}>{picture(Menu, rest.some((i) => here(i.href)), waiting)}<span className="max-w-full truncate">{t("Menu")}</span></button></li>
      </ul>
    </nav>
  );
}

function Groups({ groups, path, onNavigate, badges }: { groups: { title: string; items: NavItem[] }[]; path: string; onNavigate: () => void; badges: Record<string, number> }) {
  return groups.map((group, g) => (
    <div key={g}>
      {group.title && <p className="mb-1.5 px-3 text-xs font-semibold text-white/55">{group.title}</p>}
      <ul className="space-y-0.5">
        {group.items.map(({ href, label, icon: Icon }, i) => {
          const active = path === href || path.startsWith(`${href}/`);
          return (
            <li key={href} className="animate-reveal" style={{ animationDelay: `${(g * 4 + i) * 10}ms` }}>
              <Link href={href} onClick={onNavigate} onPointerEnter={() => warm(href)} onPointerDown={() => warm(href)} onFocus={() => warm(href)} aria-current={active ? "page" : undefined} className={cn("group flex min-h-10 items-center gap-3 rounded-2xl px-2.5 text-sm font-medium transition", active ? "bg-white/15 shadow-[inset_3px_0_0_0_var(--color-gold)] rtl:shadow-[inset_-3px_0_0_0_var(--color-gold)]" : "text-white/80 hover:bg-white/10 hover:text-white")}>
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-full transition", active ? "bg-gold text-navy-deep shadow-[0_0_18px_rgb(241_169_52/0.55)]" : "bg-white/10 group-hover:text-gold")}><Icon size={15} /></span>
                <span className="flex-1">{label}</span>
                {!!badges[href] && <span className="grid min-w-5 place-items-center rounded-full bg-gold px-1.5 text-xs font-bold text-navy-deep">{badges[href]}<span className="sr-only">{" "}{t("new")}</span></span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

const hasTabs = (me: Me) => me.user.role === "OWNER" || me.organizations.length > 1;
/** One tab per organization. Only the owner can add more. On a phone they share the width. */
function OrganizationTabs({ me, className }: { me: Me; className?: string }) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const isOwner = me.user.role === "OWNER";
  if (!hasTabs(me)) return null;
  return (
    <div className={cn("flex items-center gap-1.5 p-0.5 max-sm:gap-0.5", className)}>
      <div role="group" aria-label={t("Organization")} className="glass-inset flex min-w-0 rounded-full p-1 max-sm:flex-1">
        {me.organizations.map((org) => (
          <button
            key={org.membershipId} type="button" dir="auto" aria-pressed={org.isActive}
            onClick={() => !org.isActive && api("POST", "/organizations/switch", { membershipId: org.membershipId }).then(() => { toastAfterReload(t("You are now in {name}", { name: org.name })); openHome(); }, (e) => toast(errorText(e), true))}
            className={cn("min-h-9 min-w-0 max-w-48 truncate rounded-full px-4 text-sm font-semibold transition max-sm:flex-1 max-sm:px-3 lg:min-h-8", org.isActive ? "bg-navy text-silk shadow-md" : "text-muted hover:text-ink")}
          >{org.name}</button>
        ))}
      </div>
      {isOwner && <button type="button" onClick={() => setRenaming(true)} aria-label={t("Change the organization's name")} title={t("Change the organization's name")} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-gold-soft hover:text-ink"><Pencil size={16} /></button>}
      {isOwner && <button type="button" onClick={() => setAdding(true)} aria-label={t("Add organization")} className="grid size-9 shrink-0 place-items-center rounded-full text-brand hover:bg-gold-soft"><Plus size={18} /></button>}
      {renaming && (
        <Modal title={t("Change the organization's name")} onClose={() => setRenaming(false)}>
          <Form submitLabel={t("Save")} footer={<Button onClick={() => setRenaming(false)}>{t("Cancel")}</Button>} onSubmit={(values) => api("PUT", "/organizations/current/name", values).then(() => { toastAfterReload(t("The name is changed")); window.location.reload(); })}>
            <Field label={t("Name")} hint={isStore() ? t("The new name shows everywhere in the portal.") : t("The new name shows everywhere: for the team, for clients and on receipts.")}><Input name="name" remember="organization" required minLength={2} maxLength={100} autoFocus defaultValue={me.user.companyName} /></Field>
          </Form>
        </Modal>
      )}
      {adding && (
        <Modal title={t("Add organization")} onClose={() => setAdding(false)}>
          <Form submitLabel={t("Add organization")} onSubmit={(values) => api("POST", "/organizations", values).then(() => { toastAfterReload(t("Organization added")); openHome(); })}>
            <OrganizationFields />
            <p className="text-sm text-muted">{t("It starts empty, with its own records and staff. You will be switched to it.")}</p>
          </Form>
        </Modal>
      )}
    </div>
  );
}

/** Pages showing attendance refresh when someone clocks in or out. */
export const CLOCK_EVENT = "leisure:clock";

function ClockButton() {
  const { data, reload } = useApi<{ open: { clockInAt: string; inLocation: string | null } | null }>("/my/attendance", { every: 300, always: true });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const open = data?.open;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!data) return null;
  async function toggle() {
    setBusy(true);
    try {
      await api("POST", `/my/attendance/${open ? "clock-out" : "clock-in"}`, await currentPosition());
      toast(open ? t("Clocked out") : t("Clocked in"));
      window.dispatchEvent(new Event(CLOCK_EVENT));
    } catch (e) {
      toast(errorText(e), true);
    }
    reload();
    setNow(Date.now());
    setBusy(false);
  }
  const minutes = open ? Math.max(0, Math.floor((now - Date.parse(open.clockInAt)) / 60_000)) : 0;
  return (
    <Button data-tour="clock" className="max-sm:gap-1.5 max-sm:px-3" variant={open ? "dark" : "primary"} disabled={busy} onClick={toggle} title={open?.inLocation ? t("At {inLocation}", { inLocation: open.inLocation }) : undefined}>
      {open ? <span aria-hidden className="size-2 animate-pulse rounded-full bg-leaf" /> : <MapPin size={16} />}
      {busy ? t("Locating…") : open ? <>{t("Clock out")}<span className="font-normal tabular-nums text-silk/80 max-sm:hidden">{Math.floor(minutes / 60)}:{String(minutes % 60).padStart(2, "0")}</span></> : t("Clock in")}
    </Button>
  );
}

/** The owner's way to the QR code. Once the phone is linked it opens the chats. */
function WhatsAppButton({ path }: { path: string }) {
  const { data, reload } = useApi<{ linked: boolean }>("/whatsapp/link", { every: 0 });
  const here = path === "/whatsapp" || path.startsWith("/whatsapp/");
  usePolling(reload, here && !data?.linked ? 4 : 60, true);
  if (!data) return null;
  const label = data.linked ? t("WhatsApp is linked") : t("Link WhatsApp");
  return (
    <Link href="/whatsapp" onPointerEnter={() => warm("/whatsapp")} aria-label={label} title={label} aria-current={here ? "page" : undefined} className={buttonClass("green", "relative shrink-0 max-xl:size-10 max-xl:p-0!")}>
      <MessageCircle size={16} /><span className="max-xl:hidden">{data.linked ? "WhatsApp" : t("Link WhatsApp")}</span>
      {data.linked && <span aria-hidden className="size-2 rounded-full bg-leaf ring-2 ring-white max-xl:absolute max-xl:end-0.5 max-xl:top-0.5" />}
    </Link>
  );
}

function CheckInButton() {
  const [busy, setBusy] = useState(false);
  return (
    <Button data-tour="checkin" variant="primary" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const { location } = await api<{ location: string }>("POST", "/my/checkin", await currentPosition());
        toast(t("Checked in at {location}. Enjoy your workout!", { location }));
      } catch (e) {
        toast(errorText(e), true);
      }
      setBusy(false);
    }}><MapPin size={16} /> {busy ? t("Locating…") : t("Check in")}</Button>
  );
}

function ProfileMenu({ me, onTour }: { me: Me; onTour: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div ref={box} data-tour="account" className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button type="button" aria-expanded={open} aria-label={t("Your account")} onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full p-0.5 hover:bg-gold-soft sm:pe-2">
        <Avatar name={me.user.name} url={me.user.photoUrl} size="size-9" /><span className="max-w-32 truncate text-sm font-semibold max-md:hidden lg:max-xl:hidden">{me.user.name}</span><ChevronDown size={15} className="max-sm:hidden" />
      </button>
      {open && (
        <div className="absolute end-0 top-full mt-3 w-64 animate-pop rounded-3xl bg-silk p-2 shadow-2xl ring-1 ring-navy/10">
          <div className="flex items-center gap-3 p-3"><Avatar name={me.user.name} url={me.user.photoUrl} /><span className="min-w-0 text-sm"><span className="block truncate font-semibold">{me.user.name}</span><span className="block truncate text-muted"><bdi>{me.user.email}</bdi></span></span></div>
          <Link href="/settings" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-medium hover:bg-gold-soft"><Settings size={17} /> {t("Settings and picture")}</Link>
          <button type="button" onClick={() => { setOpen(false); onTour(); }} className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-sm font-medium hover:bg-gold-soft"><Compass size={17} /> {t("App tour")}</button>
          <label className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-medium hover:bg-gold-soft"><Languages size={17} /><span className="sr-only">{t("Language")}</span><LanguageSelect className="flex-1" /></label>
          <button type="button" onClick={() => api("POST", "/auth/logout").finally(openHome)} className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-sm font-medium text-red-700 hover:bg-red-50"><LogOut size={17} /> {t("Log out")}</button>
        </div>
      )}
    </div>
  );
}

export const LanguageSelect = ({ className }: { className?: string }) => (
  <select aria-label={t("Language")} value={language} onChange={(e) => setLanguage(e.target.value as Language)} className={cn("min-h-10 bg-transparent font-semibold outline-none max-sm:text-base", className)}>
    {Object.entries(languages).map(([key, name]) => <option key={key} value={key} lang={key}>{name}</option>)}
  </select>
);

export type Organization = { kind: BusinessKind; name: string; nameAr: string | null; industry: string | null; phone: string | null; phone2: string | null; address: string | null; receiptNote: string | null; country: string; trn: string | null };

export function OrganizationFields({ value }: { value?: Organization }) {
  const [kind, setKind] = useState<BusinessKind>(value?.kind ?? "GYM");
  const isGym = kind === "GYM";
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field className="sm:col-span-2" label={t("What is it?")} hint={isGym ? t("Clients, subscriptions, check-ins, classes and payments.") : t("Products with SKU and quantity, stock and sales.")}><Select name="kind" value={kind} onChange={(e) => setKind(e.target.value as BusinessKind)}>{Object.entries(businessKinds).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</Select></Field>
      <Field label={t("Name")}><Input name="name" remember="organization" required minLength={2} maxLength={100} defaultValue={value?.name} /></Field>
      {isGym && <Field label={t("Name in Arabic")} hint={t("Optional. Shown on receipts under the name.")}><Input name="nameAr" dir="rtl" lang="ar" maxLength={150} defaultValue={value?.nameAr ?? ""} /></Field>}
      <Field label={t("Type of business")}><Input name="industry" maxLength={60} placeholder={isGym ? "e.g. Gym" : "e.g. Export leftover clothes"} defaultValue={value?.industry ?? ""} /></Field>
      <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={value?.phone ?? ""} /></Field>
      <Field label={t("Second phone")}><Input name="phone2" type="tel" maxLength={30} defaultValue={value?.phone2 ?? ""} /></Field>
      <Field label={t("Address")}><Input name="address" maxLength={300} defaultValue={value?.address ?? ""} /></Field>
      <Field label={t("Country and currency")}><Select name="country" defaultValue={value?.country ?? "AE"}>{Object.entries(countries).map(([key, c]) => <option key={key} value={key}>{t(c.label)}</option>)}</Select></Field>
      {(isGym || value?.trn) && <Field label={t("UAE tax number (TRN)")} hint={t("Only if VAT-registered. Receipts then show the 5% VAT inside the price.")}><Input name="trn" remember={false} inputMode="numeric" pattern="[0-9]{15}" title="15 digits" maxLength={15} defaultValue={value?.trn ?? ""} /></Field>}
      {isGym && <Field className="sm:col-span-2" label={t("Note on receipts")} hint={t("Printed at the bottom of every receipt, for example that payments are not refundable.")}><Textarea name="receiptNote" dir="auto" rows={2} maxLength={300} defaultValue={value?.receiptNote ?? ""} /></Field>}
    </div>
  );
}
