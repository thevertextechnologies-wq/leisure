import { useState } from "react";
import { BarChart3, Blocks, Building2, CalendarDays, Camera, Check, Clock, CreditCard, Dumbbell, KanbanSquare, KeyRound, Languages, MapPin, Megaphone, MessagesSquare, MonitorSmartphone, ScanLine, ShieldCheck, Sparkles, TicketCheck, UserCog, UserRound } from "lucide-react";
import { renderSVG } from "uqr";
import { appName, modulesFor } from "../../../shared/config";
import { api, errorText, useApi } from "../api";
import { isStore, roleName } from "../business";
import { type Language, language, languages, setLanguage, t, tServer } from "../i18n";
import { LocationsCard } from "../components/locations";
import { Backdrop, LanguageSelect, OrganizationFields, type Organization } from "../components/Shell";
import { ImageUpload } from "../components/uploads";
import { Alert, Avatar, Badge, Brand, Button, Card, cn, dateTime, Empty, Field, Form, IconBox, Input, Loading, Modal, PasswordInput, toast } from "../components/ui";
import { Link } from "../router";
import type { Me } from "../types";

const highlights = [t("Clients and memberships"), t("Classes and training"), t("Payments and receipts"), t("Team boards and chat"), t("Attendance by location"), t("Tickets and reports")];

function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Backdrop />
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[2rem] shadow-[0_40px_90px_-30px_rgb(26_31_41/0.6)] max-lg:max-w-md lg:grid-cols-[1.1fr_1fr]">
        <section className="dark-panel relative flex-col justify-between gap-12 overflow-hidden p-10 max-lg:hidden lg:flex">
          <div aria-hidden className="absolute -right-24 -top-24 size-96 animate-float rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.4),transparent_65%)]" />
          <div aria-hidden className="absolute -bottom-32 -left-20 size-96 animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.4),transparent_65%)] [animation-delay:-6s]" />
          <Brand className="relative" />
          <div className="relative">
            <p className="text-5xl font-bold leading-[1.05] tracking-tight">{t("Every client. Every branch.")}{" "}<span className="text-gold">{t("One place.")}</span></p>
            <ul className="mt-9 grid grid-cols-2 gap-2 text-sm text-silk/85">{highlights.map((h, i) => <li key={h} className="flex animate-reveal items-center gap-2 rounded-xl bg-white/10 px-3 py-2.5" style={{ animationDelay: `${250 + i * 70}ms` }}><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-gold" />{h}</li>)}</ul>
          </div>
          <span />
        </section>
        <section className="animate-reveal bg-silk p-7 sm:p-10 lg:py-16">
          <Brand light className="mb-8 lg:hidden" />
          <label className="mb-6 flex w-fit items-center gap-2 rounded-full bg-navy/5 px-4 text-sm"><Languages size={16} aria-hidden /><LanguageSelect /></label>
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mb-7 mt-1.5 text-sm text-muted">{subtitle}</p>
          {children}
        </section>
      </div>
    </main>
  );
}

export function LoginPage({ onDone }: { onDone: () => void }) {
  const [first, setFirst] = useState<Record<string, string> | null>(null);
  const signIn = async (values: Record<string, string>) => {
    const { needsCode } = await api<{ needsCode?: boolean }>("POST", "/auth/login", values);
    if (needsCode) setFirst(values);
    else onDone();
  };
  if (first) {
    return (
      <AuthCard key="code" title={t("Enter your code")} subtitle={t("Open your authenticator app and type the 6 digits for {name}.", { name: appName })}>
        <Form submitLabel={t("Sign in")} onSubmit={({ code }) => signIn({ ...first, code })} footer={<Button onClick={() => setFirst(null)}>{t("Back")}</Button>}>
          <Field label={t("Code")} hint={t("Lost your phone? Type one of your recovery codes instead.")}><Input name="code" required autoFocus autoComplete="one-time-code" maxLength={20} dir="ltr" className="text-center text-lg font-semibold tracking-widest" /></Field>
        </Form>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("Sign in")} subtitle={t("Use the email and password you were given.")}>
      <Form submitLabel={t("Sign in")} onSubmit={signIn}>
        <Field label={t("Email")}><Input name="email" type="email" autoComplete="username" required autoFocus /></Field>
        <Field label={t("Password")}><PasswordInput name="password" autoComplete="current-password" required /></Field>
        <p className="text-sm text-muted">{t("Forgot your password? Ask the front desk to set a new one.")}</p>
      </Form>
    </AuthCard>
  );
}

