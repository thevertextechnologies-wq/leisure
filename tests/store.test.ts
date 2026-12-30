/** The online store: products, stock and sales. */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { setup } from "./setup.js";

const { db, call, raw, signIn, owner, gym } = await setup("leisure_test_store");
after(() => db.$disconnect());
const as = (cookie: string) => async (method: string, path: string, body?: unknown) => call(method, path, { cookie, body });
const me = as(owner);
const { companyId } = (await me("POST", "/organizations", { name: "Export Leftovers", country: "AE", kind: "STORE" })).data;
const shirt = { name: "Denim shirt", type: "Shirts", sku: "ds-01", size: "L", color: "Blue", price: 49.5, quantity: 5, lowAt: 2 };
const all = async () => (await me("GET", "/products")).data;
const { id } = (await me("POST", "/products", shirt)).data;
const stock = (kind: string, quantity: number, more: object = {}) => me("POST", `/products/${id}/stock`, { kind, quantity, ...more });
const left = async () => (await all()).find((p: { id: string }) => p.id === id).quantity;

test("a new organization can be a store: its own modules and dashboard", async () => {
  const { user } = (await me("GET", "/auth/me")).data;
  assert.equal(user.kind, "STORE");
  assert.ok(user.modules.includes("products") && user.modules.includes("tickets") && !user.modules.includes("clients") && !user.modules.includes("payments"));
  const d = (await me("GET", "/dashboard")).data;
  assert.deepEqual([d.clients, d.visits, d.income, d.growth, d.classes], [null, null, null, null, null]);
  assert.deepEqual([d.store.products, d.store.units, d.store.value, d.store.low], [1, 5, 24750, 0]);
  assert.equal((await me("GET", "/clients")).status, 403);
  assert.equal((await me("GET", "/notices")).data.unread, 0);
});

test("products: SKU in capitals and only once, wrong input is refused", async () => {
  assert.equal((await all())[0].sku, "DS-01");
  assert.equal((await all())[0].price, 4950);
  assert.equal((await me("POST", "/products", { ...shirt, sku: " DS-01 " })).status, 409);
  for (const bad of [{ sku: "" }, { name: "" }, { type: "" }, { price: -1 }, { price: 1.005 }, { quantity: -1 }, { quantity: 1.5 }, { price: "5" }]) assert.equal((await me("POST", "/products", { ...shirt, sku: "X", ...bad })).status, 400, JSON.stringify(bad));
  // The quantity can't be changed by editing: only through the stock history.
  assert.equal((await me("PUT", `/products/${id}`, { ...shirt, price: 60, quantity: 999 })).status, 200);
  assert.deepEqual([(await all())[0].price, await left()], [6000, 5]);
  // The same SKU is free in another organization.
  const other = await db.company.create({ data: { name: "Other", kind: "STORE" } });
  await db.product.create({ data: { companyId: other.id, name: "Same", type: "Shirts", sku: "DS-01", price: 1 } });
});

test("stock: sales, refunds, deliveries and counting keep the number and the money right", async () => {
  assert.equal((await stock("SOLD", 2, { price: 55.5, method: "ONLINE", note: "Order 12" })).data.quantity, 3);
  assert.equal((await stock("SOLD", 4)).status, 409);
  assert.match((await stock("SOLD", 4)).data.error, /^Only 3 left in stock$/);
  assert.equal((await stock("SOLD", 0)).status, 400);
  assert.equal((await stock("GIFT", 1)).status, 400);
  assert.equal((await stock("RETURNED", 1, { price: 55.5, method: "ONLINE" })).data.quantity, 4);
  assert.equal((await stock("RECEIVED", 10)).data.quantity, 14);
  assert.equal((await stock("DAMAGED", 1)).data.quantity, 13);
  assert.equal((await stock("COUNTED", 2)).data.quantity, 2);
  assert.equal((await stock("COUNTED", 2)).data.quantity, 2);
  assert.equal((await stock("SOLD", 1, { method: "CASH" })).data.quantity, 1);
  const rows = (await me("GET", `/stock?product=${id}`)).data;
  assert.deepEqual(rows.map((r: { kind: string; change: number; amount: number }) => [r.kind, r.change, r.amount]), [["SOLD", -1, 6000], ["COUNTED", -11, 0], ["DAMAGED", -1, 0], ["RECEIVED", 10, 0], ["RETURNED", 1, -5550], ["SOLD", -2, 11100], ["RECEIVED", 5, 0]]);
  assert.equal(rows.reduce((n: number, r: { change: number }) => n + r.change, 0), await left());

  const { store, alerts } = (await me("GET", "/dashboard")).data;
  assert.deepEqual(store.sales.today, { amount: 11550, units: 2 });
  assert.deepEqual(store.sales.month, { amount: 11550, units: 2 });
  assert.deepEqual(store.sales.days.at(-1).amount, 11550);
  assert.deepEqual(store.sales.months.at(-1).amount, 11550);
  assert.deepEqual(store.sales.methods.filter((m: { amount: number }) => m.amount), [{ method: "CASH", amount: 6000 }, { method: "ONLINE", amount: 5550 }]);
  assert.deepEqual([store.sales.best[0].units, store.low, store.out, store.running[0].quantity], [2, 1, 0, 1]);
  assert.ok(alerts.some((a: { title: string }) => a.title === "1 product running low"));
});

