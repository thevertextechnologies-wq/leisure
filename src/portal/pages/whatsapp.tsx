import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, BellRing, Check, CheckCheck, Clock, MessageCircle, Smartphone, TriangleAlert, Unplug } from "lucide-react";
import { renderSVG } from "uqr";
import { reminderTimes } from "../../../shared/whatsapp";
import { api, useApi, usePolling } from "../api";
import { t, tServer } from "../i18n";
import { inApp } from "../native";
import { Composer } from "../components/messages";
import { Alert, Avatar, Badge, Button, Card, Checkbox, cn, ConfirmModal, dateTime, day, Empty, Field, Form, Input, Loading, minor, PageHeader, Segmented, Select } from "../components/ui";
import { Link, navigate } from "../router";
import type { Me } from "../types";

type Delivery = "PENDING" | "SENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";
type State = {
  serverProblem: string | null; status: "WAITING" | "SCAN" | "CONNECTED" | "RECONNECTING" | "STOPPING" | "OFF"; qr: string | null; problem: string | null; number: string | null; connectedAt: string | null;
  remindersOn: boolean; remindAt: string;
  coming: { client: { id: string; name: string; photoUrl: string | null }; amount: number; on: string; sendOn: string; text: string; hasNumber: boolean; delivery: Delivery | null }[];
};
type Chat = { id: string; name: string; phone: string | null; photoUrl: string | null; canWrite: boolean; last: { body: string; media: string | null; fromClient: boolean; at: string } | null; unread: number };
type Thread = { client: { id: string; name: string; phone: string | null; photoUrl: string | null; canWrite: boolean }; hasOlder: boolean; messages: { id: string; body: string; media: string | null; mine: boolean; reminder: boolean; delivery: Delivery | null; at: string }[] };

const kinds: Record<string, string> = { VOICE: t("Voice message"), PHOTO: t("Photo"), VIDEO: t("Video"), FILE: t("File"), LOCATION: t("Location"), CONTACT: t("Contact"), STICKER: t("Sticker") };
const summary = (m: { body: string; media: string | null }) => [m.media && kinds[m.media], m.body].filter(Boolean).join(": ");

export function WhatsAppPage({ me, chatId }: { me: Me; chatId?: string }) {
  const { data, error, reload } = useApi<State>("/whatsapp", { every: 0 });
  const [view, setView] = useState<"chats" | "reminders" | "phone">("chats");
  const linked = data?.status === "CONNECTED" || data?.status === "RECONNECTING";
  usePolling(reload, data && !linked && data.status !== "OFF" ? 2 : 15, !linked);
  return (
    <>
      <div className={cn(chatId && "max-md:hidden")}>
        <PageHeader title="WhatsApp" subtitle={t("Only the owner sees this page")} action={linked && <Segmented label={t("View")} options={[["chats", t("Chats")], ["reminders", t("Reminders")], ["phone", t("Phone")]] as const} value={view} onChange={(next) => { setView(next); if (chatId) navigate("/whatsapp"); }} />} />
      </div>
      {!data ? <Loading error={error} /> : !linked ? <div className="grid items-start gap-5 lg:grid-cols-2">{inApp ? <LinkOnWebsite /> : <LinkCard state={data} onChanged={reload} />}<Reminders me={me} state={data} onChanged={reload} /></div>
        : view === "chats" ? <Chats me={me} chatId={chatId} state={data} />
        : view === "reminders" ? <Reminders me={me} state={data} onChanged={reload} wide />
        : <PhoneCard state={data} onChanged={reload} />}
    </>
  );
}

/** The app shows the chats, but the phone is linked on the website only. */
const LinkOnWebsite = () => (
  <Card title={t("WhatsApp is not linked")} icon={<Smartphone size={16} />} tone="dark">
    <p className="text-sm">{t("Open the portal in a browser on a computer and link WhatsApp there. After that, the chats and reminders appear here.")}</p>
  </Card>
);

