import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, LogOut, MessagesSquare, Plus, UserPlus, Users } from "lucide-react";
import { roleName } from "../business";
import { api, errorText, useApi, usePolling } from "../api";
import { t, tServer } from "../i18n";
import { Attachments, Composer } from "../components/messages";
import { Avatar, Button, cn, ConfirmModal, dateTime, Empty, Field, Form, Input, Loading, Modal, PageHeader, toast } from "../components/ui";
import { Link, navigate } from "../router";
import type { Attachment, Me, TeamMember } from "../types";

type Room = { id: string; kind: "TEAM" | "DIRECT" | "GROUP"; otherId: string | null; photoUrl: string | null; title: string; unread: number; last: { text: string; at: string } | null };
type Rooms = { rooms: Room[]; people: TeamMember[] };
type Thread = { kind: Room["kind"]; members: { id: string; name: string; photoUrl: string | null }[]; hasOlder: boolean; messages: { id: string; body: string; at: string; mine: boolean; sender: string; photoUrl: string | null; attachments: Attachment[] }[] };

const RoomIcon = ({ room }: { room: Room }) =>
  room.kind === "DIRECT" ? <Avatar name={room.title} url={room.photoUrl} /> : <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", room.kind === "TEAM" ? "bg-navy text-gold" : "bg-sky-soft text-sky-dark")}><Users size={17} /></span>;

const openChat = (userIds: string[], name?: string) => api<{ id: string }>("POST", "/chat", { userIds, name });

/** The server marks your own message with "You: "; everything after it is what people wrote. */
const lastText = (text: string) => (text.startsWith("You: ") ? t("You: {text}", { text: text.slice(5) }) : text);
/** Team and leftover chats get their title from the server. */
const roomTitle = (room: { kind: string; title: string }) => (room.kind === "TEAM" || room.title === "Former colleague" ? tServer(room.title) : room.title);

export function ChatPage({ me, roomId }: { me: Me; roomId?: string }) {
  const { data, error, reload } = useApi<Rooms>("/chat");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  usePolling(reload, 10);
  const match = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const room = data?.rooms.find((r) => r.id === roomId);
  const started = new Set(data?.rooms.map((r) => r.otherId));
  const others = (data?.people ?? []).filter((p) => !started.has(p.id) && match(p.name));
  return (
    <>
      <div className={cn(roomId && "max-md:hidden")}><PageHeader title={t("Messages")} subtitle={t("Only the people in a chat can read it")} action={<Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} /> {t("New group")}</Button>} /></div>
      <div className="glass grid h-[calc(100dvh-13.5rem)] min-h-96 animate-reveal overflow-hidden rounded-3xl max-md:h-[calc(100dvh-9rem)] max-sm:h-[calc(100dvh-15rem)] md:grid-cols-[19rem_1fr]">
        <aside className={cn("flex min-h-0 flex-col border-line md:border-e", roomId && "max-md:hidden")}>
          <div className="border-b border-line p-3"><Input aria-label={t("Find people and chats")} type="search" placeholder={t("Find people and chats")} value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0!" /></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {!data ? <div className="p-2"><Loading error={error} /></div> : (
              <ul>
                {data.rooms.filter((r) => match(roomTitle(r))).map((r) => (
                  <li key={r.id}>
                    <Link href={`/chat/${r.id}`} aria-current={r.id === roomId ? "true" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-2.5 text-sm transition", r.id === roomId ? "bg-gold-soft" : "hover:bg-navy/5")}>
                      <RoomIcon room={r} />
                      <span className="min-w-0 flex-1"><span className={cn("block truncate", r.unread ? "font-bold" : "font-semibold")}>{roomTitle(r)}</span><span className="block truncate text-muted">{(r.last && lastText(r.last.text)) ?? t("No messages yet")}</span></span>
                      {r.unread > 0 && r.id !== roomId && <span className="grid min-w-5 place-items-center rounded-full bg-brand px-1.5 text-xs font-bold text-silk">{r.unread}<span className="sr-only">{" "}{t("new")}</span></span>}
                    </Link>
                  </li>
                ))}
                {others.length > 0 && <li className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">{t("Start a chat")}</li>}
                {others.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => openChat([p.id]).then(({ id }) => { reload(); navigate(`/chat/${id}`); }, (e) => toast(errorText(e), true))} className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-start text-sm hover:bg-navy/5">
                      <Avatar name={p.name} url={p.photoUrl} /><span className="min-w-0"><span className="block truncate font-semibold">{p.name}</span><span className="block text-muted">{roleName(p.role)}</span></span>
                    </button>
                  </li>
                ))}
                {!data.people.length && <li className="p-3 text-sm text-muted">{t("Nobody else has a staff login yet. Create logins under Staff.")}</li>}
              </ul>
            )}
          </div>
        </aside>
        <section className={cn("min-h-0 min-w-0", !roomId && "max-md:hidden")}>
          {room && data ? <ThreadView key={room.id} me={me} room={room} people={data.people} onChanged={reload} />
            : <div className="grid h-full place-items-center p-6 text-center text-sm text-muted">{roomId && data ? t("This chat was not found.") : <span><MessagesSquare size={34} className="mx-auto mb-3 text-gold" />{t("Choose a chat, or start one with someone from your team.")}</span>}</div>}
        </section>
      </div>
      {creating && data && <GroupModal people={data.people} onClose={() => setCreating(false)} onSubmit={async (ids, name) => { const { id } = await openChat(ids, name); setCreating(false); reload(); navigate(`/chat/${id}`); }} />}
    </>
  );
}