function PasswordForm({ isOwner, onDone }: { isOwner: boolean; onDone: () => void }) {
  return (
    <Form
      submitLabel={t("Change password")}
      done={t("Password changed")}
      onSubmit={async ({ currentPassword, newPassword, repeat }) => {
        if (newPassword !== repeat) throw new Error(t("The new passwords don't match"));
        await api("POST", "/auth/change-password", { currentPassword, newPassword });
        onDone();
      }}
    >
      <Field label={t("Current password")}><PasswordInput name="currentPassword" autoComplete="current-password" required /></Field>
      <Field label={t("New password")} hint={t("At least {n} characters, with a letter and a number.", { n: isOwner ? 12 : 8 })}><PasswordInput name="newPassword" autoComplete="new-password" required minLength={isOwner ? 12 : 8} /></Field>
      <Field label={t("Repeat new password")}><PasswordInput name="repeat" autoComplete="new-password" required /></Field>
    </Form>
  );
}

export function FirstPasswordPage({ me, onDone }: { me: Me; onDone: () => void }) {
  return (
    <AuthCard title={t("Choose your password")} subtitle={t("Welcome, {name}. Replace the password you were given with your own.", { name: me.user.name })}>
      <PasswordForm isOwner={me.user.role === "OWNER"} onDone={onDone} />
    </AuthCard>
  );
}

type Section = { key: string; label: string; hint: string; icon: typeof MapPin; owner?: boolean };
const sections: Section[] = [
  { key: "location", label: t("Office location"), hint: t("Where attendance works"), icon: MapPin, owner: true },
  { key: "profile", label: t("Your profile"), hint: t("Picture, name and language"), icon: UserRound },
  { key: "organization", label: t("Organization"), hint: t("Logo, phone and tax number"), icon: Building2, owner: true },
  { key: "modules", label: t("Modules"), hint: t("Switch parts on or off"), icon: Blocks, owner: true },
  { key: "security", label: t("Security"), hint: t("Password, two-step and devices"), icon: ShieldCheck },
];

