/** The AI assistant: a drawer that looks things up step by step and asks before it changes anything. */
import { useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, KanbanSquare, Loader2, Megaphone, MessagesSquare, RefreshCw, Send, Sparkles, Square, TicketCheck, X } from "lucide-react";
import { api, errorText } from "../api";
import { language, t } from "../i18n";
import { DESK, MONEY } from "../../../shared/config";
import type { Me } from "../types";
import { Alert, Button, Card, clock, cn, IconBox, toast } from "./ui";

type Coded = { role: string; content: string };
type Fields = Record<string, unknown>;
type Proposal = { kind: string; input: Fields; view: Fields };
type Step = { added: Coded[]; text: string; tools: string[]; proposals: Proposal[]; done: boolean };
type Entry = { by: "me" | "ai"; text: string } | { by: "steps"; tools: string[] } | { by: "proposal"; proposal: Proposal };

const MAX_STEPS = 8;
const languageNames = { en: "English", ar: "Arabic", ur: "Urdu", hi: "Hindi" };
const looking: Record<string, string> = {
  get_overview: t("Looked at today's numbers"), list_clients: t("Went through the clients"), get_client: t("Opened a client's profile"), list_products: t("Checked the products"), list_stock_changes: t("Checked sales and stock"), list_unpaid: t("Checked unpaid balances"),
  list_tickets: t("Went through the tickets"), read_ticket: t("Read a ticket"), list_tasks: t("Checked the task boards"), list_schedule: t("Checked the schedule"),
  list_attendance: t("Checked attendance"), get_reports: t("Read the reports"), list_team: t("Looked up the team"),
};
const kinds: Record<string, { title: string; button: string; done: string; icon: typeof Send }> = {
  create_task: { title: t("New task"), button: t("Add task"), done: t("Task added"), icon: KanbanSquare },
  reply_to_ticket: { title: t("Reply to ticket"), button: t("Send reply"), done: t("Reply sent"), icon: TicketCheck },
  post_announcement: { title: t("New announcement"), button: t("Publish"), done: t("Announcement published"), icon: Megaphone },
  schedule_training: { title: t("Training session"), button: t("Schedule"), done: t("Session scheduled"), icon: CalendarPlus },
  message_team: { title: t("Message to the team"), button: t("Send message"), done: t("Message sent"), icon: MessagesSquare },
};
const fieldNames: Record<string, string> = { number: t("Ticket number"), dueOn: t("Due"), assignees: t("Assigned to"), board: t("Board"), client: t("Client"), trainer: t("Trainer"), day: t("Day"), time: t("Time"), durationMinutes: t("Minutes"), people: t("To") };

/** Older turns are dropped so a long conversation stays within the size the server accepts. */
function recent(history: Coded[]) {
  let kept = history;
  while (kept.length > 110 || JSON.stringify(kept).length > 48_000) {
    const next = kept.findIndex((m, i) => i > 0 && m.role === "user");
    if (next < 0) return kept.map((m) => (m.role === "tool" ? { ...m, content: m.content.slice(0, 1500) } : m));
    kept = kept.slice(next);
  }
  return kept;
}

