import { useState, type ReactNode } from "react";
import { Building2, Check, ChevronsUpDown, IdCard, LayoutDashboard, LogOut, Menu, Plus, Settings, Tags, Users } from "lucide-react";
import { api, errorText } from "../api";
import { Link, usePath } from "../router";
import type { Me } from "../types";
import { cn, Field, Form, Input, Modal, thumbnail } from "./ui";

const ownerNav = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/plans", label: "Membership plans", icon: Tags },
  { href: "/settings", label: "Settings", icon: Settings },
];
const clientNav = [
  { href: "/membership", label: "My membership", icon: IdCard },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Full reload: every screen starts clean in the newly active organization. */
const openHome = () => window.location.assign("/");

export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const path = usePath();
  const [menu, setMenu] = useState(false);
  const nav = me.user.role === "OWNER" ? ownerNav : clientNav;

  return (
    <div className="min-h-dvh lg:pl-64">
      <header className="flex items-center gap-3 bg-side px-4 py-3 text-white lg:hidden">
        <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" className="grid size-10 place-items-center rounded-lg hover:bg-white/10"><Menu size={20} /></button>
        <span className="truncate font-semibold">{me.user.companyName}</span>
      </header>
      {menu && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setMenu(false)} />}

      <aside className={cn("fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-side p-4 text-white transition-transform lg:visible lg:translate-x-0", !menu && "invisible -translate-x-full")}>
        <div className="flex items-center gap-2.5 px-2 pb-5 pt-1 text-lg font-bold">
          <img src="/favicon.svg" alt="" className="size-8" /> Leisure CRM
        </div>
        <OrganizationSwitcher me={me} />
        <nav className="mt-5 flex-1 space-y-1 overflow-y-auto">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <Link key={href} href={href} onClick={() => setMenu(false)} aria-current={active ? "page" : undefined} className={cn("flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium", active ? "bg-brand text-white" : "text-white/75 hover:bg-white/10 hover:text-white")}>
                <Icon size={18} /> {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/15 pt-3">
          <div className="px-3 pb-2 text-sm">
            <div className="truncate font-medium">{me.user.name}</div>
            <div className="truncate text-white/60">{me.user.email}</div>
          </div>
          <button type="button" onClick={() => api("POST", "/auth/logout").finally(openHome)} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-white/75 hover:bg-white/10 hover:text-white"><LogOut size={18} /> Log out</button>
        </div>
      </aside>
      <main className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  );
}

function OrganizationSwitcher({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const isOwner = me.user.role === "OWNER";
  const canOpen = isOwner || me.organizations.length > 1;

  const label = (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/10">{me.user.logoUrl ? <img src={thumbnail(me.user.logoUrl, "fit")} alt="" className="size-9 rounded-lg bg-white object-contain" /> : <Building2 size={17} />}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-xs text-white/60">Organization</span>
        <span className="block truncate text-sm font-semibold">{me.user.companyName}</span>
      </span>
    </>
  );
  if (!canOpen) return <div className="flex items-center gap-3 rounded-lg border border-white/15 p-2.5">{label}</div>;

  return (
    <div className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 rounded-lg border border-white/15 p-2.5 hover:bg-white/10">
        {label}
        <ChevronsUpDown size={16} className="shrink-0 text-white/60" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 top-full z-20 mt-1.5 rounded-lg bg-white p-1.5 text-ink shadow-xl">
            {me.organizations.map((org) => (
              <button
                key={org.membershipId}
                type="button"
                disabled={org.isActive}
                onClick={() => api("POST", "/organizations/switch", { membershipId: org.membershipId }).then(openHome, (e) => setError(errorText(e)))}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 text-left text-sm enabled:hover:bg-canvas"
              >
                <span className="min-w-0"><span className="block truncate font-medium">{org.name}</span>{org.industry && <span className="block truncate text-xs text-muted">{org.industry}</span>}</span>
                {org.isActive && <Check size={16} className="shrink-0 text-brand" />}
              </button>
            ))}
            {error && <p role="alert" className="px-3 py-2 text-sm text-red-700">{error}</p>}
            {isOwner && (
              <button type="button" onClick={() => { setOpen(false); setAdding(true); }} className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-md border-t border-line px-3 text-sm font-semibold text-brand hover:bg-canvas"><Plus size={16} /> Add organization</button>
            )}
          </div>
        </>
      )}
      {adding && (
        <Modal title="Add organization" onClose={() => setAdding(false)}>
          <Form submitLabel="Add organization" onSubmit={(values) => api("POST", "/organizations", values).then(openHome)}>
            <OrganizationFields />
            <p className="text-sm text-muted">It starts empty, with its own clients and plans. You will be switched to it.</p>
          </Form>
        </Modal>
      )}
    </div>
  );
}

export function OrganizationFields({ value }: { value?: { name: string; industry: string | null; phone: string | null; address: string | null } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name"><Input name="name" required minLength={2} maxLength={100} defaultValue={value?.name} /></Field>
      <Field label="Type of business"><Input name="industry" maxLength={60} placeholder="e.g. Gym" defaultValue={value?.industry ?? ""} /></Field>
      <Field label="Phone"><Input name="phone" type="tel" maxLength={30} defaultValue={value?.phone ?? ""} /></Field>
      <Field label="Address"><Input name="address" maxLength={300} defaultValue={value?.address ?? ""} /></Field>
    </div>
  );
}