/** One topic at a time: `section` comes from the address, /settings/security. */
export function SettingsPage({ me, section, onChanged }: { me: Me; section?: string; onChanged: () => void }) {
  const isOwner = me.user.role === "OWNER";
  const shown = sections.filter((s) => isOwner || !s.owner);
  const current = shown.find((s) => s.key === section) ?? shown[0];
  const { data: twoStep } = useApi<TwoStep>("/auth/two-step");
  return (
    <>
      <section className="dark-panel relative mb-5 animate-reveal overflow-hidden rounded-3xl p-4 sm:p-8">
        <div aria-hidden className="absolute -right-16 -top-24 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.42),transparent_65%)]" />
        <div aria-hidden className="absolute -bottom-32 right-40 size-72 animate-float rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.38),transparent_65%)] [animation-delay:-6s]" />
        <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4">
          <span className="rounded-full bg-gradient-to-br from-gold to-brand p-1"><Avatar name={me.user.name} url={me.user.photoUrl} size="size-14 sm:size-20" /></span>
          <div className="min-w-0 flex-1 basis-40 sm:basis-52">
            <h1 className="break-words text-xl font-bold tracking-tight sm:text-3xl">{me.user.name}</h1>
            <p className="truncate text-sm text-silk/75"><bdi>{me.user.email}</bdi></p>
            <p className="mt-2 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-gold px-3 py-1 text-navy-deep">{roleName(me.user.role)}</span><span className="rounded-full bg-white/10 px-3 py-1">{me.user.companyName}</span></p>
          </div>
          {twoStep && (
            <Link href="/settings/security" className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm transition hover:bg-white/10 max-sm:w-full max-sm:py-2">
              <ShieldCheck size={20} className={twoStep.on ? "text-leaf" : "text-gold"} /><span><span className="block text-xs text-silk/70">{t("Two-step sign-in")}</span><b>{twoStep.on ? t("On") : t("Off, turn it on")}</b></span>
            </Link>
          )}
        </div>
      </section>

      <div data-tour="settings" className="space-y-5">
        <nav aria-label={t("Settings")} className={cn("glass grid grid-cols-2 gap-1.5 rounded-3xl p-2", isOwner && "lg:grid-cols-5")}>
          {shown.map(({ key, label, hint, icon: Icon }) => (
            <Link key={key} href={`/settings/${key}`} aria-current={key === current.key ? "page" : undefined} className={cn("flex min-h-14 items-center gap-3 rounded-2xl p-2.5 text-sm transition", isOwner && "max-lg:last:col-span-2", key === current.key ? "bg-navy text-silk shadow-md" : "hover:bg-gold-soft")}>
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", key === current.key ? "bg-gold text-navy-deep" : "bg-navy/5 text-muted")}><Icon size={17} /></span>
              <span className="min-w-0"><span className="block font-semibold leading-tight">{label}</span><span className={cn("block truncate text-xs max-lg:hidden", key === current.key ? "text-silk/70" : "text-muted")}>{hint}</span></span>
            </Link>
          ))}
        </nav>
        <div key={current.key} className="grid min-w-0 gap-5 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
          {current.key === "location" && <LocationsCard />}
          {current.key === "profile" && (
            <>
              {me.uploads && <Card title={t("Your picture")} icon={<Camera size={16} />}><ImageUpload label="photo" name={me.user.name} url={me.user.photoUrl} path="/auth/photo" onChanged={onChanged} /></Card>}
              <LanguageCard />
              {isOwner && <AccountCard me={me} onChanged={onChanged} />}
            </>
          )}
          {current.key === "organization" && <OrganizationCard me={me} onChanged={onChanged} />}
          {current.key === "modules" && <ModulesCard me={me} onChanged={onChanged} />}
          {current.key === "security" && <><PasswordCard isOwner={isOwner} /><div className="grid gap-5 lg:grid-rows-[auto_1fr]"><TwoStepCard /><DevicesCard me={me} /></div></>}
        </div>
      </div>
    </>
  );
}

function LanguageCard() {
  return (
    <Card title={t("Language")} icon={<Languages size={16} />} tone="dark">
      <div role="group" aria-label={t("Language")} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries(languages).map(([key, name]) => (
          <button key={key} type="button" lang={key} aria-pressed={key === language} onClick={() => setLanguage(key as Language)} className={cn("flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-semibold transition", key === language ? "border-navy bg-navy text-silk" : "border-navy/15 bg-silk hover:border-gold hover:bg-gold-soft")}>{key === language && <Check size={15} />}{name}</button>
        ))}
      </div>
    </Card>
  );
}

function PasswordCard({ isOwner }: { isOwner: boolean }) {
  const [changes, setChanges] = useState(0);
  return (
    <Card title={t("Change password")} icon={<KeyRound size={16} />} tone="dark">
      <PasswordForm key={changes} isOwner={isOwner} onDone={() => setChanges(changes + 1)} />
      {changes > 0 && <p role="status" className="mt-3 text-sm text-leaf-dark">{t("Password changed. Other devices were signed out.")}</p>}
    </Card>
  );
}

type TwoStep = { on: boolean; recoveryCodesLeft: number };
type Setup = { secret: string; uri: string };