test("sales belong to the day of the store, not to the day in London", async () => {
  // 21:30 in London is already the next day in Dubai.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const { id: productId } = await db.product.create({ data: { companyId, name: "Night cap", type: "Accessories", sku: "NIGHT", price: 100, isActive: false } });
  const make = (at: string) => db.stockMovement.create({ data: { companyId, productId, kind: "SOLD", change: -1, amount: 100, method: "CARD", byName: "x", createdAt: new Date(at) } });
  const before = (await me("GET", "/dashboard")).data.store.sales.days;
  await make(`${yesterday}T19:59:00Z`);
  await make(`${yesterday}T20:01:00Z`);
  const days = (await me("GET", "/dashboard")).data.store.sales.days;
  assert.deepEqual([days[5].units - before[5].units, days[6].units - before[6].units], [1, 1]);
});

test("two people selling the last piece: only one can", async () => {
  await stock("COUNTED", 1);
  const answers = await Promise.all(Array.from({ length: 6 }, () => stock("SOLD", 1)));
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409, 409, 409, 409, 409]);
  assert.equal(await left(), 0);
});

test("a repeated sale after a lost connection counts once", async () => {
  await stock("COUNTED", 5);
  const send = () => raw("POST", `/products/${id}/stock`, owner, JSON.stringify({ kind: "SOLD", quantity: 1 }), { "idempotency-key": "sale-key-0123456789" });
  assert.deepEqual([(await send()).status, (await send()).status], [200, 200]);
  assert.equal(await left(), 4);
});

test("deleting: only without sales; a hidden product leaves the numbers", async () => {
  assert.equal((await me("DELETE", `/products/${id}`)).status, 409);
  await me("PUT", `/products/${id}`, { ...shirt, isActive: false });
  assert.equal((await me("GET", "/dashboard")).data.store.products, 0);
  const wrong = (await me("POST", "/products", { ...shirt, sku: "WRONG" })).data.id;
  assert.equal((await me("DELETE", `/products/${wrong}`)).status, 200);
  assert.equal(await db.stockMovement.count({ where: { productId: wrong } }), 0);
  await me("PUT", `/products/${id}`, shirt);
});

test("roles in a store: who may change products, and who sees sales", async () => {
  const cookies: Record<string, string> = {};
  for (const role of ["MANAGER", "RECEPTIONIST", "ACCOUNTANT", "STAFF"]) {
    const email = `${role.toLowerCase()}@store.local`;
    const staffId = (await me("POST", "/staff", { name: `${role} Person`, email })).data.id;
    assert.equal((await me("POST", `/staff/${staffId}/login`, { role, password: "welcome123" })).status, 200);
    const first = (await signIn(email, "welcome123")).cookie!;
    await call("POST", "/auth/change-password", { cookie: first, body: { currentPassword: "welcome123", newPassword: "teampass11" } });
    cookies[role] = first;
  }
  const can = async (role: string, method: string, path: string, body?: unknown) => (await as(cookies[role])(method, path, body)).status !== 403;
  for (const [role, change, sales] of [["MANAGER", true, true], ["RECEPTIONIST", true, true], ["ACCOUNTANT", false, true], ["STAFF", false, false]] as const) {
    assert.equal(await can(role, "GET", "/products"), true, role);
    assert.equal(await can(role, "POST", "/products", {}), change, role);
    assert.equal(await can(role, "POST", `/products/${id}/stock`, {}), change, role);
    assert.equal(await can(role, "GET", "/stock"), sales, role);
    assert.equal(!!(await as(cookies[role])("GET", "/dashboard")).data.store.sales, sales, role);
    assert.equal(await can(role, "DELETE", "/products/none"), role === "MANAGER", role);
  }
});

test("the kind can't change while there are clients or products", async () => {
  const details = { name: "Export Leftovers", country: "AE" };
  assert.equal((await me("PUT", "/organizations/current", { ...details, kind: "GYM" })).status, 409);
  assert.equal((await me("PUT", "/organizations/current", { ...details, country: "PK" })).status, 409);
  // Without a kind, as the older page sends it, nothing changes.
  assert.equal((await me("PUT", "/organizations/current", details)).status, 200);
  assert.equal((await me("GET", "/organizations/current")).data.kind, "STORE");

  const { id: membershipId } = await db.organizationMember.findFirstOrThrow({ where: { companyId: gym } });
  await me("POST", "/organizations/switch", { membershipId });
  assert.equal((await me("GET", "/products")).status, 403);
  await me("POST", "/clients", { name: "Zara" });
  assert.equal((await me("PUT", "/organizations/current", { name: "Gym", country: "AE", kind: "STORE" })).status, 409);
});