function LinkCard({ state, onChanged }: { state: State; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setError("");
    await api(method, "/whatsapp/link").catch((e) => setError(e.message));
    setBusy(false);
    onChanged();
  };
  const steps = [t("Open WhatsApp on your phone."), t("Go to Settings, then Linked devices."), t("Press Link a device and scan this code.")];
  return (
    <Card title={t("Link your WhatsApp")} icon={<Smartphone size={16} />} tone="dark">
      <div className="space-y-4 text-sm">
        {error && <Alert>{error}</Alert>}
        {state.problem && <Alert>{tServer(state.problem)}</Alert>}
        {state.serverProblem ? <Alert>{tServer(state.serverProblem)}</Alert>
          : state.status === "OFF" ? (
            <>
              <p>{t("Scan one code with your phone. After that, clients' messages arrive here, you can answer from here or from your phone, and payment reminders go out by themselves.")}</p>
              <Button variant="primary" disabled={busy} onClick={() => change("POST")}><MessageCircle size={16} /> {t("Show the QR code")}</Button>
            </>
          ) : state.status === "STOPPING" ? <p role="status">{t("Ending the link…")}</p> : (
            <>
              <ol className="list-decimal space-y-1 ps-5">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
              <div className="mx-auto grid size-64 place-items-center rounded-3xl bg-white p-3 ring-1 ring-line">
                {state.qr ? <img alt={t("QR code for WhatsApp")} src={`data:image/svg+xml,${encodeURIComponent(renderSVG(state.qr, { border: 1 }))}`} className="size-full" /> : <span role="status" className="text-muted">{t("The code is coming…")}</span>}
              </div>
              <p className="text-center text-muted">{t("The code changes by itself every few seconds. This page notices when it is scanned.")}</p>
              <div className="text-center"><Button disabled={busy} onClick={() => change("DELETE")}>{t("Cancel")}</Button></div>
            </>
          )}
      </div>
    </Card>
  );
}

function PhoneCard({ state, onChanged }: { state: State; onChanged: () => void }) {
  const [ending, setEnding] = useState(false);
  return (
    <Card title={t("Linked phone")} icon={<Smartphone size={16} />} tone="dark" className="max-w-xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xl font-bold tabular-nums"><bdi dir="ltr">+{state.number}</bdi></p>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted">{state.status === "CONNECTED" ? <Badge tone="green">{t("Connected")}</Badge> : <Badge tone="gold">{t("Connecting again…")}</Badge>}{state.connectedAt && t("Since {date}", { date: day(state.connectedAt.slice(0, 10)) })}</p>
        </div>
        {!inApp && <Button variant="danger" onClick={() => setEnding(true)}><Unplug size={16} /> {t("Unlink")}</Button>}
      </div>
      <p className="mt-5 text-sm text-muted">{t("Only chats with your clients come here. Your other chats, groups and calls stay on your phone and are not saved.")}</p>
      {ending && <ConfirmModal title={t("Unlink WhatsApp")} done={t("WhatsApp is being unlinked")} confirmLabel={t("Unlink")} message={t("Clients get no more reminders, and new messages no longer arrive here. The chats so far stay.")} onClose={() => setEnding(false)} onConfirm={async () => { await api("DELETE", "/whatsapp/link"); setEnding(false); onChanged(); }} />}
    </Card>
  );
}

const deliveries: Record<Delivery, [string, "grey" | "green" | "red" | "gold"]> = { PENDING: [t("Waiting"), "gold"], SENDING: [t("Sending"), "gold"], SENT: [t("Sent"), "green"], DELIVERED: [t("Arrived"), "green"], READ: [t("Read"), "green"], FAILED: [t("Not sent"), "red"] };

