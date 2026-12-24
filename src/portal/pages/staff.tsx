import { useState } from "react";
import { Plus } from "lucide-react";
import { roleLabels, roleRank, staffRoles, type Role } from "../../../shared/config";
import { api, useApi } from "../api";
import { t } from "../i18n";
import { LocationField } from "../components/locations";
import { Avatar, Badge, Button, Card, Checkbox, ConfirmModal, dateTime, day, Empty, Field, Form, Input, Loading, Modal, PageHeader, Select, shiftDay, Textarea, today } from "../components/ui";
import type { Me } from "../types";
import { NewPassword, type Credentials } from "./client-forms";

type Staff = {
  id: string; name: string; jobTitle: string | null; isTrainer: boolean; phone: string | null; email: string | null; monthlySalary: number | null; joinedOn: string | null;
  emiratesIdExpiry: string | null; visaExpiry: string | null; certificateExpiry: string | null; notes: string | null; isActive: boolean;
  locationId: string | null; location: string | null; role: Role | null; photoUrl: string | null; lastLoginAt: string | null;
};
const documents = [["emiratesIdExpiry", t("Emirates ID")], ["visaExpiry", t("Visa")], ["certificateExpiry", t("Trainer certificate")]] as const;

function Documents({ staff, now }: { staff: Staff; now: string }) {
  const soon = shiftDay(now, 60);
  return (
    <span className="flex flex-wrap gap-1.5">
      {documents.map(([key, label]) => {
        const expiry = staff[key];
        if (!expiry || expiry > soon) return null;
        const expired = expiry < now;
        return <Badge key={key} tone={expired ? "red" : "gold"}>{t(expired ? "{label} expired {day}" : "{label} expires {day}", { label, day: day(expiry) })}</Badge>;
      })}
    </span>
  );
}

