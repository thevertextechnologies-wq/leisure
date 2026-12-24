import { useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { LocationField } from "../components/locations";
import { Button, Field, Form, generatePassword, Input, Modal, money, months, Select, Textarea } from "../components/ui";
import type { ClientDetail, Me, Plan } from "../types";

export type Credentials = { email: string; password: string; result: "created" | "reset" | "linked" };

function ProfileFields({ client, emailRequired }: { client?: ClientDetail; emailRequired: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("Full name")}><Input name="name" required minLength={2} maxLength={120} defaultValue={client?.name} /></Field>
      <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={client?.phone ?? ""} /></Field>
      <Field label={emailRequired ? t("Email (used to sign in)") : t("Email")}><Input name="email" type="email" required={emailRequired} defaultValue={client?.email ?? ""} /></Field>
      <Field label={t("Gender")}><Select name="gender" defaultValue={client?.gender ?? ""}><option value="">{t("Not set")}</option><option>{t("Male")}</option><option>{t("Female")}</option><option>{t("Other")}</option></Select></Field>
      <Field label={t("Date of birth")}><Input name="dateOfBirth" type="date" defaultValue={client?.dateOfBirth ?? ""} /></Field>
      <Field label={t("Joined on")} hint={client ? undefined : t("Empty means today.")}><Input name="joinedOn" type="date" defaultValue={client?.joinedOn ?? ""} /></Field>
      <Field label={t("Address")}><Input name="address" maxLength={300} defaultValue={client?.address ?? ""} /></Field>
      <Field label={t("Emergency contact")}><Input name="emergencyContact" maxLength={120} defaultValue={client?.emergencyContact ?? ""} /></Field>
      <LocationField value={client?.locationId} label={t("Home location")} />
      <Field label={t("Private notes")} hint={t("For the team. Clients never see these.")} className="sm:col-span-2"><Textarea name="notes" maxLength={2000} defaultValue={client?.notes ?? ""} /></Field>
    </div>
  );
}

export function NewPassword() {
  const [value, setValue] = useState(generatePassword);
  return (
    <div className="flex items-end gap-2">
      <Field label={t("Temporary password")} className="flex-1"><Input name="password" required minLength={8} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} className="font-mono" /></Field>
      <Button onClick={() => setValue(generatePassword())} aria-label={t("Generate another password")}><RefreshCw size={16} /></Button>
    </div>
  );
}

function PlanFields({ me, optional }: { me: Me; optional?: boolean }) {
  const { data } = useApi<Plan[]>("/plans");
  const plans = data?.filter((p) => p.isActive) ?? [];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("Plan")} hint={data && !plans.length ? t("Add a plan under Membership plans first.") : undefined}>
        <Select name="planId" required={!optional} defaultValue="">
          <option value="">{optional ? t("No membership yet") : t("Choose a plan")}</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}, {months(p.durationMonths)}, {money(p.price, me.user.currency)}</option>)}
        </Select>
      </Field>
      <Field label={t("Starts on")} hint={optional ? t("Empty means today.") : t("Empty means today, or right after the current membership.")}><Input name="startDate" type="date" /></Field>
    </div>
  );
}

export function AddClientModal({ me, onClose, onCreated }: { me: Me; onClose: () => void; onCreated: (id: string, credentials: Credentials | null) => void }) {
  const [login, setLogin] = useState(true);
  return (
    <Modal title={t("Add client")} onClose={onClose}>
      <Form
        submitLabel={t("Add client")} done={t("Client added")}
        footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async ({ planId, startDate, password, ...profile }) => {
          const result = await api<{ id: string; login: "created" | "linked" | null }>("POST", "/clients", {
            ...profile,
            ...(password ? { password } : {}),
            ...(planId ? { subscription: { planId, startDate } } : {}),
          });
          onCreated(result.id, result.login ? { email: profile.email.trim().toLowerCase(), password, result: result.login } : null);
        }}
      >
        <ProfileFields emailRequired={login} />
        <fieldset className="border-t border-line pt-4"><legend className="sr-only">{t("Membership")}</legend><PlanFields me={me} optional /></fieldset>
        <fieldset className="space-y-4 border-t border-line pt-4">
          <label className="flex min-h-10 items-center gap-3 text-sm font-medium">
            <input type="checkbox" checked={login} onChange={(e) => setLogin(e.target.checked)} className="size-4 accent-brand" /> {t("Create a login for this client")}
          </label>
          {login && <NewPassword />}
        </fieldset>
      </Form>
    </Modal>
  );
}

