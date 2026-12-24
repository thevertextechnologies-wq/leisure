import { useState } from "react";
import { Blocks, Building2, Camera, KeyRound, Languages, MonitorSmartphone, ShieldCheck, UserRound } from "lucide-react";
import { renderSVG } from "uqr";
import { moduleList } from "../../../shared/config";
import { api, errorText, useApi } from "../api";
import { t, tServer } from "../i18n";
import { LocationsCard } from "../components/locations";
import { Backdrop, LanguageSelect, OrganizationFields } from "../components/Shell";
import { ImageUpload } from "../components/uploads";
import { Alert, Badge, Button, Card, dateTime, Empty, Field, Form, Input, Loading, Modal, PageHeader, PasswordInput, toast } from "../components/ui";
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
          <div className="relative flex items-center gap-2.5 text-lg font-bold"><img src="/favicon.svg" alt="" className="size-10" /> {t("Leisure CRM")}</div>
          <div className="relative">
            <p className="text-5xl font-bold leading-[1.05] tracking-tight">{t("Every client. Every branch.")}{" "}<span className="text-gold">{t("One place.")}</span></p>
            <ul className="mt-9 grid grid-cols-2 gap-2 text-sm text-silk/85">{highlights.map((h, i) => <li key={h} className="flex animate-reveal items-center gap-2 rounded-xl bg-white/10 px-3 py-2.5" style={{ animationDelay: `${250 + i * 70}ms` }}><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-gold" />{h}</li>)}</ul>
          </div>
          <span />
        </section>
        <section className="animate-reveal bg-silk p-7 sm:p-10 lg:py-16">
          <div className="mb-8 flex items-center gap-2.5 text-lg font-bold lg:hidden"><img src="/favicon.svg" alt="" className="size-9" /> {t("Leisure CRM")}</div>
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
      <AuthCard key="code" title={t("Enter your code")} subtitle={t("Open your authenticator app and type the 6 digits for Leisure CRM.")}>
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

export function SettingsPage({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [changes, setChanges] = useState(0);
  return (
    <>
      <PageHeader title={t("Settings")} />
      <div className="grid gap-5 lg:grid-cols-2">
        {me.uploads && <Card title={t("Your picture")} icon={<Camera size={16} />} className="self-start"><ImageUpload label="photo" name={me.user.name} url={me.user.photoUrl} path="/auth/photo" onChanged={onChanged} /></Card>}
        {me.user.role === "OWNER" && <LocationsCard />}
        {me.user.role === "OWNER" && <OrganizationCard me={me} onChanged={onChanged} />}
        {me.user.role === "OWNER" && <AccountCard me={me} onChanged={onChanged} />}
        {me.user.role === "OWNER" && <ModulesCard me={me} onChanged={onChanged} />}
        <Card title={t("Change password")} icon={<KeyRound size={16} />} tone="red" className="self-start">
          <PasswordForm key={changes} isOwner={me.user.role === "OWNER"} onDone={() => setChanges(changes + 1)} />
          {changes > 0 && <p role="status" className="mt-3 text-sm text-leaf-dark">{t("Password changed. Other devices were signed out.")}</p>}
        </Card>
        <Card title={t("Language")} icon={<Languages size={16} />} tone="blue" className="self-start"><LanguageSelect className="w-full rounded-2xl border border-navy/20 bg-silk px-4 text-sm" /></Card>
        <TwoStepCard />
        <DevicesCard me={me} />
      </div>
    </>
  );
}

type Setup = { secret: string; uri: string };

/** A code from the phone besides the password: a stolen password alone then opens nothing. */
function TwoStepCard() {
  const { data, error, reload } = useApi<{ on: boolean; recoveryCodesLeft: number }>("/auth/two-step");
  const [open, setOpen] = useState<"on" | "off" | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => { setOpen(null); setSetup(null); setCodes(null); reload(); };
  const askPassword = <Field label={t("Current password")} hint={t("To confirm it's you.")}><PasswordInput name="password" autoComplete="current-password" required /></Field>;
  return (
    <Card title={t("Two-step sign-in")} icon={<ShieldCheck size={16} />} tone="green" className="self-start" action={data && <Badge tone={data.on ? "green" : "grey"}>{data.on ? t("On") : t("Off")}</Badge>}>
      {!data ? <Loading error={error} /> : (
        <>
          <p className="text-sm text-muted">{data.on ? t("Signing in needs your password and a code from your phone. Recovery codes left: {n}.", { n: data.recoveryCodesLeft }) : t("Protect your account with a code from an app such as Google Authenticator. Nobody gets in with only your password.")}</p>
          <Button className="mt-4" variant={data.on ? "plain" : "primary"} onClick={() => setOpen(data.on ? "off" : "on")}>{data.on ? t("Turn off") : t("Turn on")}</Button>
        </>
      )}
      {open === "off" && (
        <Modal title={t("Turn off two-step sign-in")} onClose={close}>
          <Form submitLabel={t("Turn off")} footer={<Button onClick={close}>{t("Cancel")}</Button>} onSubmit={(values) => api("POST", "/auth/two-step/off", values).then(close)}>{askPassword}</Form>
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
            <Form key="code" submitLabel={t("Turn on")} footer={<Button onClick={close}>{t("Cancel")}</Button>} onSubmit={(values) => api<{ recoveryCodes: string[] }>("PUT", "/auth/two-step", values).then((r) => setCodes(r.recoveryCodes))}>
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
    <Card title={t("Signed-in devices")} icon={<MonitorSmartphone size={16} />} tone="blue" className="self-start" action={data && data.length > 1 && <Button variant="danger" onClick={() => api("DELETE", "/auth/devices").then(() => { toast(t("Other devices are signed out")); reload(); }, (e) => toast(errorText(e), true))}>{t("Sign out the others")}</Button>}>
      {!data ? <Loading error={error} /> : !data.length ? <Empty>{t("No devices.")}</Empty> : (
        <ul className="divide-y divide-line">{data.map((d, i) => <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm"><span><span className="block font-semibold">{(d.device && tServer(d.device)) ?? t("Unknown device")}</span><span className="text-muted">{t("Signed in {createdAt}", { createdAt: dateTime(d.createdAt, me.user.timezone) })}</span></span>{d.current && <Badge tone="green">{t("This device")}</Badge>}</li>)}</ul>
      )}
      <p className="mt-3 text-sm text-muted">{t("Something you don't recognize? Sign out the others and change your password.")}</p>
    </Card>
  );
}

function ModulesCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle(key: string, on: boolean) {
    setBusy(true);
    setError("");
    const disabled = moduleList.map((m) => m.key).filter((k) => (k === key ? !on : !me.user.modules.includes(k)));
    await api("PUT", "/organizations/current/modules", { disabled }).then(onChanged, (e) => setError(errorText(e)));
    setBusy(false);
  }
  return (
    <Card title={t("Modules for {companyName}", { companyName: me.user.companyName })} icon={<Blocks size={16} />} className="self-start">
      <ul className="space-y-1">
        {moduleList.map((m) => (
          <li key={m.key}>
            <label className="flex min-h-11 items-start gap-3 py-1.5 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand" disabled={busy} checked={me.user.modules.includes(m.key)} onChange={(e) => toggle(m.key, e.target.checked)} />
              <span><span className="block font-medium">{t(m.label)}</span><span className="block text-muted">{t(m.description)}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {error && <Alert>{error}</Alert>}
      <p className="mt-3 text-sm text-muted">{t("Turning a module off hides it. Its data is kept.")}</p>
    </Card>
  );
}

function AccountCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [saves, setSaves] = useState(0);
  return (
    <Card title={t("Your account")} icon={<UserRound size={16} />} tone="green" className="self-start">
      <Form key={saves} submitLabel={t("Save account")} onSubmit={async (values) => { await api("PUT", "/auth/account", values); setSaves(saves + 1); onChanged(); }}>
        <Field label={t("Your name")}><Input name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={me.user.name} /></Field>
        <Field label={t("Sign-in email")}><Input name="email" type="email" required autoComplete="email" defaultValue={me.user.email} /></Field>
        <Field label={t("Current password")} hint={t("To confirm it's you.")}><PasswordInput name="currentPassword" autoComplete="current-password" required /></Field>
      </Form>
      {saves > 0 && <p role="status" className="mt-3 text-sm text-leaf-dark">{t("Saved. Next time, sign in with {email}.", { email: me.user.email })}</p>}
    </Card>
  );
}

function OrganizationCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const { data, error } = useApi<{ name: string; industry: string | null; phone: string | null; address: string | null; country: string; trn: string | null }>("/organizations/current", { fresh: true });
  const [saved, setSaved] = useState(false);
  return (
    <Card title={t("Organization details")} icon={<Building2 size={16} />} tone="blue" className="self-start">
      {me.uploads && <div className="mb-5"><ImageUpload label="logo" name={me.user.companyName} url={me.user.logoUrl} fit="fit" path="/organizations/current/logo" onChanged={onChanged} /></div>}
      {!data ? <Loading error={error} /> : (
        <Form submitLabel={t("Save")} onSubmit={async (values) => { setSaved(false); await api("PUT", "/organizations/current", values); setSaved(true); onChanged(); }}>
          <OrganizationFields value={data} />
          <p className="text-sm text-muted">{t("Clients see the phone and address in their portal.")}</p>
          {saved && <p role="status" className="text-sm text-leaf-dark">{t("Saved.")}</p>}
        </Form>
      )}
    </Card>
  );
}