function GroupModal({ people, onClose, onSubmit, adding }: { people: TeamMember[]; onClose: () => void; onSubmit: (ids: string[], name: string) => Promise<void>; adding?: boolean }) {
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <Modal title={adding ? t("Add people") : t("New group")} onClose={onClose}>
      <Form done={adding ? t("People added") : t("Group created")} submitLabel={adding ? t("Add") : t("Create group")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        if (!chosen.length) throw new Error(t("Choose at least one person"));
        await onSubmit(chosen, v.name);
      }}>
        {!adding && <Field label={t("Group name")}><Input name="name" remember="group" required maxLength={80} /></Field>}
        {!people.length ? <Empty>{t("Everyone is already here.")}</Empty> : (
          <ul className="space-y-1">
            {people.map((p) => (
              <li key={p.id}><label className="flex min-h-12 items-center gap-3 rounded-2xl px-2 text-sm hover:bg-gold-soft">
                <input type="checkbox" className="size-4 accent-brand" checked={chosen.includes(p.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((id) => id !== p.id))} />
                <Avatar name={p.name} url={p.photoUrl} size="size-8" /><span className="font-medium">{p.name}</span><span className="text-muted">{roleName(p.role)}</span>
              </label></li>
            ))}
          </ul>
        )}
      </Form>
    </Modal>
  );
}

function ThreadView({ me, room, people, onChanged }: { me: Me; room: Room; people: TeamMember[]; onChanged: () => void }) {
  const [take, setTake] = useState(50);
  const [latest, setLatest] = useState<Thread>();
  const { data: fresh, error, reload } = useApi<Thread>(`/chat/${room.id}?take=${take}`);
  const [open, setOpen] = useState<"add" | "leave" | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  usePolling(reload, 4);
  // Keep the messages on screen while older ones load.
  useEffect(() => { if (fresh) setLatest(fresh); }, [fresh]);
  const data = fresh ?? latest;
  const lastId = data?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (atEnd.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [lastId]);
  const sent = () => { atEnd.current = true; reload(); onChanged(); };
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-line p-3">
        <Link href="/chat" aria-label={t("All chats")} className="grid size-9 place-items-center rounded-full hover:bg-gold-soft md:hidden"><ArrowLeft size={18} className="rtl:-scale-x-100" /></Link>
        <RoomIcon room={room} />
        <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-semibold">{roomTitle(room)}</span><span className="block truncate text-muted">{room.kind === "TEAM" ? t("Everyone with a staff login") : room.kind === "GROUP" ? data?.members.map((m) => m.name).join(", ") : roleName(people.find((p) => p.id === room.otherId)?.role ?? "TRAINER")}</span></span>
        {room.kind === "GROUP" && <><Button aria-label={t("Add people")} onClick={() => setOpen("add")} className="size-10 p-0!"><UserPlus size={16} /></Button><Button aria-label={t("Leave group")} onClick={() => setOpen("leave")} className="size-10 p-0!"><LogOut size={16} /></Button></>}
      </header>
      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="min-h-0 flex-1 overflow-y-auto p-4">
        {!data ? <Loading error={error} /> : (
          <>
            {data.hasOlder && <div className="mb-4 text-center"><Button onClick={() => setTake(take + 100)}>{t("Show older")}</Button></div>}
            {!data.messages.length && <Empty>{t("No messages yet. Say hello.")}</Empty>}
            <ul aria-live="polite" className="space-y-2">
              {data.messages.map((m, i) => {
                const first = data.messages[i - 1]?.sender !== m.sender || data.messages[i - 1]?.mine !== m.mine;
                return (
                  <li key={m.id} className={cn("flex items-end gap-2", m.mine && "justify-end", first && i > 0 && "pt-2")}>
                    {!m.mine && (first ? <Avatar name={m.sender} url={m.photoUrl} size="size-8" /> : <span className="w-8 shrink-0" />)}
                    <div className={cn("max-w-[78%] rounded-3xl px-4 py-2.5 text-sm", m.mine ? "bg-navy text-silk" : "glass-inset bg-silk")}>
                      {!m.mine && first && room.kind !== "DIRECT" && <span className="block text-xs font-semibold text-brand">{m.sender}</span>}
                      {m.body && <span className="whitespace-pre-wrap break-words">{m.body}</span>}
                      <Attachments files={m.attachments} />
                      <span className={cn("mt-0.5 block text-end text-xs", m.mine ? "text-silk/70" : "text-muted")}>{dateTime(m.at, me.user.timezone)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <Composer className="border-t border-line p-3" placeholder={t("Message {title}", { title: roomTitle(room) })} onSend={(body) => api("POST", `/chat/${room.id}/messages`, { body }).then(sent)} onFile={me.uploads ? (file) => api("POST", `/chat/${room.id}/files`, file).then(sent) : undefined} />
      {open === "add" && <GroupModal adding people={people.filter((p) => !data?.members.some((m) => m.id === p.id))} onClose={() => setOpen(null)} onSubmit={async (userIds) => { await api("POST", `/chat/${room.id}/members`, { userIds }); setOpen(null); reload(); }} />}
      {open === "leave" && <ConfirmModal title={t("Leave group")} done={t("You left the group")} confirmLabel={t("Leave group")} onClose={() => setOpen(null)} message={t("Leave {title}? You can only come back if someone adds you.", { title: roomTitle(room) })} onConfirm={async () => { await api("DELETE", `/chat/${room.id}`); navigate("/chat"); onChanged(); }} />}
    </div>
  );
}
