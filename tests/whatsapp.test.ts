/** WhatsApp without WhatsApp: reminders, chats and the saved login. The connection itself needs a real phone. */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { reminderText, whatsAppNumber } from "../shared/whatsapp.js";
import { setup } from "./setup.js";

const { db, call, owner, gym } = await setup("leisure_test_whatsapp");
const { addDays, toDate, todayIn } = await import("../server/modules/dates.js");
const { mayWake, worker } = await import("../server/whatsapp/state.js");
const { linked, unlinked } = await import("../server/whatsapp/link.js");
const { readKeys, writeKeys } = await import("../server/whatsapp/keys.js");
const { claim, nextMessage, releaseStuck, saveArrived, saveDelivery, settle } = await import("../server/whatsapp/messages.js");
const { queueReminders } = await import("../server/whatsapp/reminders.js");
after(() => db.$disconnect());

const zone = "Asia/Dubai";
const today = todayIn(zone);
const get = async (path: string) => (await call("GET", path, { cookie: owner })).data;
const post = (path: string, body?: unknown, method = "POST") => call(method, path, { cookie: owner, body });
/** A client whose membership ends in so many days. */
async function client(name: string, phone: string | null, endsIn: number, extra: { price?: number; paid?: number; status?: "INACTIVE" } = {}) {
  const row = await db.client.create({ data: { companyId: gym, name, phone, status: extra.status, joinedOn: toDate(today), subscriptions: { create: { planName: "Monthly", price: extra.price ?? 350, startDate: toDate(addDays(today, endsIn - 29)), endDate: toDate(addDays(today, endsIn)) } } } });
  await db.creditEntry.create({ data: { companyId: gym, clientId: row.id, amount: extra.paid ?? (extra.price ?? 350) * 100, reason: "Test", byName: "Test" } });
  return row.id;
}
/** Makes it any time of the day, so the test does not depend on when it runs. */
const at = async (time: string, work: () => Promise<void>) => {
  const real = Date.now;
  const start = Date.parse(`${today}T${time}:00+04:00`);
  const RealDate = Date;
  globalThis.Date = class extends RealDate { constructor(...args: any[]) { super(...((args.length ? args : [start]) as [number])); } static now() { return start; } } as DateConstructor;
  try { await work(); } finally { globalThis.Date = RealDate; Date.now = real; }
};

test("phone numbers become what WhatsApp needs, however they are typed", () => {
  for (const text of ["0501234567", "+971 50 123 4567", "00971501234567", "971501234567", "50 123 4567", "+971 (0)50-123-4567"]) assert.equal(whatsAppNumber(text, "AE"), "971501234567", text);
  assert.equal(whatsAppNumber("0300 1234567", "PK"), "923001234567");
  assert.equal(whatsAppNumber("+92 300 1234567", "AE"), "923001234567");
  assert.equal(whatsAppNumber("+447700900123", "AE"), "447700900123");
  for (const text of [null, "", "12345", "04 123 4567", "0501", "no phone"]) assert.equal(whatsAppNumber(text, "AE"), null, String(text));
});

test("the reminder names the client, the plan, the amount and the day", () => {
  const text = reminderText({ name: "Zara Ahmed", organization: "The Gym", plan: "3 months", currency: "AED", amount: 90050, owed: 0, on: "2027-01-05" });
  for (const part of ["Hello Zara,", "The Gym", "3 months", "AED 900.50", "due tomorrow, 05-Jan-2027"]) assert.ok(text.includes(part), part);
  assert.ok(!text.includes("still open"));
  assert.ok(reminderText({ name: "Z", organization: "G", plan: "Monthly", currency: "AED", amount: 100, owed: 5000, on: "2027-01-05" }).includes("AED 50.00 is also still open"));
});

test("without the always-running server nothing can be linked or sent", async () => {
  assert.match((await get("/whatsapp")).serverProblem, /Set WHATSAPP_URL/);
  assert.equal((await post("/whatsapp/link")).status, 409);
  assert.equal(await db.whatsAppLink.count(), 0);
});

