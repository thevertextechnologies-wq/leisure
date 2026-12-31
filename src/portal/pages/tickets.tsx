import { useState } from "react";
import { Lock, Plus } from "lucide-react";
import { DESK, priorities, storeTicketCategories, ticketCategories, type Priority } from "../../../shared/config";
import { api, errorText, useApi, usePolling } from "../api";
import { isStore } from "../business";
import { t } from "../i18n";
import { Attachments, Composer } from "../components/messages";
import { Avatar, Badge, Button, Card, Checkbox, cn, dateTime, Empty, Field, Form, Input, Loading, Modal, PageHeader, PriorityBadge, Segmented, Select, Textarea, toast } from "../components/ui";
import { Link, navigate } from "../router";
import type { Attachment, ClientRow, Me, TeamMember } from "../types";

const statuses = { OPEN: [t("Open"), "blue"], IN_PROGRESS: [t("In progress"), "gold"], RESOLVED: [t("Resolved"), "green"] } as const;
type Status = keyof typeof statuses;
type Ticket = {
  id: string; number: number; subject: string; category: string; status: Status; needsReply: boolean; updatedAt: string; openedByName: string;
  client: { id: string; name: string; photoUrl: string | null } | null; priority: Priority | null; assignee: { id: string; name: string } | null;
};
type Message = { id: string; authorName: string; fromTeam: boolean; internal: boolean; body: string; createdAt: string; attachments: Attachment[] };
type Tickets = { tickets: Ticket[]; team: TeamMember[] };

