import { useEffect, useState, type DragEvent } from "react";
import { ArrowLeft, CheckSquare, KanbanSquare, Lock, MessageSquare, Paperclip, Plus, Trash2 } from "lucide-react";
import { MANAGERS, priorities, type Priority } from "../../../shared/config";
import { api, errorText, useApi, usePolling } from "../api";
import { isStore } from "../business";
import { t } from "../i18n";
import { Attachments, Composer } from "../components/messages";
import { FILE_TYPES, FileButton, prepareUpload } from "../components/uploads";
import { DateInput } from "../components/calendar";
import { rememberTyped } from "../components/suggest";
import { Avatar, Badge, Button, Card, Checkbox, cn, ConfirmModal, dateTime, day, Empty, Field, Form, IconBox, Input, Loading, Modal, PageHeader, PageLoading, PriorityBadge, Select, Textarea, TextButton, toast, toneClass } from "../components/ui";
import { Link, navigate } from "../router";
import type { Attachment, Me, TeamMember } from "../types";

type BoardRow = { id: string; name: string; managersOnly: boolean; cards: number; done: number; overdue: number };
type CardRow = { id: string; title: string; priority: Priority; dueOn: string | null; overdue: boolean; assignees: { id: string; name: string; photoUrl: string | null }[]; comments: number; files: number; checked: number; items: number };
type List = { id: string; name: string; isDone: boolean; cards: CardRow[] };
type Board = { id: string; name: string; managersOnly: boolean; team: TeamMember[]; lists: List[] };
type Item = { text: string; done: boolean };
type Detail = { id: string; title: string; details: string | null; priority: Priority; dueOn: string | null; checklist: Item[]; assigneeIds: string[]; comments: { id: string; authorName: string; body: string; createdAt: string }[]; attachments: Attachment[] };

const failed = (e: unknown) => toast(errorText(e), true);
const Progress = ({ done, of }: { done: number; of: number }) => <span className="block h-2 overflow-hidden rounded-full bg-navy/8"><span className="block h-full origin-left animate-grow rounded-full bg-gradient-to-r from-brand to-gold" style={{ width: `${of ? (done / of) * 100 : 0}%` }} /></span>;

