/**
 * Keeps the linked phones connected, sends what waits and takes in what clients write.
 * It needs a server that runs all the time (server/main.ts), and works on being woken instead of asking the
 * database every few seconds. There is no AI here: only the owner answers.
 */
import { randomUUID } from "node:crypto";
import type { AuthenticationState, SignalDataTypeMap, WAMessage, WASocket } from "baileys";
import { db } from "../db.js";
import { contentOf } from "./content.js";
import { forgetKeys, readKeys, writeKeys } from "./keys.js";
import { holdsLinks, linked, setLink, takeOver, unlinked } from "./link.js";
import { claim, nextMessage, releaseStuck, saveArrived, saveDelivery, sentText, settle } from "./messages.js";
import { isDaytime, queueReminders } from "./reminders.js";
import { worker } from "./state.js";

/** Only ids and states: never a number, a name or a message. */
const say = (event: string, data: object = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), log: "whatsapp", event, ...data }));
const reason = (e: unknown) => (e instanceof Error ? e.name : "error");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Between two reminders: a number that writes to many people within seconds looks like spam to WhatsApp. */
const reminderGap = () => 20_000 + Math.random() * 25_000;
const LOOK_FOR_REMINDERS_MS = 30 * 60_000;

type Session = { companyId: string; timezone: string; sock: WASocket | null; open: boolean; ended: boolean; tries: number; since: number; sending: boolean; again: boolean; nextReminder: number; checked: Set<string> };

