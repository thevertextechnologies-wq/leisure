import { useState } from "react";
import { api, useApi } from "../api";
import { OrganizationFields } from "../components/Shell";
import { ImageUpload } from "../components/uploads";
import { Card, Field, Form, Input, Loading, PageHeader, PasswordInput } from "../components/ui";
import type { Me } from "../types";

function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-side p-4">
      <section className="w-full max-w-md rounded-2xl bg-white p-7 sm:p-9">
        <div className="mb-7 flex items-center gap-2.5 text-lg font-bold"><img src="/favicon.svg" alt="" className="size-9" /> Leisure CRM</div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mb-6 mt-1 text-sm text-muted">{subtitle}</p>
        {children}
      </section>
    </main>
  );
}

export function LoginPage({ onDone }: { onDone: () => void }) {
  return (
    <AuthCard title="Sign in" subtitle="Use the email and password you were given.">
      <Form submitLabel="Sign in" onSubmit={(values) => api("POST", "/auth/login", values).then(onDone)}>
        <Field label="Email"><Input name="email" type="email" autoComplete="username" required autoFocus /></Field>
        <Field label="Password"><PasswordInput name="password" autoComplete="current-password" required /></Field>
        <p className="text-sm text-muted">Forgot your password? Ask the front desk to set a new one.</p>
      </Form>
    </AuthCard>
  );
}

function PasswordForm({ isOwner, onDone }: { isOwner: boolean; onDone: () => void }) {
  return (
    <Form
      submitLabel="Change password"
      onSubmit={async ({ currentPassword, newPassword, repeat }) => {
        if (newPassword !== repeat) throw new Error("The new passwords don't match");
        await api("POST", "/auth/change-password", { currentPassword, newPassword });
        onDone();
      }}
    >
      <Field label="Current password"><PasswordInput name="currentPassword" autoComplete="current-password" required /></Field>
      <Field label="New password" hint={`At least ${isOwner ? 12 : 8} characters, with a letter and a number.`}><PasswordInput name="newPassword" autoComplete="new-password" required minLength={isOwner ? 12 : 8} /></Field>
      <Field label="Repeat new password"><PasswordInput name="repeat" autoComplete="new-password" required /></Field>
    </Form>
  );
}

export function FirstPasswordPage({ me, onDone }: { me: Me; onDone: () => void }) {
  return (
    <AuthCard title="Choose your password" subtitle={`Welcome, ${me.user.name}. Replace the password you were given with your own.`}>
      <PasswordForm isOwner={me.user.role === "OWNER"} onDone={onDone} />
    </AuthCard>
  );
}

export function SettingsPage({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [changes, setChanges] = useState(0);
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-5 lg:grid-cols-2">
        {me.user.role === "OWNER" && <OrganizationCard me={me} onChanged={onChanged} />}
        {me.user.role === "OWNER" && <AccountCard me={me} onChanged={onChanged} />}
        <Card title="Change password" className="self-start">
          <PasswordForm key={changes} isOwner={me.user.role === "OWNER"} onDone={() => setChanges(changes + 1)} />
          {changes > 0 && <p role="status" className="mt-3 text-sm text-emerald-800">Password changed. Other devices were signed out.</p>}
        </Card>
      </div>
    </>
  );
}

function AccountCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [saves, setSaves] = useState(0);
  return (
    <Card title="Your account" className="self-start">
      <Form key={saves} submitLabel="Save account" onSubmit={async (values) => { await api("PUT", "/auth/account", values); setSaves(saves + 1); onChanged(); }}>
        <Field label="Your name"><Input name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={me.user.name} /></Field>
        <Field label="Sign-in email"><Input name="email" type="email" required autoComplete="email" defaultValue={me.user.email} /></Field>
        <Field label="Current password" hint="To confirm it's you."><PasswordInput name="currentPassword" autoComplete="current-password" required /></Field>
      </Form>
      {saves > 0 && <p role="status" className="mt-3 text-sm text-emerald-800">Saved. Next time, sign in with {me.user.email}.</p>}
    </Card>
  );
}

function OrganizationCard({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const { data, error } = useApi<{ name: string; industry: string | null; phone: string | null; address: string | null }>("/organizations/current");
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Organization details" className="self-start">
      {me.uploads && <div className="mb-5"><ImageUpload label="logo" name={me.user.companyName} url={me.user.logoUrl} fit="fit" path="/organizations/current/logo" onChanged={onChanged} /></div>}
      {!data ? <Loading error={error} /> : (
        <Form submitLabel="Save" onSubmit={async (values) => { setSaved(false); await api("PUT", "/organizations/current", values); setSaved(true); onChanged(); }}>
          <OrganizationFields value={data} />
          <p className="text-sm text-muted">Clients see the phone and address in their portal.</p>
          {saved && <p role="status" className="text-sm text-emerald-800">Saved.</p>}
        </Form>
      )}
    </Card>
  );
}