export function BoardsPage({ me }: { me: Me }) {
  const { data, error } = useApi<BoardRow[]>("/boards");
  const [adding, setAdding] = useState(false);
  const canManage = MANAGERS.includes(me.user.role);
  return (
    <>
      <PageHeader title={t("Task boards")} subtitle={t("Plan the team's work and move cards as it gets done")} action={canManage && <Button variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> {t("New board")}</Button>} />
      {!data ? <PageLoading error={error} /> : !data.length ? <Card><Empty>{canManage ? isStore() ? t("No boards yet. Create one, such as “Orders” or “Marketing”.") : t("No boards yet. Create one, such as “Gym floor” or “Marketing”.") : t("No boards yet. Your manager can create one.")}</Empty></Card> : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((b, i) => (
            <li key={b.id} className="animate-reveal" style={{ animationDelay: `${Math.min(i * 20, 150)}ms` }}>
              <Link href={`/boards/${b.id}`} className={cn("tone-tile block rounded-3xl p-5 transition hover:-translate-y-1 hover:border-gold", toneClass[(["gold", "blue", "green", "red"] as const)[i % 4]])}>
                <span className="flex items-center gap-3"><IconBox filled tone={(["gold", "blue", "green", "red"] as const)[i % 4]}><KanbanSquare size={18} /></IconBox><span className="min-w-0 flex-1 truncate text-lg font-bold">{b.name}</span>{b.managersOnly && <Lock size={15} aria-label={t("Managers only")} className="text-muted" />}</span>
                <span className="mb-2 mt-5 flex justify-between text-sm text-muted"><span>{t("{n} of {n2} done", { n: b.done, n2: b.cards })}</span>{b.overdue > 0 && <span className="font-semibold text-red-700">{t("{n} overdue", { n: b.overdue })}</span>}</span>
                <Progress done={b.done} of={b.cards} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding && <BoardModal onClose={() => setAdding(false)} onSaved={(id) => navigate(`/boards/${id}`)} />}
    </>
  );
}

function BoardModal({ board, onClose, onSaved }: { board?: Board; onClose: () => void; onSaved: (id: string) => void }) {
  return (
    <Modal title={board ? t("Edit board") : t("New board")} onClose={onClose}>
      <Form done={t("Board saved")} submitLabel={board ? t("Save") : t("Create board")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        const body = { name: v.name, managersOnly: v.managersOnly === "on" };
        const result = await api<{ id: string }>(board ? "PUT" : "POST", board ? `/boards/${board.id}` : "/boards", body);
        onSaved(board?.id ?? result.id);
      }}>
        <Field label={t("Name")}><Input name="name" remember="board" required maxLength={80} defaultValue={board?.name} /></Field>
        <Checkbox name="managersOnly" label={t("Only the owner and managers can see this board")} defaultChecked={board?.managersOnly} />
      </Form>
    </Modal>
  );
}

type Dialog = { card: string } | { list: List | null } | "board" | "delete" | null;

export function BoardPage({ me, id }: { me: Me; id: string }) {
  const { data, error, reload } = useApi<Board>(`/boards/${id}`, { every: 0 });
  const [board, setBoard] = useState<Board>();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => { if (data) setBoard(data); }, [data]);
  usePolling(() => !dragging && reload(), 10);
  const canManage = MANAGERS.includes(me.user.role);
  if (!board) return <PageLoading error={error} />;

  function move(cardId: string, listId: string, beforeId: string | null) {
    const card = board!.lists.flatMap((l) => l.cards).find((c) => c.id === cardId);
    if (!card || cardId === beforeId) return;
    // Show the move at once; the server's answer follows.
    setBoard({ ...board!, lists: board!.lists.map((l) => {
      const cards = l.cards.filter((c) => c.id !== cardId);
      if (l.id === listId) {
        const at = beforeId ? cards.findIndex((c) => c.id === beforeId) : -1;
        cards.splice(at < 0 ? cards.length : at, 0, { ...card, overdue: card.overdue && !l.isDone });
      }
      return { ...l, cards };
    }) });
    api("PUT", `/cards/${cardId}/move`, { listId, beforeId }).catch((e) => { failed(e); if (data) setBoard(data); }).finally(reload);
  }
  const drop = (listId: string, beforeId: string | null) => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragging) move(dragging, listId, beforeId);
    setDragging(null);
    setOver(null);
  };
  const close = () => setDialog(null);
  const saved = () => { close(); reload(); };

  return (
    <>
      <Link href="/boards" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"><ArrowLeft size={15} className="rtl:-scale-x-100" /> {t("All boards")}</Link>
      <PageHeader title={board.name} subtitle={board.managersOnly ? t("Only the owner and managers see this board") : t("Drag cards between lists, or open a card to move it")} action={canManage && <><Button variant="danger" onClick={() => setDialog("delete")}>{t("Delete")}</Button><Button onClick={() => setDialog("board")}>{t("Edit")}</Button><Button variant="primary" onClick={() => setDialog({ list: null })}><Plus size={16} /> {t("Add list")}</Button></>} />
      <div className="-mx-3 flex snap-x items-start gap-4 overflow-x-auto has-[[role=listbox]]:pb-64 px-3 pb-4 sm:-mx-5 sm:px-5 lg:-mx-6 lg:px-6">
        {board.lists.map((list, i) => (
          <section key={list.id} aria-label={list.name} onDragOver={(e) => { e.preventDefault(); setOver(list.id); }} onDrop={drop(list.id, null)}
            className={cn("glass w-[82vw] max-w-80 shrink-0 snap-start animate-reveal rounded-3xl p-3 transition-shadow sm:w-80", dragging && over === list.id && "ring-2 ring-gold")} style={{ animationDelay: `${Math.min(i * 20, 150)}ms` }}>
            <header className="mb-3 flex items-center gap-2 px-1.5">
              <span aria-hidden className={cn("size-2.5 rounded-full", list.isDone ? "bg-leaf" : ["bg-sky", "bg-gold", "bg-brand"][i % 3])} />
              <h2 className="min-w-0 flex-1 truncate font-semibold">{list.name}</h2><Badge>{list.cards.length}</Badge>
              {canManage && <TextButton className="text-sm" onClick={() => setDialog({ list })}>{t("Edit")}</TextButton>}
            </header>
            <ul className="space-y-2.5">
              {list.cards.map((c) => (
                <li key={c.id} onDragOver={(e) => e.preventDefault()} onDrop={drop(list.id, c.id)}>
                  <button type="button" draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.id); setDragging(c.id); }} onDragEnd={() => { setDragging(null); setOver(null); }} onClick={() => setDialog({ card: c.id })}
                    className={cn("block w-full rounded-2xl border border-navy/10 bg-silk p-3.5 text-start text-sm shadow-sm transition hover:-translate-y-0.5 hover:border-gold hover:shadow-md", dragging === c.id && "opacity-40")}>
                    <span className="block break-words font-semibold">{c.title}</span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5">{c.priority !== "MEDIUM" && <PriorityBadge value={c.priority} />}{c.dueOn && <Badge tone={c.overdue ? "red" : "grey"}>{c.overdue ? t("Overdue, {day}", { day: day(c.dueOn) }) : day(c.dueOn)}</Badge>}</span>
                    {(c.items > 0 || c.comments > 0 || c.files > 0 || c.assignees.length > 0) && (
                      <span className="mt-2.5 flex items-center gap-3 text-xs text-muted">
                        {c.items > 0 && <span className="flex items-center gap-1"><CheckSquare size={13} /> {c.checked}/{c.items}</span>}
                        {c.comments > 0 && <span className="flex items-center gap-1"><MessageSquare size={13} /> {c.comments}</span>}
                        {c.files > 0 && <span className="flex items-center gap-1"><Paperclip size={13} /> {c.files}</span>}
                        <span className="ms-auto flex -space-x-2">{c.assignees.slice(0, 4).map((a) => <span key={a.id} title={a.name} className="rounded-full ring-2 ring-silk"><Avatar name={a.name} url={a.photoUrl} size="size-7" /></span>)}</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <NewCard listId={list.id} onAdded={reload} />
          </section>
        ))}
      </div>
      {dialog === "board" && <BoardModal board={board} onClose={close} onSaved={saved} />}
      {dialog === "delete" && <ConfirmModal title={t("Delete board")} done={t("Board deleted")} confirmLabel={t("Delete board")} onClose={close} message={t("Permanently delete “{name}” with all its cards, comments and files?", { name: board.name })} onConfirm={async () => { await api("DELETE", `/boards/${id}`); navigate("/boards", true); }} />}
      {dialog && typeof dialog === "object" && "list" in dialog && <ListModal boardId={id} list={dialog.list} onClose={close} onSaved={saved} />}
      {dialog && typeof dialog === "object" && "card" in dialog && <CardModal me={me} board={board} cardId={dialog.card} onClose={close} onChanged={reload} onMove={(listId) => move(dialog.card, listId, null)} />}
    </>
  );
}

function NewCard({ listId, onAdded }: { listId: string; onAdded: () => void }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="mt-3 flex gap-2" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      await api("POST", `/lists/${listId}/cards`, { title }).then(() => { toast(t("Card added")); setTitle(""); onAdded(); }, failed);
      setBusy(false);
    }}>
      <Input remember="card" aria-label={t("New card")} placeholder={t("Add a card")} required minLength={2} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-0!" />
      <Button type="submit" aria-label={t("Add card")} disabled={busy} className="size-10 shrink-0 p-0!"><Plus size={16} /></Button>
    </form>
  );
}