export function Assistant({ me, onClose }: { me: Me; onClose: () => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const history = useRef<Coded[]>([]);
  const unsent = useRef<string | undefined>(undefined);
  /** Each run has a number; stopping or closing makes the current one stale. */
  const run = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const { role, modules } = me.user;
  const isDesk = DESK.includes(role);

  // `void`: newer browsers return a promise here, which React would take for a cleanup function.
  useEffect(() => void end.current?.scrollIntoView({ block: "end" }), [entries, busy, error]);
  useEffect(() => {
    box.current?.focus();
    return () => void run.current++;
  }, []);

  const flows = [
    { label: t("Morning check"), ask: "Do the morning check: look at today's overview, waiting tickets, overdue tasks and the schedule. Tell me what matters most today, in order, and propose tasks for things nobody is working on yet.", show: true },
    { label: t("Renewals"), ask: "Find the memberships that are ending soon or have recently expired. Check what each of them still owes, then propose follow-up tasks for the front desk with a due date.", show: isDesk && modules.includes("clients") },
    { label: t("Low stock"), ask: "Which products are running low or out of stock? Say which of them sold best, and propose one task to order more.", show: isDesk && modules.includes("products") },
    { label: t("Answer tickets"), ask: "Read every ticket where a client is waiting for a reply and propose a friendly, correct reply for each. Don't promise anything you can't see in the records.", show: modules.includes("tickets") && modules.includes("clients") },
    { label: t("Unpaid balances"), ask: "Who still owes us money? List them, highest first, and propose one task to call them.", show: MONEY.includes(role) && modules.includes("payments") },
    { label: t("Plan my week"), ask: "Look at the schedule for the next 7 days and my open tasks. Suggest a clear plan for the week.", show: role === "TRAINER" },
  ].filter((f) => f.show);

  const add = (...next: Entry[]) => setEntries((old) => [...old, ...next]);

  async function work() {
    const mine = ++run.current;
    setBusy(true);
    setError("");
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const result = await api<Step>("POST", "/assistant/step", { messages: recent(history.current), text: unsent.current, language }, { retry: false, timeout: 118_000 });
        if (run.current !== mine) return;
        unsent.current = undefined;
        history.current.push(...result.added);
        add(
          ...(result.text ? [{ by: "ai" as const, text: result.text }] : []),
          ...(result.tools.some((tool) => looking[tool]) ? [{ by: "steps" as const, tools: [...new Set(result.tools.filter((tool) => looking[tool]))] }] : []),
          ...result.proposals.map((proposal) => ({ by: "proposal" as const, proposal })),
        );
        if (result.done) break;
      }
    } catch (e) {
      if (run.current === mine) setError(errorText(e));
    }
    if (run.current === mine) setBusy(false);
  }
  function ask(question: string, shown = question) {
    if (busy || !question.trim()) return;
    add({ by: "me", text: shown });
    // After a stop or an error the last question may still be unanswered.
    unsent.current = [unsent.current, question.trim()].filter(Boolean).join("\n");
    setText("");
    void work();
  }
  function stop() {
    run.current++;
    setBusy(false);
  }

  return (
    <aside role="dialog" aria-label={t("AI assistant")} onKeyDown={(e) => e.key === "Escape" && onClose()} className="no-print fixed inset-y-3 end-3 z-40 flex w-[min(27rem,calc(100vw-1.5rem))] animate-pop flex-col overflow-hidden rounded-3xl bg-silk shadow-2xl ring-1 ring-navy/10">
      <header className="dark-panel flex items-center gap-3 p-4">
        <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-gold/20 text-gold"><Sparkles size={18} /></span>
        <div className="min-w-0 flex-1"><h2 className="font-semibold">{t("AI assistant")}</h2><p className="text-xs text-silk/70">{t("Looks things up and asks before changing anything")}</p></div>
        {entries.length > 0 && <button type="button" aria-label={t("New conversation")} title={t("New conversation")} onClick={() => { stop(); history.current = []; unsent.current = undefined; setEntries([]); setError(""); }} className="grid size-10 place-items-center rounded-full hover:bg-white/10"><RefreshCw size={17} /></button>}
        <button type="button" aria-label={t("Close")} onClick={onClose} className="grid size-10 place-items-center rounded-full hover:bg-white/10"><X size={18} /></button>
      </header>

      <div aria-live="polite" className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {!entries.length && (
          <div className="space-y-4 py-4">
            <p className="text-lg font-semibold">{t("What should I take care of?")}</p>
            <ul className="space-y-2">{flows.map((f) => <li key={f.label}><button type="button" onClick={() => ask(`${f.ask} Answer in ${languageNames[language]}.`, f.label)} className="glass-inset flex min-h-11 w-full items-center gap-3 rounded-2xl px-4 text-start font-semibold transition hover:border-gold hover:bg-gold-soft"><Sparkles size={15} className="shrink-0 text-brand" />{f.label}</button></li>)}</ul>
            <p className="text-xs text-muted">{t("Names, phone numbers and emails from your records are replaced with codes before anything goes to the AI service. AI can be wrong, so check before you approve.")}</p>
          </div>
        )}
        {entries.map((entry, i) =>
          entry.by === "steps" ? <ul key={i} className="space-y-1 text-xs text-muted">{entry.tools.map((tool) => <li key={tool} className="flex items-center gap-2"><Check size={13} className="shrink-0 text-leaf-dark" />{looking[tool]}</li>)}</ul>
            : entry.by === "proposal" ? <ProposalCard key={i} proposal={entry.proposal} onDecided={(note) => history.current.push({ role: "user", content: note })} />
            : <p key={i} dir="auto" className={cn("w-fit max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5", entry.by === "me" ? "ms-auto bg-navy text-silk" : "bg-canvas")}>{entry.text.replace(/\*\*(.+?)\*\*/g, "$1")}</p>,
        )}
        {busy && <p role="status" className="flex items-center gap-2 text-muted"><Loader2 size={15} className="animate-spin" /> {t("Working on it…")}</p>}
        {error && <div className="space-y-2"><Alert>{error}</Alert><Button onClick={() => void work()}>{t("Try again")}</Button></div>}
        <div ref={end} />
      </div>

      <form data-live="assistant" className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <textarea
          ref={box} aria-label={t("Ask the assistant")} placeholder={t("Ask anything, in any language")} rows={1} maxLength={3000} value={text} dir="auto" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text); } }}
          className="field-sizing-content max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-navy/20 bg-silk px-4 py-2.5 outline-none focus:border-gold"
        />
        {busy ? <Button variant="dark" onClick={stop} aria-label={t("Stop")} className="size-11 p-0!"><Square size={14} /></Button>
          : <Button type="submit" variant="primary" disabled={!text.trim()} aria-label={t("Send")} className="size-11 p-0!"><Send size={16} className="rtl:-scale-x-100" /></Button>}
      </form>
    </aside>
  );
}

