/** People who asked: the daily record, the Command Centre, and what the owner's phone says. */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { setup } from "./setup.js";

const { db, call, owner, gym } = await setup("leisure_test_inquiries");
const { addDays, toDate, todayIn, zonedTime } = await import("../server/modules/dates.js");
const { dayNews } = await import("../server/modules/news.js");
after(() => db.$disconnect());
const today = todayIn("Asia/Dubai");
const get = async (path: string) => (await call("GET", path, { cookie: owner })).data;

test("inquiries: entered, counted per day, told to the owner's phone, changed and deleted", async () => {
  const add = (body: object) => call("POST", "/inquiries", { cookie: owner, body: { source: "Walk-in", ...body } });
  assert.equal((await add({ name: "A" })).status, 400);
  assert.equal((await add({ name: "Omar", source: "Pigeon" })).status, 400);
  assert.equal((await add({ name: "Omar", askedOn: addDays(today, 1) })).status, 400);
  const { id } = (await add({ name: "Omar Aziz", phone: "050 111 2222", interest: "Monthly plan", notes: "Evenings" })).data;
  await add({ name: "Hina", phone: "", source: "Instagram", askedOn: addDays(today, -2) });
  const rows = await get("/inquiries");
  assert.deepEqual(rows.map((i: any) => [i.name, i.phone, i.askedOn, i.status, i.source]), [["Omar Aziz", "050 111 2222", today, "OPEN", "Walk-in"], ["Hina", null, addDays(today, -2), "OPEN", "Instagram"]]);
  assert.equal(rows[0].companyId, undefined);
  const { inquiries } = await get("/dashboard");
  assert.deepEqual([inquiries.today, inquiries.open, inquiries.days[6], inquiries.days[4].count, inquiries.latest.map((i: any) => i.name)], [1, 2, { day: today, count: 1 }, 1, ["Omar Aziz"]]);

  const phone = async () => (await get("/news")).news.filter((n: any) => n.title.startsWith("New inquiry")).map((n: any) => [n.title, n.body]).sort();
  assert.deepEqual(await phone(), [["New inquiry: Hina", "Instagram"], ["New inquiry: Omar Aziz", "050 111 2222 · Monthly plan · Evenings · Walk-in"]]);
  assert.equal((await call("PUT", `/inquiries/${id}/status`, { cookie: owner, body: { status: "MAYBE" } })).status, 400);
  assert.equal((await call("PUT", `/inquiries/${id}/status`, { cookie: owner, body: { status: "JOINED" } })).status, 200);
  assert.deepEqual((await phone()).map((n: any) => n[0]), ["New inquiry: Hina"]);
  assert.equal((await call("PUT", `/inquiries/${id}`, { cookie: owner, body: { name: "Omar Aziz Khan", source: "WhatsApp" } })).status, 200);
  const changed = (await get("/inquiries")).find((i: any) => i.id === id);
  assert.deepEqual([changed.name, changed.phone, changed.status], ["Omar Aziz Khan", null, "JOINED"]);
  assert.equal((await call("DELETE", `/inquiries/${id}`, { cookie: owner })).status, 200);
  assert.equal((await call("DELETE", `/inquiries/${id}`, { cookie: owner })).status, 404);
  assert.equal((await get("/inquiries")).length, 1);
});

test("every morning the phone says whose plan ends today and who still has to pay", async () => {
  const add = (name: string, end: string, price: number, more: object = {}) => db.client.create({ data: { companyId: gym, name, joinedOn: toDate(addDays(today, -40)), ...more, subscriptions: { create: { company: { connect: { id: gym } }, planName: "Monthly", price, startDate: toDate(addDays(today, -40)), endDate: toDate(end) } } } });
  const zain = await add("Zain", today, 0);
  await add("Sana", addDays(today, 5), 300);
  await add("Bilal", today, 200);
  await add("Gone", today, 900, { status: "INACTIVE" });
  // Renewed already: nothing ends today.
  const renewed = await add("Renewed", today, 0);
  await db.subscription.create({ data: { companyId: gym, clientId: renewed.id, planName: "Monthly", price: 0, startDate: toDate(addDays(today, 1)), endDate: toDate(addDays(today, 30)) } });
  const company = await db.company.findUniqueOrThrow({ where: { id: gym } });
  const at = (time: string, day = today) => dayNews(company, zonedTime(day, time, company.timezone));
  assert.deepEqual(await at("07:59"), []);
  const said = await at("08:00");
  assert.deepEqual(said.map((n) => [n.title, n.body]), [["2 plans end today", "Bilal, Zain. Ask them to renew."], ["2 clients still have to pay", "Sana AED 300.00, Bilal AED 200.00. Together AED 500.00."]]);
  // The same all day, so the phone shows it once; new the next morning.
  assert.deepEqual((await at("20:00")).map((n) => n.id), said.map((n) => n.id));
  const next = await at("09:00", addDays(today, 1));
  assert.deepEqual([next.map((n) => n.title), next.some((n) => said.some((s) => s.id === n.id))], [["2 clients still have to pay"], false]);
  assert.deepEqual((await dayNews({ ...company, disabledModules: ["payments"] }, zonedTime(today, "10:00", company.timezone))).map((n) => n.title), ["2 plans end today"]);
  await db.client.delete({ where: { id: zain.id } });
  assert.equal((await at("08:00"))[0].title, "1 plan ends today");
});
