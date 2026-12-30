import { useState } from "react";
import { Plus, UserCog } from "lucide-react";
import { roleRank, type Role, type staffRoles } from "../../../shared/config";
import { api, useApi } from "../api";
import { isStore, jobsHere, roleName, rolesHere } from "../business";
import { t } from "../i18n";
import { LocationField } from "../components/locations";
import { DateInput } from "../components/calendar";
import { Avatar, Badge, Button, Card, Checkbox, cn, ConfirmModal, dateTime, day, Empty, Field, Form, Input, Loading, Modal, PageHeader, Select, shiftDay, Textarea, today } from "../components/ui";
import type { Me } from "../types";
import { NewPassword, type Credentials } from "./client-forms";

type Staff = {
  id: string; name: string; jobTitle: string | null; isTrainer: boolean; phone: string | null; email: string | null; monthlySalary: number | null; joinedOn: string | null; shiftStart: string | null; shiftEnd: string | null;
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

const roleTones: Partial<Record<Role, "red" | "blue" | "green" | "gold">> = { OWNER: "red", MANAGER: "red", RECEPTIONIST: "blue", ACCOUNTANT: "green", TRAINER: "gold" };
export const RoleBadge = ({ role }: { role: Role }) => <Badge tone={roleTones[role] ?? "grey"}>{roleName(role)}</Badge>;

/** Known jobs are saved in English and shown in the language of the person looking. */
const jobName = (title: string) => (jobsHere().some((j) => j.title === title) ? t(title) : title);
const jobTitle = (name: string) => jobsHere().find((j) => t(j.title) === name.trim())?.title ?? name;

/** What each role reaches and how many people have it. Choosing one filters the list. */
function RolesCard({ staff, role, onChange }: { staff: Staff[]; role: string; onChange: (role: string) => void }) {
  return (
    <Card title={t("Roles")} icon={<UserCog size={16} />} tone="dark" className="mb-5">
      <ul className={cn("grid gap-2 sm:grid-cols-2", !isStore() && "xl:grid-cols-3")}>
        {(Object.keys(rolesHere()) as (keyof typeof staffRoles)[]).map((key) => (
          <li key={key}>
            <button type="button" aria-pressed={role === key} onClick={() => onChange(role === key ? "" : key)} className={cn("glass-inset h-full w-full rounded-2xl p-3 text-start text-sm transition hover:border-gold", role === key && "border-gold bg-gold-soft")}>
              <span className="flex items-center justify-between gap-2"><RoleBadge role={key} /><b className="tabular-nums">{staff.filter((s) => s.isActive && s.role === key).length}</b></span>
              <span className="mt-1.5 block text-muted">{t(rolesHere()[key]!)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function StaffPage({ me, onCredentials }: { me: Me; onCredentials: (c: Credentials) => void }) {
  const [login, setLogin] = useState<Staff | null>(null);
  const { data, error, reload } = useApi<Staff[]>("/staff");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [deleting, setDeleting] = useState<Staff | null>(null);
  const [role, setRole] = useState("");
  const now = today(me.user.timezone);
  const shown = data?.filter((s) => !role || s.role === role) ?? [];
  return (
    <>
      <PageHeader title={t("Staff")} subtitle={t("Documents that expire within 60 days are marked")} action={<Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> {t("Add staff")}</Button>} />
      {!data ? <Loading error={error} /> : (
        <>
        <RolesCard staff={data} role={role} onChange={setRole} />
        <Card>
          {!shown.length ? <Empty>{t("No staff yet.")}</Empty> : (
            <ul className="divide-y divide-line">
              {shown.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <Avatar name={s.name} url={s.photoUrl} />
                  <span className="min-w-40 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">{s.name}{s.role && <RoleBadge role={s.role} />}{!s.isActive && <Badge tone="grey">{t("No longer works here")}</Badge>}</span>
                    <span className="block text-muted">{[s.jobTitle ? jobName(s.jobTitle) : s.isTrainer ? t("Trainer") : null, s.location, s.shiftStart && t("Shift {from} to {until}", { from: s.shiftStart, until: s.shiftEnd ?? "?" }), s.phone].filter(Boolean).join(", ") || t("No details")}</span>
                    <span className="block text-xs text-muted">{!s.role ? t("No login") : s.lastLoginAt ? t("Last signed in {lastLoginAt}", { lastLoginAt: dateTime(s.lastLoginAt, me.user.timezone) }) : t("Has not signed in yet")}</span>
                    {s.isActive && <Documents staff={s} now={now} />}
                  </span>
                  {(!s.role || roleRank[s.role] < roleRank[me.user.role]) && <span className="flex flex-wrap gap-2">{s.isActive && <Button onClick={() => setLogin(s)}>{s.role ? t("Login and role") : t("Create login")}</Button>}<Button onClick={() => setEditing(s)}>{t("Edit")}</Button><Button variant="danger" onClick={() => setDeleting(s)}>{t("Delete")}</Button></span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        </>
      )}
      {editing && <StaffModal me={me} staff={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {login && <StaffLoginModal me={me} staff={login} onClose={() => setLogin(null)} onSaved={(c) => { setLogin(null); reload(); if (c) onCredentials(c); }} />}
      {deleting && (
        <ConfirmModal title={t("Delete staff member")} done={t("Staff member deleted")} confirmLabel={t("Delete")} onClose={() => setDeleting(null)} message={t("Delete {name}? Their login here is removed too. Their classes stay, without a name. If they left, edit them and untick “Works here” instead.", { name: deleting.name })}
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
        const body = { ...v, jobTitle: jobTitle(v.jobTitle), monthlySalary: v.monthlySalary ? Number(v.monthlySalary) : null, isTrainer: v.isTrainer === "on", isActive: staff ? v.isActive === "on" : true };
        await api(staff ? "PUT" : "POST", staff ? `/staff/${staff.id}` : "/staff", body);
        onSaved();
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Full name")}><Input name="name" required minLength={2} maxLength={120} defaultValue={staff?.name} /></Field>
          <Field label={t("Job title")}><Input name="jobTitle" list="gym-jobs" maxLength={80} defaultValue={staff?.jobTitle ? jobName(staff.jobTitle) : ""} /><datalist id="gym-jobs">{jobsHere().map((j) => <option key={j.title} value={t(j.title)} />)}</datalist></Field>
          <Field label={t("Phone")}><Input name="phone" type="tel" maxLength={30} defaultValue={staff?.phone ?? ""} /></Field>
          <Field label={staff?.role ? t("Email (used to sign in)") : t("Email")}><Input name="email" type="email" required={!!staff?.role} defaultValue={staff?.email ?? ""} /></Field>
          {isOwner && <Field label={t("Monthly salary ({currency})", { currency: me.user.currency })}><Input name="monthlySalary" type="number" min={0} step={1} defaultValue={staff?.monthlySalary ?? ""} /></Field>}
          <LocationField value={staff?.locationId} />
          <Field label={t("Shift starts")} hint={t("Clocking in more than 10 minutes later is marked as late.")}><Input name="shiftStart" type="time" defaultValue={staff?.shiftStart ?? ""} /></Field>
          <Field label={t("Shift ends")}><Input name="shiftEnd" type="time" defaultValue={staff?.shiftEnd ?? ""} /></Field>
          <Field label={t("Joined on")}><DateInput name="joinedOn" defaultValue={staff?.joinedOn ?? ""} /></Field>
          {documents.filter(([key]) => !isStore() || key !== "certificateExpiry").map(([key, label]) => <Field key={key} label={t("{label} expires on", { label })}><DateInput name={key} defaultValue={staff?.[key] ?? ""} /></Field>)}
          <Field label={t("Notes")} className="sm:col-span-2"><Textarea name="notes" maxLength={2000} defaultValue={staff?.notes ?? ""} /></Field>
        </div>
        {!isStore() && <Checkbox name="isTrainer" label={t("Trainer: can be chosen for classes")} defaultChecked={staff?.isTrainer} />}
        {staff && <Checkbox name="isActive" label={t("Works here")} defaultChecked={staff.isActive} />}
      </Form>
    </Modal>
  );
}

function StaffLoginModal({ me, staff, onClose, onSaved }: { me: Me; staff: Staff; onClose: () => void; onSaved: (credentials: Credentials | null) => void }) {
  const [reset, setReset] = useState(!staff.role);
  const roles = Object.entries(rolesHere()).filter(([key]) => roleRank[key as Role] < roleRank[me.user.role]);
  const fitting = jobsHere().find((j) => j.title === staff.jobTitle)?.role ?? (staff.isTrainer ? "TRAINER" : "STAFF");
  // The role that fits the job, as far as this person may give it.
  const [role, setRole] = useState<string>(staff.role ?? (roles.some(([key]) => key === fitting) ? fitting : "STAFF"));
  if (!staff.email) return <Modal title={t("Create login")} onClose={onClose}><p className="text-sm">{t("{name} needs an email address to sign in. Add it under Edit first.", { name: staff.name })}</p><div className="mt-5 flex justify-end"><Button variant="primary" onClick={onClose}>{t("Done")}</Button></div></Modal>;
  return (
    <Modal title={staff.role ? t("Login and role") : t("Create login")} onClose={onClose}>
      <Form done={staff.role ? t("Saved") : t("Login created")} submitLabel={staff.role ? t("Save") : t("Create login")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        const { login } = await api<{ login: Credentials["result"] | "role" }>("POST", `/staff/${staff.id}/login`, { role, ...(v.password ? { password: v.password } : {}) });
        onSaved(login === "role" ? null : { email: staff.email!, password: v.password, result: login });
      }}>
        <p className="text-sm text-muted">{t("{name} signs in as {email}.", { name: staff.name, email: staff.email! })}</p>
        <Field label={t("Role")} hint={t(rolesHere()[role as keyof typeof staffRoles] ?? "")}><Select value={role} onChange={(e) => setRole(e.target.value)}>{roles.map(([key]) => <option key={key} value={key}>{roleName(key as Role)}</option>)}</Select></Field>
        {staff.role && <Checkbox label={t("Set a new password and sign them out everywhere")} checked={reset} onChange={(e) => setReset(e.target.checked)} />}
        {reset && <NewPassword />}
      </Form>
    </Modal>
  );
}