function ListModal({ boardId, list, onClose, onSaved }: { boardId: string; list: List | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Modal title={list ? t("Edit list") : t("Add list")} onClose={onClose}>
      <Form submitLabel={t("Save list")} done={t("List saved")} footer={list && !list.cards.length ? <Button variant="danger" onClick={() => api("DELETE", `/lists/${list.id}`).then(() => { toast(t("List deleted")); onSaved(); }, failed)}>{t("Delete list")}</Button> : <Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => { await api(list ? "PUT" : "POST", list ? `/lists/${list.id}` : `/boards/${boardId}/lists`, { name: v.name, isDone: v.isDone === "on" }); onSaved(); }}>
        <Field label={t("Name")}><Input name="name" remember="list" required maxLength={80} defaultValue={list?.name} /></Field>
        <Checkbox name="isDone" label={t("Cards in this list are finished")} defaultChecked={list?.isDone} />
        {list && list.cards.length > 0 && <p className="text-sm text-muted">{t("Empty the list to delete it.")}</p>}
      </Form>
    </Modal>
  );
}

function CardModal({ me, board, cardId, onClose, onChanged, onMove }: { me: Me; board: Board; cardId: string; onClose: () => void; onChanged: () => void; onMove: (listId: string) => void }) {
  const { data, error, reload } = useApi<Detail>(`/cards/${cardId}`, { fresh: true });
  const list = board.lists.find((l) => l.cards.some((c) => c.id === cardId));
  return (
    <Modal wide title={t("Card")} onClose={onClose}>
      {!data ? <Loading error={error} /> : <CardForm {...{ me, board, list, onClose, onChanged, onMove }} card={data} reload={() => { reload(); onChanged(); }} />}
    </Modal>
  );
}