/** Starts the worker. Returns how to stop it. */
export async function startWorker() {
  const { default: makeWASocket, BufferJSON, DisconnectReason, initAuthCreds, makeCacheableSignalKeyStore, proto, generateMessageIDV2, normalizeMessageContent, isLidUser, isPnUser, jidDecode } = await import("baileys");
  // The library's own log holds numbers, so only its errors are kept, as a count of what kind.
  const logger = { level: "silent", child: () => logger, trace() {}, debug() {}, info() {}, warn() {}, error() {} } as unknown as Parameters<typeof makeCacheableSignalKeyStore>[1] & object;
  const instance = randomUUID();
  const sessions = new Map<string, Session>();
  let closing = false;

  async function loadAuth(companyId: string, ended: () => boolean): Promise<AuthenticationState & { save: () => Promise<void> }> {
    const pack = (value: unknown) => JSON.stringify(value, BufferJSON.replacer);
    const unpack = (value: string) => JSON.parse(value, BufferJSON.reviver);
    const saved = (await readKeys(companyId, ["creds"])).get("creds");
    // Leftovers of an older link would only confuse a new one.
    if (!saved) await forgetKeys(companyId);
    const creds = saved ? unpack(saved) : initAuthCreds();
    return {
      creds,
      keys: makeCacheableSignalKeyStore({
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const rows = await readKeys(companyId, ids.map((id) => `${type}:${id}`));
          const out: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            const text = rows.get(`${type}:${id}`);
            if (text === undefined) continue;
            const value = unpack(text);
            out[id] = type === "app-state-sync-key" ? (proto.Message.AppStateSyncKeyData.fromObject(value) as unknown as SignalDataTypeMap[T]) : value;
          }
          return out;
        },
        set: async (data) => {
          if (ended()) return;
          await writeKeys(companyId, Object.fromEntries(Object.entries(data).flatMap(([type, rows]) => Object.entries(rows ?? {}).map(([id, value]) => [`${type}:${id}`, value ? pack(value) : null]))));
        },
      }, logger),
      save: () => writeKeys(companyId, { creds: pack(creds) }),
    };
  }

  /** WhatsApp often hides the number behind an id of its own ("lid"). */
  async function numberOf(s: Session, ...jids: (string | null | undefined)[]) {
    const lid = jids.find((j) => j && isLidUser(j));
    const jid = jids.find((j) => j && isPnUser(j)) ?? (lid ? await s.sock?.signalRepository.lidMapping.getPNForLID(lid) : null);
    return (jid && jidDecode(jid)?.user) || null;
  }

  async function arrived(s: Session, m: WAMessage) {
    const at = new Date(Number(m.messageTimestamp ?? 0) * 1000);
    // What was written before the phone was linked stays private.
    if (!m.key.id || !m.message || at.getTime() < s.since - 60_000) return;
    const content = contentOf(normalizeMessageContent(m.message));
    const number = content && (await numberOf(s, m.key.remoteJid, m.key.remoteJidAlt));
    if (!content || !number) return;
    if (await saveArrived(s.companyId, { number, waId: m.key.id, fromMe: !!m.key.fromMe, at, ...content })) say(m.key.fromMe ? "sent from the phone" : "message", { company: s.companyId });
  }

  async function send(s: Session, m: NonNullable<Awaited<ReturnType<typeof nextMessage>>>) {
    const sock = s.sock!;
    const jid = `${m.number}@s.whatsapp.net`;
    const waId = m.waId ?? generateMessageIDV2(sock.user?.id);
    if (!(await claim(m.id, waId))) return;
    try {
      if (!s.checked.has(m.number)) {
        const [check] = (await sock.onWhatsApp(jid)) ?? [];
        if (!check?.exists) {
          await settle(m.id, "FAILED");
          return say("not on WhatsApp", { company: s.companyId });
        }
        s.checked.add(m.number);
      }
      await sock.sendPresenceUpdate("composing", jid).catch(() => {});
      await pause(600 + Math.min(2000, m.body.length * 8));
      await sock.sendMessage(jid, { text: m.body }, { messageId: waId });
      await settle(m.id, "SENT");
      say("sent", { company: s.companyId, reminder: m.reminder });
    } catch (e) {
      // Without a connection it waits. The same id is used again, so it cannot arrive twice.
      await settle(m.id, s.open ? "FAILED" : "PENDING");
      say("not sent", { company: s.companyId, problem: reason(e) });
    }
    if (m.reminder) s.nextReminder = Date.now() + reminderGap();
  }
  /** Everything that waits, one after another. An answer of the owner goes before the reminders. */
  async function sendWaiting(s: Session) {
    // Something new came while the last look was still on its way.
    if (s.sending) s.again = true;
    if (s.sending || !s.open) return;
    s.sending = true;
    try {
      while (s.open && !closing) {
        s.again = false;
        const m = await nextMessage(s.companyId);
        if (!m && s.again) continue;
        if (!m) break;
        if (m.reminder && !isDaytime(s.timezone)) break;
        if (m.reminder && Date.now() < s.nextReminder) await pause(Math.min(3000, s.nextReminder - Date.now()));
        else await send(s, m);
      }
    } catch (e) {
      say("sending failed", { company: s.companyId, problem: reason(e) });
    }
    s.sending = false;
  }
  async function remind(s: Session) {
    const added = await queueReminders(s.companyId);
    if (added) say("reminders", { company: s.companyId, added });
    await sendWaiting(s);
  }

  async function start(companyId: string, tries = 0) {
    const link = await db.whatsAppLink.findUnique({ where: { companyId }, include: { company: { select: { timezone: true } } } });
    if (!link || closing || sessions.has(companyId)) return;
    const s: Session = { companyId, timezone: link.company.timezone, sock: null, open: false, ended: false, tries, since: link.connectedAt?.getTime() ?? Date.now(), sending: false, again: false, nextReminder: 0, checked: new Set() };
    sessions.set(companyId, s);
    let auth: Awaited<ReturnType<typeof loadAuth>>;
    try {
      auth = await loadAuth(companyId, () => s.ended);
    } catch (e) {
      say("login unreadable", { company: companyId, problem: reason(e) });
      sessions.delete(companyId);
      // A database that did not answer is no reason to throw the login away.
      if (reason(e).startsWith("Prisma")) return later(companyId, tries);
      return void (await unlinked(companyId, "The saved login could not be read. Please scan the QR code again."));
    }
    if (s.ended) return;
    const personal = (jid: string) => !!(isPnUser(jid) || isLidUser(jid));
    const sock = makeWASocket({
      auth, logger, markOnlineOnConnect: false, syncFullHistory: false,
      // The start of the history keeps the link stable; nothing of it is saved.
      shouldSyncHistoryMessage: ({ syncType }) => syncType !== proto.HistorySync.HistorySyncType.FULL,
      // Groups, status and channels are none of the portal's business.
      shouldIgnoreJid: (jid) => !personal(jid),
      getMessage: async (key) => {
        const text = key.id ? await sentText(companyId, key.id) : undefined;
        return text ? { conversation: text } : undefined;
      },
    });
    s.sock = sock;
    /** One after another, in the order they came. */
    let queue = Promise.resolve();
    const inOrder = (work: () => Promise<unknown>) => { queue = queue.then(async () => { if (!s.ended) await work(); }).catch((e) => say("not saved", { company: companyId, problem: reason(e) })); };
    let saving = Promise.resolve();
    sock.ev.on("creds.update", () => { saving = saving.then(() => (s.ended ? undefined : auth.save())).catch((e) => say("login not saved", { company: companyId, problem: reason(e) })); });
    sock.ev.on("messages.upsert", ({ messages }) => { for (const m of messages) if (m.key.remoteJid && personal(m.key.remoteJid)) inOrder(() => arrived(s, m)); });
    sock.ev.on("messages.update", (updates) => {
      for (const { key, update } of updates) {
        const news = update.status == null ? undefined : ({ 0: "FAILED", 2: "SENT", 3: "DELIVERED", 4: "READ", 5: "READ" } as const)[update.status as 0 | 2 | 3 | 4 | 5];
        if (key.fromMe && key.id && news) inOrder(() => saveDelivery(companyId, key.id!, news));
      }
    });
    sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
      if (s.ended) return;
      try {
        if (qr) await setLink(companyId, "SCAN", { qr });
        if (connection === "open") {
          const problem = await linked(companyId, jidDecode(sock.user?.id)?.user ?? "");
          if (problem) return void (await stop(s, true, problem));
          await releaseStuck(companyId);
          s.open = true;
          s.tries = 0;
          say("linked", { company: companyId });
          void remind(s).catch((e) => say("reminders failed", { company: companyId, problem: reason(e) }));
        }
        if (connection === "close") {
          s.open = false;
          s.ended = true;
          await saving;
          sessions.delete(companyId);
          const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          say("closed", { company: companyId, code });
          if (code === DisconnectReason.loggedOut) return void (await unlinked(companyId, "The phone ended the link. Scan the QR code to link it again."));
          if (code === DisconnectReason.forbidden) return void (await unlinked(companyId, "WhatsApp refused this number. Check WhatsApp on the phone: the number may be blocked."));
          if (!auth.creds.me) {
            await forgetKeys(companyId);
            return void (await setLink(companyId, "OFF", { problem: "The QR code was not scanned in time. Please try again." }));
          }
          // Right after the scan, WhatsApp always asks for one new start.
          if (code === DisconnectReason.restartRequired) return void startSafely(companyId, 0);
          await setLink(companyId, "RECONNECTING");
          later(companyId, s.tries);
        }
      } catch (e) {
        say("link failed", { company: companyId, problem: reason(e) });
        if (s.ended) later(companyId, s.tries);
      }
    });
  }
  const later = (companyId: string, tries: number) => void setTimeout(() => startSafely(companyId, tries + 1), Math.min(5 * 60_000, 2000 * 2 ** tries));
  function startSafely(companyId: string, tries = 0) {
    (async () => {
      if (closing) return;
      if (!(await holdsLinks(instance))) return void say("another server has taken over");
      await start(companyId, tries);
    })().catch((e) => { sessions.delete(companyId); say("start failed", { company: companyId, problem: reason(e) }); later(companyId, tries); });
  }
  /** Ends the connection. With `forget`, the phone also removes this device and the login is deleted. */
  async function stop(s: Session, forget: boolean, problem: string | null = null) {
    s.ended = true;
    s.open = false;
    sessions.delete(s.companyId);
    if (!forget) return void (await s.sock?.end(undefined));
    await Promise.race([s.sock?.logout().catch(() => {}), pause(8000)]);
    await unlinked(s.companyId, problem);
  }

  /** Does what the portal asked for: new links, ended links and waiting messages. */
  async function look() {
    for (const link of await db.whatsAppLink.findMany({ where: { status: { in: ["WAITING", "STOPPING"] } } })) {
      const s = sessions.get(link.companyId);
      if (link.status === "WAITING") {
        if (!s) startSafely(link.companyId);
      } else if (s) await stop(s, true);
      // Linked, but without a connection right now: the phone cannot be told.
      else await unlinked(link.companyId, link.number ? "Also remove this device on the phone, under Linked devices." : null);
    }
    for (const s of sessions.values()) if (s.open) void remind(s).catch((e) => say("reminders failed", { problem: reason(e) }));
  }
  let looking = Promise.resolve();
  const wake = () => { looking = looking.then(() => (closing ? undefined : look())).catch((e) => say("look failed", { problem: reason(e) })); };

  await takeOver(instance);
  // Whatever was linked before the restart, and what was asked for meanwhile.
  for (const link of await db.whatsAppLink.findMany({ where: { status: { in: ["CONNECTED", "RECONNECTING", "SCAN"] } } })) startSafely(link.companyId);
  worker.wake = wake;
  wake();
  const timer = setInterval(() => { if (sessions.size) wake(); }, LOOK_FOR_REMINDERS_MS);
  say("ready");

  return async () => {
    closing = true;
    worker.wake = null;
    clearInterval(timer);
    await Promise.race([Promise.all([...sessions.values()].map((s) => stop(s, false).catch(() => {}))), pause(5000)]);
  };
}