function ProposalCard({ proposal: { kind, input, view }, onDecided }: { proposal: Proposal; onDecided: (note: string) => void }) {
  const { title, button, done, icon: Icon } = kinds[kind];
  const [state, setState] = useState<"open" | "busy" | "done" | "skipped">("open");
  const [error, setError] = useState("");
  const texts = ["title", "body", "details"].filter((key) => typeof view[key] === "string");
  const [edited, setEdited] = useState<Record<string, string>>(() => Object.fromEntries(texts.map((key) => [key, String(view[key])])));
  const facts = Object.entries(view).filter(([key, value]) => fieldNames[key] && value !== undefined && !(key === "assignees" && !(value as string[]).length));
  const show = (value: unknown) => (Array.isArray(value) ? (value.length ? value.join(", ") : t("Everyone")) : String(value));

  async function approve() {
    setState("busy");
    setError("");
    try {
      await api("POST", "/assistant/approve", { kind, input: { ...input, ...edited } });
      setState("done");
      toast(done);
      onDecided(`(I approved your proposal ${kind}. It is done now.)`);
    } catch (e) {
      setState("open");
      setError(errorText(e));
    }
  }
  return (
    <section aria-label={title} className="animate-reveal rounded-2xl border border-gold/60 bg-gold-soft/50 p-3">
      <h3 className="flex items-center gap-2 font-semibold"><IconBox className="size-7"><Icon size={15} /></IconBox>{title}{view.internal === true && " (internal)"}</h3>
      <div className="mt-2 space-y-2">
        {texts.map((key) => <textarea key={key} aria-label={title} dir="auto" disabled={state !== "open"} value={edited[key]} rows={1} onChange={(e) => setEdited({ ...edited, [key]: e.target.value })} className={cn("field-sizing-content block max-h-60 w-full resize-none rounded-xl border border-navy/15 bg-silk px-3 py-2 outline-none focus:border-gold", key === "title" && "font-semibold")} />)}
        {facts.length > 0 && <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-1">{facts.map(([key, value]) => <div key={key} className="contents"><dt className="text-muted">{fieldNames[key]}</dt><dd className="break-words font-medium">{show(value)}</dd></div>)}</dl>}
        {error && <Alert>{error}</Alert>}
        {state === "done" ? <p role="status" className="flex items-center gap-2 font-semibold text-leaf-dark"><Check size={16} /> {done}</p>
          : state === "skipped" ? <p role="status" className="text-muted">{t("Not used")}</p>
          : <div className="flex justify-end gap-2"><Button disabled={state === "busy"} onClick={() => { setState("skipped"); onDecided(`(I did not want your proposal ${kind}.)`); }}>{t("Dismiss")}</Button><Button variant="primary" disabled={state === "busy"} onClick={approve}>{state === "busy" ? t("Please wait…") : button}</Button></div>}
      </div>
    </section>
  );
}

/** Today's summary, written once a day. Until the AI answers, or if it is busy, the portal's own facts are shown. */
export function BriefCard({ me, facts }: { me: Me; facts: string[] }) {
  const [brief, setBrief] = useState<{ text: string; writtenAt: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  async function load(refresh: boolean) {
    setBusy(true);
    setError("");
    await api<{ text: string; writtenAt: string }>("POST", "/assistant/brief", { language, refresh }, { retry: false, timeout: 118_000 }).then(setBrief, (e) => setError(errorText(e)));
    setBusy(false);
  }
  useEffect(() => void load(false), []);
  const written = brief?.text.replace(/\*\*/g, "").split("\n").map((line) => line.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
  const lines = written?.length ? written : facts;
  return (
    <Card title={t("Today in short")} icon={<Sparkles size={16} />} tone="dark" delay={80} action={
      <Button disabled={busy} onClick={() => void load(true)} aria-label={t("Write a new summary")} title={t("Write a new summary")} className="size-10 p-0!"><RefreshCw size={16} className={busy ? "animate-spin" : undefined} /></Button>
    }>
      <ul dir="auto" className="space-y-2 text-sm leading-relaxed">{lines.map((line, i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-gold" /><span className="min-w-0 break-words">{line}</span></li>)}</ul>
      <p role="status" className="mt-3 text-xs text-muted">{[
        busy ? t("The AI is writing a summary…") : error,
        brief && t("Written by AI at {writtenAt}", { writtenAt: clock(brief.writtenAt, me.user.timezone) }),
      ].filter(Boolean).join(" ")}</p>
    </Card>
  );
}