function Reminders({ me, state, onChanged, wide }: { me: Me; state: State; onChanged: () => void; wide?: boolean }) {
  const [open, setOpen] = useState<string>();
  const settings = (
    <Card title={t("Payment reminders")} icon={<BellRing size={16} />} tone="gold">
      <Form key={`${state.remindersOn}${state.remindAt}`} submitLabel={t("Save")} done={t("Saved")} onSubmit={async (v) => { await api("PUT", "/whatsapp/settings", { remindersOn: v.remindersOn === "on", remindAt: v.remindAt }); onChanged(); }}>
        <p className="text-sm">{t("One day before a client's next payment is due, they get a WhatsApp message with their plan and the amount.")}</p>
        <Checkbox name="remindersOn" label={t("Send reminders by itself")} defaultChecked={state.remindersOn} />
        <Field label={t("Send at")} hint={t("With many clients on one day, the messages go out one by one, with a pause in between.")}><Select name="remindAt" defaultValue={state.remindAt}>{reminderTimes.map((time) => <option key={time}>{time}</option>)}</Select></Field>
      </Form>
    </Card>
  );
  const coming = (
    <Card title={t("Next reminders")} icon={<Clock size={16} />} tone="blue">
      {!state.coming.length ? <Empty>{t("No payment is due in the next days.")}</Empty> : (
        <ul className="divide-y divide-line">
          {state.coming.map((r) => (
            <li key={r.client.id} className="py-3 text-sm">
              <div className="flex items-start gap-3">
                <Avatar name={r.client.name} url={r.client.photoUrl} />
                <div className="min-w-0 flex-1"><Link href={`/clients/${r.client.id}`} className="block break-words font-semibold hover:underline">{r.client.name}</Link><span className="block text-xs text-muted">{t("Due {date}", { date: day(r.on) })}</span></div>
                <div className="shrink-0 text-end"><span className="block font-semibold tabular-nums">{minor(r.amount, me.user.currency)}</span>{r.delivery ? <Badge tone={deliveries[r.delivery][1]}>{deliveries[r.delivery][0]}</Badge> : !r.hasNumber ? <Badge tone="red">{t("No mobile number")}</Badge> : <span className="text-xs text-muted">{t("On {date}", { date: day(r.sendOn) })}</span>}</div>
              </div>
              <button type="button" aria-expanded={open === r.client.id} onClick={() => setOpen(open === r.client.id ? undefined : r.client.id)} className="mt-1 min-h-8 ps-13 text-xs font-semibold text-brand hover:underline">{open === r.client.id ? t("Hide the message") : t("Show the message")}</button>
              {open === r.client.id && <p dir="ltr" className="ms-13 mt-1 whitespace-pre-wrap break-words rounded-2xl bg-leaf-soft px-4 py-3 text-leaf-dark">{r.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
  return <div className={cn("grid items-start gap-5", wide && "lg:grid-cols-2")}>{settings}{coming}</div>;
}

function Chats({ me, chatId, state }: { me: Me; chatId?: string; state: State }) {
  const { data, error, reload } = useApi<Chat[]>("/whatsapp/chats", { every: 8, always: true });
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const found = (data ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone?.includes(q));
  const begun = found.filter((c) => c.last);
  // Everyone else shows only when looked for: a gym has hundreds of clients.
  const others = found.filter((c) => !c.last).slice(0, q ? 30 : 8);
  const row = (c: Chat) => (
    <li key={c.id}>
      <Link href={`/whatsapp/${c.id}`} aria-current={c.id === chatId ? "true" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-2.5 text-sm transition", c.id === chatId ? "bg-gold-soft" : "hover:bg-navy/5")}>
        <Avatar name={c.name} url={c.photoUrl} />
        <span className="min-w-0 flex-1"><span className={cn("block truncate", c.unread ? "font-bold" : "font-semibold")}>{c.name}</span><span className="block truncate text-muted">{c.last ? c.last.fromClient ? summary(c.last) : t("You: {text}", { text: summary(c.last) }) : <bdi>{c.phone}</bdi>}</span></span>
        {c.unread > 0 && c.id !== chatId && <span className="grid min-w-5 place-items-center rounded-full bg-brand px-1.5 text-xs font-bold text-silk">{c.unread}<span className="sr-only">{" "}{t("new")}</span></span>}
      </Link>
    </li>
  );
  return (
    <>
      {state.status === "RECONNECTING" && <div className="mb-4"><Alert>{t("The phone is connecting again. What you write now is sent as soon as it is back.")}</Alert></div>}
      <div className="glass grid h-[calc(100dvh-13.5rem)] min-h-96 animate-reveal overflow-hidden rounded-3xl max-md:h-[calc(100dvh-9rem)] max-sm:h-[calc(100dvh-15rem)] md:grid-cols-[19rem_1fr]">
        <aside className={cn("flex min-h-0 flex-col border-line md:border-e", chatId && "max-md:hidden")}>
          <div className="border-b border-line p-3"><Input aria-label={t("Find a client")} type="search" placeholder={t("Find a client")} value={search} onChange={(e) => setSearch(e.target.value)} className="mt-0!" /></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {!data ? <div className="p-2"><Loading error={error} /></div> : (
              <ul>
                {begun.map(row)}
                {others.length > 0 && <li className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">{t("Start a chat")}</li>}
                {others.map(row)}
                {!found.length && <li><Empty>{t("No clients match.")}</Empty></li>}
              </ul>
            )}
          </div>
        </aside>
        <section className={cn("min-h-0 min-w-0", !chatId && "max-md:hidden")}>
          {chatId ? <ThreadView key={chatId} me={me} id={chatId} onChanged={reload} />
            : <div className="grid h-full place-items-center p-6 text-center text-sm text-muted"><span><MessageCircle size={34} className="mx-auto mb-3 text-leaf" />{t("Choose a client to read and answer.")}</span></div>}
        </section>
      </div>
    </>
  );
}

function Ticks({ delivery }: { delivery: Delivery }) {
  const Icon = delivery === "FAILED" ? TriangleAlert : delivery === "DELIVERED" || delivery === "READ" ? CheckCheck : delivery === "SENT" ? Check : Clock;
  return <><Icon aria-hidden size={14} className={cn("inline", delivery === "READ" && "text-gold")} /><span className={delivery === "FAILED" ? "font-semibold" : "sr-only"}>{" "}{deliveries[delivery][0]}</span></>;
}

function ThreadView({ me, id, onChanged }: { me: Me; id: string; onChanged: () => void }) {
  const [take, setTake] = useState(50);
  const [latest, setLatest] = useState<Thread>();
  const { data: fresh, error, reload } = useApi<Thread>(`/whatsapp/chats/${id}?take=${take}`, { every: 4, always: true });
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => { if (fresh) setLatest(fresh); }, [fresh]);
  const data = fresh ?? latest;
  const lastId = data?.messages.at(-1)?.id;
  const lastTheirs = data?.messages.filter((m) => !m.mine).at(-1)?.id;
  useLayoutEffect(() => {
    if (atEnd.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [lastId]);
  // Seen here, so it no longer counts as new.
  useEffect(() => {
    if (lastTheirs && document.visibilityState === "visible") void api("POST", `/whatsapp/chats/${id}/read`).then(onChanged, () => {});
  }, [id, lastTheirs, onChanged]);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-line p-3">
        <Link href="/whatsapp" aria-label={t("All chats")} className="grid size-9 place-items-center rounded-full hover:bg-gold-soft md:hidden"><ArrowLeft size={18} className="rtl:-scale-x-100" /></Link>
        {data && <><Avatar name={data.client.name} url={data.client.photoUrl} /><span className="min-w-0 flex-1 text-sm"><Link href={`/clients/${id}`} className="block truncate font-semibold hover:underline">{data.client.name}</Link><span className="block truncate text-muted"><bdi>{data.client.phone}</bdi></span></span></>}
      </header>
      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="min-h-0 flex-1 overflow-y-auto p-4">
        {!data ? <Loading error={error} /> : (
          <>
            {data.hasOlder && <div className="mb-4 text-center"><Button onClick={() => setTake(take + 100)}>{t("Show older")}</Button></div>}
            {!data.messages.length && <Empty>{t("No messages yet. Say hello.")}</Empty>}
            <ul aria-live="polite" className="space-y-2">
              {data.messages.map((m) => (
                <li key={m.id} className={cn("flex", m.mine && "justify-end")}>
                  <div className={cn("max-w-[78%] rounded-3xl px-4 py-2.5 text-sm", m.mine ? "bg-navy text-silk" : "glass-inset bg-silk")}>
                    {m.reminder && <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gold"><BellRing size={12} />{t("Reminder")}</span>}
                    {m.media && <span className="block font-semibold">{kinds[m.media] ?? m.media}<span className="block text-xs font-normal opacity-75">{t("Open it on your phone.")}</span></span>}
                    {m.body && <span dir="auto" className="block whitespace-pre-wrap break-words">{m.body}</span>}
                    <span className={cn("mt-0.5 block text-end text-xs", m.mine ? "text-silk/70" : "text-muted")}>{dateTime(m.at, me.user.timezone)} {m.mine && m.delivery && <Ticks delivery={m.delivery} />}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {data && !data.client.canWrite ? <p className="border-t border-line p-4 text-sm text-muted">{t("This client has no mobile number that WhatsApp can use. Add it in their profile.")}</p>
        : <Composer className="border-t border-line p-3" placeholder={t("Write a message")} onSend={(body) => api("POST", `/whatsapp/chats/${id}/messages`, { body }).then(() => { atEnd.current = true; reload(); onChanged(); })} />}
    </div>
  );
}
