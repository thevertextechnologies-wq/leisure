/** Small rules on their own: no database, no network. */
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.AUTH_SECRET = "test-secret-".repeat(4);
const { addDays, dayIn, periodEnd, zonedTime } = await import("../server/modules/dates.js");
const { includedVat } = await import("../server/modules/payments.js");
const { deviceName } = await import("../server/auth/session.js");
const { passwordSchema, ownerPasswordSchema } = await import("../server/auth/passwords.js");
const { cardInput } = await import("../server/modules/boards.js");
const { paymentInput } = await import("../server/modules/payments.js");
const { positionInput } = await import("../server/modules/locations.js");
const { enabledModules, moduleList } = await import("../shared/config.js");

test("on Railway the address of a visitor cannot be made up", async () => {
  const { clientIp } = await import("../server/auth/rate-limit.js");
  const req = new Request("http://x", { headers: { "x-real-ip": "1.1.1.1", "x-vercel-forwarded-for": "6.6.6.6", "x-forwarded-for": "7.7.7.7" } });
  assert.equal(clientIp(req), "6.6.6.6");
  process.env.RAILWAY_ENVIRONMENT_ID = "x";
  assert.equal(clientIp(req), "1.1.1.1");
  delete process.env.RAILWAY_ENVIRONMENT_ID;
});

test("days: month ends, leap years, Dubai midnight", () => {
  assert.equal(periodEnd("2026-01-31", 1), "2026-02-28");
  assert.equal(periodEnd("2028-01-31", 1), "2028-02-29");
  assert.equal(periodEnd("2026-12-15", 12), "2027-12-14");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(zonedTime("2026-06-01", "00:00", "Asia/Dubai").toISOString(), "2026-05-31T20:00:00.000Z");
  assert.equal(dayIn(new Date("2026-05-31T20:00:00Z"), "Asia/Dubai"), "2026-06-01");
  assert.equal(dayIn(new Date("2026-05-31T19:59:59Z"), "Asia/Dubai"), "2026-05-31");
});

test("money: VAT inside the price, whole fils only", () => {
  assert.equal(includedVat(10500, 5), 500);
  assert.equal(includedVat(9999, 5), 476);
  assert.equal(includedVat(10500, 0), 0);
  const pay = (amount: unknown) => paymentInput.safeParse({ clientId: "c", amount, method: "CASH" }).success;
  assert.ok(pay(0.01) && pay(19.99) && pay(1_000_000));
  for (const bad of [0, -1, 1.005, 1_000_001, "5", NaN, Infinity, null]) assert.ok(!pay(bad), String(bad));
});

test("passwords: length, letter and digit, bcrypt's 72-byte limit", () => {
  const ok = (v: string) => passwordSchema.safeParse(v).success;
  assert.ok(ok("welcome123") && ok("پاسورڈa1x"));
  for (const bad of ["short1", "onlyletters", "12345678", `a1${"x".repeat(71)}`]) assert.ok(!ok(bad), bad);
  assert.ok(!ownerPasswordSchema.safeParse("welcome123").success);
});

test("devices are named so a person recognizes them", () => {
  assert.equal(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18.0 Mobile Safari/604.1"), "Safari on iPhone");
  assert.equal(deviceName("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/140 Safari/537.36 Edg/140"), "Edge on Windows");
  assert.equal(deviceName(null), "Browser");
});

test("cards and positions: limits hold", () => {
  const card = { title: "Fix shower", priority: "HIGH", assigneeIds: [], checklist: [] };
  assert.ok(cardInput.safeParse({ ...card, dueOn: "" }).success);
  assert.ok(!cardInput.safeParse({ ...card, dueOn: "2026-02-30" }).success);
  assert.ok(!cardInput.safeParse({ ...card, checklist: Array(51).fill({ text: "x", done: false }) }).success);
  const at = (latitude: number, longitude: number) => positionInput.safeParse({ latitude, longitude, accuracy: 10 }).success;
  assert.ok(at(25.08, 55.14));
  assert.ok(!at(91, 0) && !at(0, 181));
});

test("new modules are on until somebody turns them off", () => {
  assert.equal(enabledModules([], "GYM").length, moduleList.length + 1);
  assert.ok(!enabledModules(["payments", "gone"], "GYM").includes("payments"));
  // What the organization is about can't be switched off, and a store has nothing of a gym.
  assert.ok(enabledModules(["products"], "STORE").includes("products"));
  assert.ok(!enabledModules([], "GYM").includes("products"));
  for (const key of ["clients", "payments", "checkins", "classes", "training", "reports"] as const) assert.ok(!enabledModules([], "STORE").includes(key), key);
  for (const key of ["tickets", "tasks", "chat", "staff", "attendance", "announcements", "assistant"] as const) assert.ok(enabledModules([], "STORE").includes(key), key);
});

test("a receipt as PDF: every part is where the file says it is", async () => {
  const { pdfWithPicture } = await import("../src/portal/pdf.js");
  const text = Buffer.from(await pdfWithPicture(new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), 1400, 2000).arrayBuffer()).toString("latin1");
  const start = Number(/startxref\n(\d+)/.exec(text)![1]);
  assert.ok(text.startsWith("%PDF-1.4") && text.slice(start).startsWith("xref"));
  const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 5);
  offsets.forEach((at, i) => assert.ok(text.slice(at).startsWith(`${i + 1} 0 obj`)));
  assert.ok(text.includes("/Length 7 >>"));
});

test("dates are read the way people type them, day first", async () => {
  const { parseDay, periodEnd } = await import("../shared/dates.js");
  for (const text of ["25-Dec-2026", "25/12/2026", "25.12.26", "25 december 2026", "2026-12-25", " 25-dec-26 "]) assert.equal(parseDay(text), "2026-12-25", text);
  for (const text of ["31-Feb-2026", "12/25/2026", "25-Dec", "hello", "", "25-xyz-2026", "0-Jan-2026"]) assert.equal(parseDay(text), null, text);
  assert.equal(parseDay("5-جنوری-2027", ["جنوری"]), "2027-01-05");
  assert.deepEqual([1, 3, 6, 12].map((n) => periodEnd("2026-12-28", n)), ["2027-01-27", "2027-03-27", "2027-06-27", "2027-12-27"]);
});