export function StaffPage({ me, onCredentials }: { me: Me; onCredentials: (c: Credentials) => void }) {
  const [login, setLogin] = useState<Staff | null>(null);
  const { data, error, reload } = useApi<Staff[]>("/staff");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [deleting, setDeleting] = useState<Staff | null>(null);
  const now = today(me.user.timezone);
  return (
    <>
      <PageHeader title={t("Staff")} subtitle={t("Documents that expire within 60 days are marked")} action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> {t("Add staff")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <Card>
          {!data.length ? <Empty>{t("No staff yet.")}</Empty> : (
            <ul className="divide-y divide-line">
              {data.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <Avatar name={s.name} url={s.photoUrl} />
                  <span className="min-w-40 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">{s.name}{s.role && <Badge tone={s.role === "MANAGER" ? "red" : s.role === "RECEPTIONIST" ? "blue" : "gold"}>{t(roleLabels[s.role])}</Badge>}{!s.isActive && <Badge tone="grey">{t("No longer works here")}</Badge>}</span>
                    <span className="block text-muted">{[s.jobTitle ?? (s.isTrainer ? "Trainer" : null), s.location, s.phone].filter(Boolean).join(", ") || t("No details")}</span>
                    <span className="block text-xs text-muted">{!s.role ? t("No login") : s.lastLoginAt ? t("Last signed in {lastLoginAt}", { lastLoginAt: dateTime(s.lastLoginAt, me.user.timezone) }) : t("Has not signed in yet")}</span>
                    {s.isActive && <Documents staff={s} now={now} />}
                  </span>
                  {(!s.role || roleRank[s.role] < roleRank[me.user.role]) && <span className="flex flex-wrap gap-2">{s.isActive && <Button onClick={() => setLogin(s)}>{s.role ? t("Login and role") : t("Create login")}</Button>}<Button onClick={() => setEditing(s)}>{t("Edit")}</Button><Button variant="danger" onClick={() => setDeleting(s)}>{t("Delete")}</Button></span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {editing && <StaffModal me={me} staff={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {login && <StaffLoginModal me={me} staff={login} onClose={() => setLogin(null)} onSaved={(c) => { setLogin(null); reload(); if (c) onCredentials(c); }} />}
      {deleting && (
        <ConfirmModal title={t("Delete staff member")} confirmLabel={t("Delete")} onClose={() => setDeleting(null)} message={t("Delete {name}? Their login here is removed too. Their classes stay, without a name. If they left, edit them and untick “Works here” instead.", { name: deleting.name })}
          onConfirm={async () => { await api("DELETE", `/staff/${deleting.id}`); setDeleting(null); reload(); }} />
      )}
    </>
  );
}

function StaffModal({ me, staff, onClose, onSaved }: { me: Me; staff: Staff | null; onClose: () => void; onSaved: () => void }) {
  const isOwner = me.user.role === "OWNER";
  return (
    <Modal title={staff ? t("Edit staff member") : t("Add staff member")} onClose={onClose}>
      <Form submitLabel={t("Save")} done={t("Saved")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        const body = { ...v, monthlySalary: v.monthlySalary ? Number(v.monthlySalary) : null, isTrainer: v.isTrainer === "on", isActive: staff ? v.isActive === "on" : true };
        await api(staff ? "PUT" : "POST", staff ? `/staff/${staff.id}` : "/staff", body);
        onSaved();
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Full name")}><Input name="name" required minLength={2} maxLength={120} defaultValue={staff?.name} /></Field>
          <Field label={t("Job title")}><Input name="jobTitle" maxLength={80} defaultValue={staff?.jobTitle ?? ""} /></Field>
          <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={staff?.phone ?? ""} /></Field>
          <Field label={staff?.role ? t("Email (used to sign in)") : t("Email")}><Input name="email" type="email" required={!!staff?.role} defaultValue={staff?.email ?? ""} /></Field>
          {isOwner && <Field label={t("Monthly salary ({currency})", { currency: me.user.currency })}><Input name="monthlySalary" type="number" min={0} step={1} defaultValue={staff?.monthlySalary ?? ""} /></Field>}
          <LocationField value={staff?.locationId} />
          <Field label={t("Joined on")}><Input name="joinedOn" type="date" defaultValue={staff?.joinedOn ?? ""} /></Field>
          {documents.map(([key, label]) => <Field key={key} label={t("{label} expires on", { label })}><Input name={key} type="date" defaultValue={staff?.[key] ?? ""} /></Field>)}
          <Field label={t("Notes")} className="sm:col-span-2"><Textarea name="notes" maxLength={2000} defaultValue={staff?.notes ?? ""} /></Field>
        </div>
        <Checkbox name="isTrainer" label={t("Trainer: can be chosen for classes")} defaultChecked={staff?.isTrainer} />
        {staff && <Checkbox name="isActive" label={t("Works here")} defaultChecked={staff.isActive} />}
      </Form>
    </Modal>
  );
}

function StaffLoginModal({ me, staff, onClose, onSaved }: { me: Me; staff: Staff; onClose: () => void; onSaved: (credentials: Credentials | null) => void }) {
  const [reset, setReset] = useState(!staff.role);
  const [role, setRole] = useState<string>(staff.role ?? (staff.isTrainer ? "TRAINER" : "RECEPTIONIST"));
  const roles = Object.entries(staffRoles).filter(([key]) => roleRank[key as Role] < roleRank[me.user.role]);
  if (!staff.email) return <Modal title={t("Create login")} onClose={onClose}><p className="text-sm">{t("{name} needs an email address to sign in. Add it under Edit first.", { name: staff.name })}</p><div className="mt-5 flex justify-end"><Button variant="primary" onClick={onClose}>{t("Done")}</Button></div></Modal>;
  return (
    <Modal title={staff.role ? t("Login and role") : t("Create login")} onClose={onClose}>
      <Form submitLabel={staff.role ? t("Save") : t("Create login")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        const { login } = await api<{ login: Credentials["result"] | "role" }>("POST", `/staff/${staff.id}/login`, { role, ...(v.password ? { password: v.password } : {}) });
        onSaved(login === "role" ? null : { email: staff.email!, password: v.password, result: login });
      }}>
        <p className="text-sm text-muted">{t("{name} signs in as {email}.", { name: staff.name, email: staff.email! })}</p>
        <Field label={t("Role")} hint={t(staffRoles[role as keyof typeof staffRoles])}><Select value={role} onChange={(e) => setRole(e.target.value)}>{roles.map(([key]) => <option key={key} value={key}>{t(roleLabels[key as Role])}</option>)}</Select></Field>
        {staff.role && <Checkbox label={t("Set a new password and sign them out everywhere")} checked={reset} onChange={(e) => setReset(e.target.checked)} />}
        {reset && <NewPassword />}
      </Form>
    </Modal>
  );
}