test("a portal on Vercel wakes the server on Railway, and nobody else can", async () => {
  const real = globalThis.fetch;
  const calls: string[] = [];
  let answer = 401;
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    const headers = new Headers(init.headers);
    assert.ok(mayWake(headers.get("authorization")!));
    assert.ok(!headers.get("authorization")!.includes(process.env.AUTH_SECRET!));
    calls.push(`${init.method} ${url}`);
    return new Response(null, { status: answer });
  }) as typeof fetch;
  process.env.WHATSAPP_URL = "wa.example.com/";
  try {
    assert.equal((await post("/whatsapp/link")).status, 409, "another AUTH_SECRET there");
    assert.match((await get("/whatsapp")).serverProblem, /AUTH_SECRET/);
    answer = 404;
    assert.match((await get("/whatsapp")).serverProblem, /does not answer/);
    answer = 204;
    for (const pasted of ['"https://wa.example.com"', "http://wa.example.com/", " wa.example.com/ "]) {
      process.env.WHATSAPP_URL = pasted;
      assert.equal((await get("/whatsapp")).serverProblem, null);
      assert.equal((await post("/whatsapp/link")).status, 200);
      assert.equal(calls.at(-1), "POST https://wa.example.com/whatsapp/wake", pasted);
    }
    await db.whatsAppLink.deleteMany();
    calls.length = 0;
    assert.equal((await post("/whatsapp/link")).status, 200);
    assert.deepEqual(calls, ["POST https://wa.example.com/whatsapp/wake"]);
  } finally {
    globalThis.fetch = real;
    delete process.env.WHATSAPP_URL;
    await db.whatsAppLink.deleteMany();
  }
  for (const wrong of [undefined, "", "Bearer ", `Bearer ${process.env.AUTH_SECRET}`]) assert.equal(mayWake(wrong), false);
});

test("linking: asked for once, one number for one organization, the login encrypted", async () => {
  let woken = 0;
  worker.wake = () => { woken++; };
  assert.equal((await post("/whatsapp/link")).status, 200);
  await post("/whatsapp/link");
  assert.equal(woken, 2);
  assert.equal((await get("/whatsapp")).status, "WAITING");
  assert.deepEqual(await get("/whatsapp/link"), { linked: false });
  await writeKeys(gym, { creds: "very secret", "session:1": "one" });
  await writeKeys(gym, { "session:1": "two", "session:2": null });
  assert.deepEqual([...(await readKeys(gym, ["creds", "session:1", "session:2"]))].sort(), [["creds", "very secret"], ["session:1", "two"]]);
  const rows = await db.whatsAppKey.findMany();
  assert.ok(rows.every((r) => !Buffer.from(r.value).toString("latin1").includes("secret")));
  // A row that is moved to another place cannot be read.
  await db.whatsAppKey.update({ where: { companyId_name: { companyId: gym, name: "session:1" } }, data: { name: "session:9" } });
  await assert.rejects(readKeys(gym, ["session:9"]));

  assert.equal(await linked(gym, "971500000001"), null);
  const other = await db.company.create({ data: { name: "Other", whatsApp: { create: { status: "SCAN" } } } });
  assert.match((await linked(other.id, "971500000001"))!, /another organization/);
  const state = await get("/whatsapp");
  assert.deepEqual(await get("/whatsapp/link"), { linked: true });
  assert.deepEqual([state.status, state.number, state.qr], ["CONNECTED", "971500000001", null]);
});