/** A code from the phone besides the password: a stolen password alone then opens nothing. */
function TwoStepCard() {
  const { data, error, reload } = useApi<TwoStep>("/auth/two-step");
  const [open, setOpen] = useState<"on" | "off" | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => { setOpen(null); setSetup(null); setCodes(null); reload(); };
  const askPassword = <Field label={t("Current password")} hint={t("To confirm it's you.")}><PasswordInput name="password" autoComplete="current-password" required /></Field>;
  return (
    <Card title={t("Two-step sign-in")} icon={<ShieldCheck size={16} />} tone="green" action={data && <Badge tone={data.on ? "green" : "grey"}>{data.on ? t("On") : t("Off")}</Badge>}>
      {!data ? <Loading error={error} /> : (
        <>
          <p className="text-sm text-muted">{data.on ? t("Signing in needs your password and a code from your phone. Recovery codes left: {n}.", { n: data.recoveryCodesLeft }) : t("Protect your account with a code from an app such as Google Authenticator. Nobody gets in with only your password.")}</p>
          <Button className="mt-4" variant={data.on ? "plain" : "primary"} onClick={() => setOpen(data.on ? "off" : "on")}>{data.on ? t("Turn off") : t("Turn on")}</Button>
        </>
      )}
      {open === "off" && (
        <Modal title={t("Turn off two-step sign-in")} onClose={close}>
          <Form submitLabel={t("Turn off")} done={t("Two-step sign-in is off")} footer={<Button onClick={close}>{t("Cancel")}</Button>} onSubmit={(values) => api("POST", "/auth/two-step/off", values).then(close)}>{askPassword}</Form>
        </Modal>
      )}
      {open === "on" && (
        <Modal title={t("Two-step sign-in")} onClose={close}>
          {codes ? (
            <>
              <p className="text-sm">{t("It is on. Save these recovery codes somewhere safe, not on your phone. Each one signs you in once if you lose your phone. They are not shown again.")}</p>
              <pre dir="ltr" className="my-4 grid grid-cols-2 gap-2 rounded-2xl bg-canvas p-4 text-center font-mono text-sm">{codes.map((code) => <span key={code}>{code}</span>)}</pre>
              <div className="flex justify-end gap-2"><Button onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => toast(t("Copied")), () => {})}>{t("Copy")}</Button><Button variant="primary" onClick={close}>{t("I saved them")}</Button></div>
            </>
          ) : setup ? (
            <Form key="code" submitLabel={t("Turn on")} done={t("Two-step sign-in is on")} footer={<Button onClick={close}>{t("Cancel")}</Button>} onSubmit={(values) => api<{ recoveryCodes: string[] }>("PUT", "/auth/two-step", values).then((r) => setCodes(r.recoveryCodes))}>
              <p className="text-sm">{t("Scan this with your authenticator app, then type the 6 digits it shows.")}</p>
              <img alt={t("QR code for your authenticator app")} src={`data:image/svg+xml,${encodeURIComponent(renderSVG(setup.uri))}`} className="mx-auto size-52" />
              <p className="text-center text-xs text-muted">{t("Can't scan? Type this key into the app:")}<bdi dir="ltr" className="mt-1 block break-all font-mono text-sm text-ink">{setup.secret.match(/.{4}/g)!.join(" ")}</bdi></p>
              <Field label={t("Code")}><Input name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} dir="ltr" className="text-center text-lg font-semibold" /></Field>
            </Form>
          ) : (
            <Form key="password" submitLabel={t("Continue")} footer={<Button onClick={close}>{t("Cancel")}</Button>} onSubmit={(values) => api<Setup>("POST", "/auth/two-step", values).then(setSetup)}>{askPassword}</Form>
          )}
        </Modal>
      )}
    </Card>
  );
}

function DevicesCard({ me }: { me: Me }) {
  const { data, error, reload } = useApi<{ device: string | null; createdAt: string; current: boolean }[]>("/auth/devices");
  return (
    <Card title={t("Signed-in devices")} icon={<MonitorSmartphone size={16} />} tone="gold" action={data && data.length > 1 && <Button variant="danger" onClick={() => api("DELETE", "/auth/devices").then(() => { toast(t("Other devices are signed out")); reload(); }, (e) => toast(errorText(e), true))}>{t("Sign out the others")}</Button>}>
      {!data ? <Loading error={error} /> : !data.length ? <Empty>{t("No devices.")}</Empty> : (
        <ul className="divide-y divide-line">{data.map((d, i) => <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span><span className="block font-semibold">{(d.device && tServer(d.device)) ?? t("Unknown device")}</span><span className="text-muted">{t("Signed in {createdAt}", { createdAt: dateTime(d.createdAt, me.user.timezone) })}</span></span>{d.current && <Badge tone="green">{t("This device")}</Badge>}</li>)}</ul>
      )}
      <p className="mt-3 text-sm text-muted">{t("Something you don't recognize? Sign out the others and change your password.")}</p>
    </Card>
  );
}

