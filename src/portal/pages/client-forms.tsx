import { useEffect, useState, type ReactNode } from "react";
import { Camera, Copy, RefreshCw } from "lucide-react";
import { api, errorText } from "../api";
import { t } from "../i18n";
import { LocationField } from "../components/locations";
import { renewalStart, SubscriptionFields, subscriptionBody } from "../components/subscription";
import { CameraModal, FileButton, IMAGE_TYPES, shrinkImage } from "../components/uploads";
import { DateInput } from "../components/calendar";
import { Button, Field, Form, generatePassword, Input, Modal, Select, Textarea, toast, today } from "../components/ui";
import type { ClientDetail, Me } from "../types";

export type Credentials = { email: string; password: string; result: "created" | "reset" | "linked" };
export type ClientStart = { name: string; phone: string | null };

function ProfileFields({ client, emailRequired, joined, onJoined, children, start }: { /** Already known from an inquiry. */ start?: ClientStart | null; children?: ReactNode; client?: ClientDetail; emailRequired: boolean; joined?: string; onJoined?: (day: string) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t("Full name")}><Input name="name" remember="client" required minLength={2} maxLength={120} defaultValue={client?.name ?? start?.name} /></Field>
      <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={client?.phone ?? start?.phone ?? ""} /></Field>
      <Field label={emailRequired ? t("Email (used to sign in)") : t("Email")}><Input name="email" type="email" required={emailRequired} defaultValue={client?.email ?? ""} /></Field>
      <Field label={t("Joined on")}><DateInput name="joinedOn" required defaultValue={client?.joinedOn} value={joined} onChange={onJoined} /></Field>
      {children}
      <Field label={t("Gender")}><Select name="gender" defaultValue={client?.gender ?? ""}><option value="">{t("Not set")}</option><option>{t("Male")}</option><option>{t("Female")}</option><option>{t("Other")}</option></Select></Field>
      <Field label={t("Date of birth")}><DateInput name="dateOfBirth" defaultValue={client?.dateOfBirth ?? ""} /></Field>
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

/** Chosen here and uploaded once the client is saved. */
function PhotoField({ file, onPick }: { file: File | null; onPick: (file: File | null) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    if (!file) return setUrl(null);
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div className="flex flex-wrap items-center gap-4">
      {url ? <img src={url} alt={t("Chosen photo")} className="size-20 rounded-full object-cover" /> : <span aria-hidden className="grid size-20 place-items-center rounded-full bg-gold-soft text-gold-dark"><Camera size={24} /></span>}
      <FileButton label={file ? t("Change photo") : t("Add photo")} accept={IMAGE_TYPES} busy={false} onPick={onPick} />
      <Button onClick={() => setCamera(true)}><Camera size={16} /> {t("Take a photo")}</Button>
      {file && <Button variant="danger" onClick={() => onPick(null)}>{t("Remove")}</Button>}
      {camera && <CameraModal other onClose={() => setCamera(false)} onTake={(taken) => { setCamera(false); onPick(taken); }} />}
    </div>
  );
}

export function AddClientModal({ me, start, onClose, onCreated }: { me: Me; start?: ClientStart | null; onClose: () => void; onCreated: (id: string, credentials: Credentials | null, paymentId: string | null) => void }) {
  const [login, setLogin] = useState(true);
  const [photo, setPhoto] = useState<File | null>(null);
  const [joined, setJoined] = useState(today(me.user.timezone));
  return (
    <Modal title={t("Add client")} onClose={onClose}>
      <Form
        submitLabel={t("Add client")} done={t("Client added")}
        footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async ({ password, term, months, price, startDate, endDate, paid, method, paidOn, ...profile }) => {
          const subscription = subscriptionBody({ term, months, price, startDate, endDate, paid, method, paidOn });
          const result = await api<{ id: string; login: "created" | "linked" | null; paymentId: string | null }>("POST", "/clients", { ...profile, ...(password ? { password } : {}), ...(subscription ? { subscription } : {}) });
          // The client is saved: a photo that fails can be added on their page.
          if (photo) await shrinkImage(photo).then((image) => api("PUT", `/clients/${result.id}/photo`, image)).catch((e) => toast(`${t("The photo was not saved.")} ${errorText(e)}`, true));
          onCreated(result.id, result.login ? { email: profile.email.trim().toLowerCase(), password, result: result.login } : null, result.paymentId);
        }}
      >
        {me.uploads && <PhotoField file={photo} onPick={setPhoto} />}
        <ProfileFields start={start} emailRequired={login} joined={joined} onJoined={setJoined}>
          <fieldset className="border-y border-line py-4 sm:col-span-2"><legend className="sr-only">{t("Membership")}</legend><SubscriptionFields me={me} optional start={joined || today(me.user.timezone)} /></fieldset>
        </ProfileFields>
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

export function EditClientModal({ me, client, onClose, onSaved }: { me: Me; client: ClientDetail; onClose: () => void; onSaved: () => void }) {
  const last = client.subscriptions[0]; // the newest
  const [joined, setJoined] = useState(client.joinedOn);
  // A first membership that began on the joining day moves along with it.
  const together = client.subscriptions.length === 1 && last.startDate === client.joinedOn;
  return (
    <Modal title={t("Edit client")} onClose={onClose}>
      <Form submitLabel={t("Save changes")} done={t("Saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async ({ term, months, price, startDate, endDate, ...values }) => { await api("PUT", `/clients/${client.id}`, { ...values, membership: subscriptionBody({ term, months, price, startDate, endDate }) }); onSaved(); }}>
        <ProfileFields client={client} emailRequired={client.hasLogin} joined={joined} onJoined={setJoined}>
          {last && <fieldset className="border-y border-line py-4 sm:col-span-2"><legend className="sr-only">{t("Membership")}</legend><SubscriptionFields me={me} current={last} start={(together && joined) || last.startDate} /></fieldset>}
        </ProfileFields>
        <Field label={t("Status")} hint={t("An inactive client keeps their history but can't sign in.")}>
          <Select name="status" defaultValue={client.status}><option value="ACTIVE">{t("Active")}</option><option value="INACTIVE">{t("Inactive")}</option></Select>
        </Field>
      </Form>
    </Modal>
  );
}

export function RenewModal({ me, client, onClose, onSaved }: { me: Me; client: ClientDetail; onClose: () => void; onSaved: (paymentId: string | null) => void }) {
  const renewal = client.subscriptions.length > 0;
  return (
    <Modal title={renewal ? t("Renew membership") : t("Add membership")} onClose={onClose}>
      <Form submitLabel={t("Save membership")} done={t("Membership saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (values) => onSaved((await api<{ paymentId: string | null }>("POST", `/clients/${client.id}/subscriptions`, subscriptionBody(values))).paymentId)}>
        <SubscriptionFields me={me} renewal={renewal} start={renewalStart(client.subscriptions, me.user.timezone)} credit={-client.balance} />
      </Form>
    </Modal>
  );
}

export function LoginModal({ client, onClose, onSaved }: { client: ClientDetail; onClose: () => void; onSaved: (credentials: Credentials) => void }) {
  return (
    <Modal title={client.hasLogin ? t("Set a new password") : t("Create login")} onClose={onClose}>
      <Form
        submitLabel={client.hasLogin ? t("Set password") : t("Create login")}
        done={client.hasLogin ? t("Password changed") : t("Login created")}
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