test("reminders go once, to those whose payment is due tomorrow, at the chosen hour", async () => {
  const due = await client("Zara Ahmed", "0501234567", 0);
  await client("Later", "0501234568", 1);
  await client("Yesterday", "0501234569", -1);
  await client("No Phone", null, 0);
  await client("Left", "0501234570", 0, { status: "INACTIVE" });
  await client("Paid Ahead", "0501234571", 0, { paid: 70000 });
  const owes = await client("Half Paid", "0501234572", 0, { paid: 10000 });
  const renewed = await client("Renewed", "0501234573", 0);
  await db.subscription.create({ data: { companyId: gym, clientId: renewed, planName: "Monthly", price: 350, startDate: toDate(addDays(today, 1)), endDate: toDate(addDays(today, 30)) } });

  const { coming } = await get("/whatsapp");
  assert.deepEqual(coming.map((r: any) => [r.client.name, r.hasNumber]), [["Half Paid", true], ["No Phone", false], ["Zara Ahmed", true], ["Later", true]]);
  await at("09:59", async () => { assert.equal(await queueReminders(gym), 0, "too early"); });
  await at("21:00", async () => { assert.equal(await queueReminders(gym), 0, "too late"); });
  await at("10:00", async () => {
    await post("/whatsapp/settings", { remindersOn: false, remindAt: "10:00" }, "PUT");
    assert.equal(await queueReminders(gym), 0, "switched off");
    await post("/whatsapp/settings", { remindersOn: true, remindAt: "10:00" }, "PUT");
    assert.deepEqual(await Promise.all([queueReminders(gym), queueReminders(gym)]).then((n) => n[0] + n[1]), 2);
    assert.equal(await queueReminders(gym), 0, "nobody is reminded twice");
  });
  const messages = await db.whatsAppMessage.findMany({ orderBy: { client: { name: "asc" } } });
  assert.deepEqual(messages.map((m) => m.clientId), [owes, due]);
  assert.match(messages[0].body, /AED 250\.00 is also still open/);
  assert.match(messages[1].body, /AED 350\.00 for your membership \(Monthly\) is due tomorrow/);
  assert.equal((await post("/whatsapp/settings", { remindersOn: true, remindAt: "03:00" }, "PUT")).status, 400, "not at night");
});

test("what the owner writes goes out before the reminders, and each message once", async () => {
  const zara = await db.client.findFirstOrThrow({ where: { name: "Zara Ahmed" } });
  assert.equal((await post(`/whatsapp/chats/${zara.id}/messages`, { body: "  Hello  " })).status, 200);
  const none = await db.client.findFirstOrThrow({ where: { name: "No Phone" } });
  assert.equal((await post(`/whatsapp/chats/${none.id}/messages`, { body: "Hello" })).status, 400);
  const first = (await nextMessage(gym))!;
  assert.deepEqual([first.body, first.number, first.reminder], ["Hello", "971501234567", false]);
  assert.equal(await claim(first.id, "WA1"), true);
  assert.equal(await claim(first.id, "WA2"), false, "somebody else has it");
  // The server stopped in between: the same message goes out under the same id.
  await releaseStuck(gym);
  assert.equal((await nextMessage(gym))!.waId, "WA1");
  await claim(first.id, "WA1");
  await settle(first.id, "SENT");
  await saveDelivery(gym, "WA1", "READ");
  await saveDelivery(gym, "WA1", "DELIVERED");
  assert.equal((await db.whatsAppMessage.findUniqueOrThrow({ where: { id: first.id } })).delivery, "READ");
  const { companyId, messages } = await get("/whatsapp/sent");
  assert.deepEqual([companyId, messages.map((m: any) => [m.id, m.reminder, m.failed, m.client.name])], [gym, [[first.id, false, false, "Zara Ahmed"]]], "only what went out");

  // The phone hears of all organizations of the owner, and of nobody else's.
  const [mine, foreign] = await Promise.all(["Second", "Foreign"].map((name) => db.company.create({ data: { name } })));
  const { userId } = await db.organizationMember.findFirstOrThrow({ where: { companyId: gym, role: "OWNER" } });
  const membership = await db.organizationMember.create({ data: { companyId: mine.id, userId, role: "OWNER" } });
  for (const { id, name } of [mine, foreign]) {
    const someone = await db.client.create({ data: { companyId: id, name, joinedOn: toDate(today) } });
    await db.whatsAppMessage.create({ data: { companyId: id, clientId: someone.id, fromClient: false, body: "Hi", delivery: "SENT", at: new Date() } });
  }
  const everywhere = async () => (await get("/news")).news.filter((n: any) => /WhatsApp message sent/.test(n.title)).map((n: any) => n.title.split("to ")[1]).sort();
  assert.deepEqual(await everywhere(), ["Second", "Zara Ahmed"]);
  assert.equal((await get("/whatsapp/sent")).messages.length, 1);
  await db.organizationMember.update({ where: { id: membership.id }, data: { role: "MANAGER" } });
  assert.deepEqual(await everywhere(), ["Zara Ahmed"], "only as the owner");
  await db.company.deleteMany({ where: { id: { in: [mine.id, foreign.id] } } });
  assert.equal((await nextMessage(gym))!.reminder, true);
  // A day later "tomorrow" is wrong, so it no longer goes out.
  await db.$executeRaw`UPDATE "WhatsAppMessage" SET "reminderKey" = "clientId" || ':' || ${today} WHERE "reminderKey" IS NOT NULL`;
  assert.equal(await nextMessage(gym), null);
  assert.equal(await db.whatsAppMessage.count({ where: { delivery: "FAILED" } }), 2);
});