const moduleIcons: Record<ReturnType<typeof modulesFor>[number]["key"], typeof MapPin> = { payments: CreditCard, checkins: ScanLine, attendance: Clock, classes: CalendarDays, training: Dumbbell, staff: UserCog, announcements: Megaphone, tickets: TicketCheck, tasks: KanbanSquare, chat: MessagesSquare, reports: BarChart3, assistant: Sparkles };

function ModulesCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = modulesFor(me.user.kind);
  async function toggle(key: string, on: boolean) {
    setBusy(true);
    setError("");
    const disabled = list.map((m) => m.key).filter((k) => (k === key ? !on : !me.user.modules.includes(k)));
    await api("PUT", "/organizations/current/modules", { disabled }).then(() => { toast(on ? t("Module switched on") : t("Module switched off")); onChanged(); }, (e) => setError(errorText(e)));
    setBusy(false);
  }
  return (
    <Card title={t("Modules for {companyName}", { companyName: me.user.companyName })} icon={<Blocks size={16} />} tone="dark">
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {list.map((m) => {
          const Icon = moduleIcons[m.key];
          const on = me.user.modules.includes(m.key);
          return (
            <li key={m.key} className="flex sm:odd:last:col-span-2">
              <label className={cn("flex w-full cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-sm transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand", on ? "border-gold/50 bg-gold-soft/50" : "border-line bg-silk text-muted")}>
                <IconBox tone={on ? "gold" : "grey"}><Icon size={17} /></IconBox>
                <span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{t(m.label)}</span><span className="mt-0.5 block text-xs text-muted">{t(isStore() && "storeDescription" in m ? m.storeDescription : m.description)}</span></span>
                <input type="checkbox" role="switch" className="peer sr-only" disabled={busy} checked={on} onChange={(e) => toggle(m.key, e.target.checked)} />
                <span aria-hidden className={cn("flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition", on ? "justify-end bg-leaf-dark" : "justify-start bg-navy/20")}><span className="size-5 rounded-full bg-white shadow" /></span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <Alert>{error}</Alert>}
      <p className="mt-3 text-sm text-muted">{t("Turning a module off hides it. Its data is kept.")}</p>
    </Card>
  );
}

function AccountCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [saves, setSaves] = useState(0);
  return (
    <Card title={t("Your account")} icon={<UserRound size={16} />} tone="red">
      <Form key={saves} done={t("Saved")} submitLabel={t("Save account")} onSubmit={async (values) => { await api("PUT", "/auth/account", values); setSaves(saves + 1); onChanged(); }}>
        <Field label={t("Your name")}><Input name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={me.user.name} /></Field>
        <Field label={t("Sign-in email")}><Input name="email" type="email" required autoComplete="email" defaultValue={me.user.email} /></Field>
        <Field label={t("Current password")} hint={t("To confirm it's you.")}><PasswordInput name="currentPassword" autoComplete="current-password" required /></Field>
      </Form>
      {saves > 0 && <p role="status" className="mt-3 text-sm text-leaf-dark">{t("Saved. Next time, sign in with {email}.", { email: me.user.email })}</p>}
    </Card>
  );
}

function OrganizationCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const { data, error } = useApi<Organization>("/organizations/current", { fresh: true });
  const [saved, setSaved] = useState(false);
  return (
    <Card title={t("Organization details")} icon={<Building2 size={16} />} tone="dark">
      {me.uploads && <div className="mb-5"><ImageUpload label="logo" name={me.user.companyName} url={me.user.logoUrl} fit="fit" path="/organizations/current/logo" onChanged={onChanged} /></div>}
      {!data ? <Loading error={error} /> : (
        <Form submitLabel={t("Save")} done={t("Saved")} onSubmit={async (values) => { setSaved(false); await api("PUT", "/organizations/current", values); setSaved(true); onChanged(); }}>
          <OrganizationFields value={data} />
          {!isStore() && <p className="text-sm text-muted">{t("Clients see the phone and address in their portal.")}</p>}
          {saved && <p role="status" className="text-sm text-leaf-dark">{t("Saved.")}</p>}
        </Form>
      )}
    </Card>
  );
}