export function TicketsPage({ me, openId }: { me: Me; openId?: string }) {
  const isClient = me.user.role === "CLIENT";
  const { data, error, reload } = useApi<Tickets>("/tickets");
  const [filter, setFilter] = useState<"ACTIVE" | "RESOLVED">("ACTIVE");
  const [adding, setAdding] = useState(false);
  usePolling(reload, 30);
  const open = data?.tickets.find((t) => t.id === openId);
  const rows = (data?.tickets ?? []).filter((t) => (t.status === "RESOLVED") === (filter === "RESOLVED"));
  return (
    <>
      <PageHeader title={t("Tickets")} subtitle={isClient ? t("Ask {companyName} a question or report a problem", { companyName: me.user.companyName }) : isStore() ? t("Questions and problems inside the team") : t("Questions from clients, and issues inside the team")} action={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> {t("New ticket")}</Button>} />
      <div className="mb-4"><Segmented label={t("Show")} options={[["ACTIVE", t("Open")], ["RESOLVED", t("Resolved")]]} value={filter} onChange={setFilter} /></div>
      <Card>
        {!data ? <Loading error={error} /> : !rows.length ? <Empty>{filter === "ACTIVE" ? t("No open tickets.") : t("No resolved tickets.")}</Empty> : (
          <ul className="divide-y divide-line">
            {rows.map((ticket) => (
              <li key={ticket.id}>
                <Link href={`/tickets/${ticket.id}`} className="-mx-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-2 py-3 text-sm transition hover:bg-gold-soft">
                  {!isClient && <Avatar name={ticket.client?.name ?? ticket.openedByName} url={ticket.client?.photoUrl ?? null} />}
                  <span className="min-w-0 grow basis-1/2 sm:basis-52"><span className="font-semibold max-sm:line-clamp-2 max-sm:break-words sm:block sm:truncate">#{ticket.number} {ticket.subject}</span><span className="block truncate text-muted">{[!isClient && (ticket.client?.name ?? t("{name} (team)", { name: ticket.openedByName })), t(ticket.category), ticket.assignee && t("for {name}", { name: ticket.assignee.name }), dateTime(ticket.updatedAt, me.user.timezone)].filter(Boolean).join(", ")}</span></span>
                  <span className={cn("flex flex-wrap gap-1.5 max-sm:w-full", !isClient && "max-sm:ps-14")}>{!isClient && ticket.needsReply && <Badge tone="red">{t("Needs reply")}</Badge>}{ticket.priority && <PriorityBadge value={ticket.priority} />}<Badge tone={statuses[ticket.status][1]}>{statuses[ticket.status][0]}</Badge></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && data && <NewTicket me={me} team={data.team} onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); reload(); navigate(`/tickets/${id}`); }} />}
      {open && data && <TicketModal key={open.id} me={me} ticket={open} team={data.team} onChanged={reload} onClose={() => navigate("/tickets")} />}
    </>
  );
}

function NewTicket({ me, team, onClose, onCreated }: { me: Me; team: TeamMember[]; onClose: () => void; onCreated: (id: string) => void }) {
  const isDesk = DESK.includes(me.user.role);
  return (
    <Modal title={t("New ticket")} onClose={onClose}>
      <Form done={t("Ticket sent")} submitLabel={t("Send")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => onCreated((await api<{ id: string }>("POST", "/tickets", v)).id)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Subject")} className="sm:col-span-2"><Input name="subject" required minLength={2} maxLength={150} /></Field>
          <Field label={t("About")}><Select name="category">{(isStore() ? storeTicketCategories : ticketCategories).map((c) => <option key={c} value={c}>{t(c)}</option>)}</Select></Field>
          {me.user.role !== "CLIENT" && <Field label={t("Priority")}><Select name="priority" defaultValue="MEDIUM">{Object.entries(priorities).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>}
          {isDesk && !isStore() && <ClientField />}
          {isDesk && <Field label={t("Assigned to")}><Select name="assigneeId"><option value="">{t("Nobody yet")}</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
        </div>
        <Field label={t("Message")} hint={t("You can add files once the ticket is open.")}><Textarea name="body" rows={5} required maxLength={4000} /></Field>
      </Form>
    </Modal>
  );
}

function ClientField() {
  const { data } = useApi<ClientRow[]>("/clients");
  const clients = (data ?? []).filter((c) => c.status === "ACTIVE").sort((a, b) => a.name.localeCompare(b.name));
  return <Field label={t("Client")} hint={t("Empty for an internal ticket. A chosen client can read it.")}><Select name="clientId"><option value="">{t("Internal, no client")}</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>;
}

function TicketModal({ me, ticket, team, onChanged, onClose }: { me: Me; ticket: Ticket; team: TeamMember[]; onChanged: () => void; onClose: () => void }) {
  const isClient = me.user.role === "CLIENT";
  const isDesk = DESK.includes(me.user.role);
  const { data, error, reload } = useApi<Message[]>(`/tickets/${ticket.id}/messages`);
  const [internal, setInternal] = useState(false);
  usePolling(reload, 10);
  const refresh = () => { reload(); onChanged(); };
  const update = (change: Partial<{ status: string; priority: string; assigneeId: string }>) =>
    api("PUT", `/tickets/${ticket.id}`, { status: ticket.status, ...(isDesk ? { priority: ticket.priority, assigneeId: ticket.assignee?.id ?? "" } : {}), ...change }).then(() => { toast(t("Ticket updated")); onChanged(); }, (e) => toast(errorText(e), true));
  return (
    <Modal wide title={`#${ticket.number} ${ticket.subject}`} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><Badge tone={statuses[ticket.status][1]}>{statuses[ticket.status][0]}</Badge><Badge>{t(ticket.category)}</Badge>{!isClient && (ticket.client ? isDesk ? <Link href={`/clients/${ticket.client.id}`} className="font-semibold text-brand hover:underline">{ticket.client.name}</Link> : <span className="font-semibold">{ticket.client.name}</span> : <span className="text-muted">{t("Internal, opened by {openedByName}", { openedByName: ticket.openedByName })}</span>)}</div>
      {!isClient && (
        <div className="glass-inset mb-5 grid gap-3 rounded-3xl p-4 sm:grid-cols-3">
          <Field label={t("Status")}><Select value={ticket.status} onChange={(e) => update({ status: e.target.value })}>{Object.entries(statuses).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}</Select></Field>
          {isDesk && ticket.priority && <Field label={t("Priority")}><Select value={ticket.priority} onChange={(e) => update({ priority: e.target.value })}>{Object.entries(priorities).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>}
          {isDesk && <Field label={t("Assigned to")}><Select value={ticket.assignee?.id ?? ""} onChange={(e) => update({ assigneeId: e.target.value })}><option value="">{t("Nobody yet")}</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}{ticket.assignee && !team.some((p) => p.id === ticket.assignee!.id) && <option value={ticket.assignee.id}>{ticket.assignee.name}</option>}</Select></Field>}
        </div>
      )}
      {!data ? <Loading error={error} /> : (
        <ul className="mb-5 space-y-3">
          {data.map((m) => (
            <li key={m.id} className={cn("w-fit max-w-[88%] rounded-3xl px-4 py-3 text-sm", m.internal ? "ms-auto border border-dashed border-gold bg-gold-soft" : m.fromTeam !== isClient ? "ms-auto bg-navy text-silk" : "glass-inset")}>
              <span className={cn("flex items-center gap-1.5 text-xs", !m.internal && m.fromTeam !== isClient ? "text-silk/75" : "text-muted")}>{m.internal && <Lock size={12} />}{m.authorName}{m.internal && t(", internal note")}, {dateTime(m.createdAt, me.user.timezone)}</span>
              {m.body && <span className="mt-0.5 block whitespace-pre-wrap break-words">{m.body}</span>}
              <Attachments files={m.attachments} />
            </li>
          ))}
        </ul>
      )}
      <Composer
        placeholder={internal ? t("Write a note for the team") : ticket.status === "RESOLVED" && isClient ? t("Write to open this ticket again") : t("Write a reply")}
        onSend={(body) => api("POST", `/tickets/${ticket.id}/messages`, { body, internal }).then(refresh)}
        onFile={me.uploads ? (file) => api("POST", `/tickets/${ticket.id}/files${internal ? "?internal=1" : ""}`, file).then(refresh) : undefined}
        extra={!isClient && ticket.client && <Checkbox label={t("Internal note: the client can't see it")} checked={internal} onChange={(e) => setInternal(e.target.checked)} />}
      />
    </Modal>
  );
}
