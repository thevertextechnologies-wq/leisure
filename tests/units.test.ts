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
  assert.equal(enabledModules([]).length, moduleList.length);
  assert.ok(!enabledModules(["payments", "gone"]).includes("payments"));
});