function CardForm({ me, board, list, card, reload, onClose, onChanged, onMove }: { me: Me; board: Board; list?: List; card: Detail; reload: () => void; onClose: () => void; onChanged: () => void; onMove: (listId: string) => void }) {
  const [items, setItems] = useState(card.checklist);
  const [text, setText] = useState("");
  const [people, setPeople] = useState(card.assigneeIds);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const addItem = () => { if (text.trim()) { rememberTyped("checklist", text); setItems([...items, { text: text.trim(), done: false }]); setText(""); } };
  return (
    <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
      <Form submitLabel={t("Save card")} done={t("Card saved")} footer={MANAGERS.includes(me.user.role) && <Button variant="danger" onClick={() => setDeleting(true)}><Trash2 size={15} /> {t("Delete")}</Button>} onSubmit={async (v) => {
        const checklist = text.trim() ? [...items, { text: text.trim(), done: false }] : items;
        await api("PUT", `/cards/${card.id}`, { title: v.title, details: v.details, priority: v.priority, dueOn: v.dueOn, assigneeIds: people, checklist });
        onChanged();
        onClose();
      }}>
        <Field label={t("Title")}><Input name="title" remember="card" required minLength={2} maxLength={200} defaultValue={card.title} /></Field>
        <Field label={t("Details")}><Textarea name="details" rows={4} maxLength={4000} defaultValue={card.details ?? ""} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("List")}><Select value={list?.id} onChange={(e) => onMove(e.target.value)}>{board.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
          <Field label={t("Priority")}><Select name="priority" defaultValue={card.priority}>{Object.entries(priorities).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>
          <Field label={t("Due on")}><DateInput name="dueOn" defaultValue={card.dueOn ?? ""} /></Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">{t("Assigned to")}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {board.team.map((p) => {
              const on = people.includes(p.id);
              return <button key={p.id} type="button" aria-pressed={on} onClick={() => setPeople(on ? people.filter((x) => x !== p.id) : [...people, p.id])} className={cn("flex min-h-10 items-center gap-2 rounded-full border py-1 ps-1 pe-3.5 text-sm font-medium transition", on ? "border-navy bg-navy text-silk" : "border-navy/15 bg-silk hover:border-gold")}><Avatar name={p.name} url={p.photoUrl} size="size-7" /> {p.name}</button>;
            })}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium">{t("Checklist")}{" "}{items.length > 0 && <span className="text-muted">{t("({n} of {n2})", { n: items.filter((i) => i.done).length, n2: items.length })}</span>}</legend>
          {items.length > 0 && <div className="my-2"><Progress done={items.filter((i) => i.done).length} of={items.length} /></div>}
          <ul>{items.map((item, i) => (
            <li key={i} className="flex items-center gap-3 text-sm"><label className="flex min-h-9 min-w-0 flex-1 items-center gap-3"><input type="checkbox" className="size-4 shrink-0 accent-brand" checked={item.done} onChange={(e) => setItems(items.map((x, n) => (n === i ? { ...x, done: e.target.checked } : x)))} /><span className={cn("min-w-0 break-words", item.done && "text-muted line-through")}>{item.text}</span></label><TextButton danger onClick={() => setItems(items.filter((_, n) => n !== i))}>{t("Remove")}</TextButton></li>
          ))}</ul>
          <div className="mt-1 flex gap-2"><Input remember="checklist" aria-label={t("New checklist item")} placeholder={t("Add an item")} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addItem(); } }} className="mt-0!" /><Button onClick={addItem}>{t("Add")}</Button></div>
        </fieldset>
      </Form>
      <div className="space-y-6 border-line max-md:border-t max-md:pt-5 md:border-s md:ps-6">
        {(me.uploads || card.attachments.length > 0) && (
          <section>
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{t("Files")}</h3>{me.uploads && <FileButton label={t("Add file")} accept={FILE_TYPES} busy={busy} onPick={async (file) => { setBusy(true); await prepareUpload(file).then((f) => api("POST", `/cards/${card.id}/files`, f)).then(() => { toast(t("File added")); reload(); }, failed); setBusy(false); }} />}</div>
            <Attachments files={card.attachments} onDelete={(f) => api("DELETE", `/cards/${card.id}/files/${f.id}`).then(() => { toast(t("File deleted")); reload(); }, failed)} />
          </section>
        )}
        <section>
          <h3 className="mb-2 font-semibold">{t("Comments")}</h3>
          <ul className="mb-3 space-y-2.5">{card.comments.map((c) => <li key={c.id} className="glass-inset rounded-2xl px-3.5 py-2.5 text-sm"><span className="block text-xs text-muted"><b className="text-ink">{c.authorName}</b>, {dateTime(c.createdAt, me.user.timezone)}</span><span className="whitespace-pre-wrap break-words">{c.body}</span></li>)}</ul>
          <Composer placeholder={t("Write a comment")} onSend={(body) => api("POST", `/cards/${card.id}/comments`, { body }).then(reload)} />
        </section>
      </div>
      {deleting && <ConfirmModal title={t("Delete card")} done={t("Card deleted")} confirmLabel={t("Delete card")} onClose={() => setDeleting(false)} message={t("Permanently delete “{title}” with its comments and files?", { title: card.title })} onConfirm={async () => { await api("DELETE", `/cards/${card.id}`); onClose(); onChanged(); }} />}
    </div>
  );
}