test("messages of clients arrive once, strangers are never saved", async () => {
  const zara = await db.client.findFirstOrThrow({ where: { name: "Zara Ahmed" } });
  const message = { number: "971501234567", waId: "IN1", fromMe: false, body: "Can I pay by card?", media: null, at: new Date() };
  assert.equal(await saveArrived(gym, message), true);
  assert.equal(await saveArrived(gym, message), false);
  assert.equal(await saveArrived(gym, { ...message, number: "971559999999", waId: "IN2" }), false);
  assert.equal(await db.whatsAppMessage.count({ where: { fromClient: true } }), 1);
  assert.equal((await get("/badges"))["/whatsapp"], 1);
  const [top] = await get("/whatsapp/chats");
  assert.deepEqual([top.name, top.unread, top.last.body], ["Zara Ahmed", 1, "Can I pay by card?"]);
  await post(`/whatsapp/chats/${zara.id}/read`);
  assert.equal((await get("/badges"))["/whatsapp"], 0);

  // Answered on the phone: it shows here, and what came before counts as read.
  await saveArrived(gym, { ...message, waId: "IN3", body: "?", at: new Date() });
  await saveArrived(gym, { ...message, waId: "OUT1", fromMe: true, body: "Yes", at: new Date(Date.now() + 5) });
  assert.equal((await get("/badges"))["/whatsapp"], 0);
  const { messages } = await get(`/whatsapp/chats/${zara.id}`);
  assert.deepEqual(messages.slice(-3).map((m: any) => [m.body, m.mine]), [["Can I pay by card?", false], ["?", false], ["Yes", true]]);
});

test("unlinking deletes the login and what still waits, and keeps the chats", async () => {
  const zara = await db.client.findFirstOrThrow({ where: { name: "Zara Ahmed" } });
  await post(`/whatsapp/chats/${zara.id}/messages`, { body: "Too late" });
  const before = await db.whatsAppMessage.count();
  assert.equal((await post("/whatsapp/link", undefined, "DELETE")).status, 200);
  assert.equal((await get("/whatsapp")).status, "STOPPING");
  await unlinked(gym);
  assert.equal(await db.whatsAppKey.count({ where: { companyId: gym } }), 0);
  assert.equal(await db.whatsAppMessage.count(), before);
  assert.equal(await nextMessage(gym), null);
  assert.equal((await post(`/whatsapp/chats/${zara.id}/messages`, { body: "Hello?" })).status, 409);
});