export function EditClientModal({ client, onClose, onSaved }: { client: ClientDetail; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={t("Edit client")} onClose={onClose}>
      <Form submitLabel={t("Save changes")} done={t("Saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (values) => { await api("PUT", `/clients/${client.id}`, values); onSaved(); }}>
        <ProfileFields client={client} emailRequired={client.hasLogin} />
        <Field label={t("Status")} hint={t("An inactive client keeps their history but can't sign in.")}>
          <Select name="status" defaultValue={client.status}><option value="ACTIVE">{t("Active")}</option><option value="INACTIVE">{t("Inactive")}</option></Select>
        </Field>
      </Form>
    </Modal>
  );
}

export function RenewModal({ me, client, onClose, onSaved }: { me: Me; client: ClientDetail; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={client.subscriptions.length ? t("Renew membership") : t("Add membership")} onClose={onClose}>
      <Form submitLabel={t("Save membership")} done={t("Membership saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async ({ planId, startDate }) => { await api("POST", `/clients/${client.id}/subscriptions`, { planId, startDate }); onSaved(); }}>
        <PlanFields me={me} />
      </Form>
    </Modal>
  );
}

export function LoginModal({ client, onClose, onSaved }: { client: ClientDetail; onClose: () => void; onSaved: (credentials: Credentials) => void }) {
  return (
    <Modal title={client.hasLogin ? t("Set a new password") : t("Create login")} onClose={onClose}>
      <Form
        submitLabel={client.hasLogin ? t("Set password") : t("Create login")}
        footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async ({ password }) => {
          const { login } = await api<{ login: Credentials["result"] }>("POST", `/clients/${client.id}/login`, { password });
          onSaved({ email: client.email!, password, result: login });
        }}
      >
        <p className="text-sm text-muted">{t("{name} signs in as {email}.", { name: client.name, email: client.email! })} {client.hasLogin && t("They will be signed out on all devices.")}</p>
        <NewPassword />
      </Form>
    </Modal>
  );
}

/** Shown once, right after a login is made: the password can't be looked up later. */
export function CredentialsModal({ credentials, onClose }: { credentials: Credentials; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const { email, password, result } = credentials;
  if (result === "linked") {
    return (
      <Modal title={t("Existing login connected")} onClose={onClose}>
        <p className="text-sm">{t("{email} already has a login from another organization. They sign in with the password they already use and can switch between both.", { email })}</p>
        <div className="mt-5 flex justify-end"><Button variant="primary" onClick={onClose}>{t("Done")}</Button></div>
      </Modal>
    );
  }
  const text = `${window.location.origin}\n${t("Email")}: ${email}\n${t("Password")}: ${password}`;
  return (
    <Modal title={t("Login ready")} onClose={onClose}>
      <p className="text-sm text-muted">{t("Send this to them now. The password is not shown again. They choose their own at first sign-in.")}</p>
      <pre className="my-4 whitespace-pre-wrap break-all rounded-2xl bg-canvas p-4 font-mono text-sm">{text}</pre>
      <div className="flex justify-end gap-2">
        <Button onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}><Copy size={16} /> {copied ? t("Copied") : t("Copy")}</Button>
        <Button variant="primary" onClick={onClose}>{t("Done")}</Button>
      </div>
    </Modal>
  );
}
