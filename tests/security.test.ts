/** Attacks the API the way an outsider, a curious colleague or a client would. Every endpoint is covered by itself. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { SignJWT } from "jose";
import { OWNER_PASSWORD, setup } from "./setup.js";

const { db, raw, call, signIn, owner, gym } = await setup("leisure_test_security");
const { routes } = await import("../server/routes.js");
const { startSession } = await import("../server/auth/session.js");
const { codeAt, currentStep } = await import("../server/auth/two-step.js");
const { toDate } = await import("../server/modules/dates.js");
after(() => db.$disconnect());
// Nothing in this file may reach the internet.
globalThis.fetch = async () => { throw new Error("no network in tests"); };

type Role = "OWNER" | "MANAGER" | "RECEPTIONIST" | "ACCOUNTANT" | "TRAINER" | "STAFF" | "CLIENT";
let people = 0;
/** A person with a session, made directly so the file stays fast. */
async function person(companyId: string, role: Role, extra: { mustChangePassword?: boolean } = {}) {
  const user = await db.user.create({ data: { name: `${role} ${++people}`, email: `p${people}@test.local`, passwordHash: "-", ...extra, memberships: { create: { companyId, role } } }, include: { memberships: true } });
  if (role === "CLIENT") await db.client.create({ data: { companyId, name: user.name, userId: user.id, joinedOn: new Date() } });
  else if (role !== "OWNER") await db.staff.create({ data: { companyId, name: user.name, userId: user.id, isTrainer: role === "TRAINER" } });
  return { id: user.id, cookie: (await startSession(user.id, user.memberships[0].id, "test")).split(";")[0] };
}
const roles: Role[] = ["OWNER", "MANAGER", "RECEPTIONIST", "ACCOUNTANT", "TRAINER", "STAFF", "CLIENT"];
const us = Object.fromEntries(await Promise.all(roles.map(async (role) => [role, await person(gym, role)] as const))) as Record<Role, { id: string; cookie: string }>;
/** The same people in a store: its products are closed to a gym, and a gym's clients to a store. */
const store = (await db.company.create({ data: { name: "Store", kind: "STORE" } })).id;
const shop = Object.fromEntries(await Promise.all(roles.map(async (role) => [role, await person(store, role)] as const))) as typeof us;
const at = (route: { module?: string }) => (route.module === "products" ? shop : us);
const guarded = routes.filter((r) => r.access !== "public");
const url = (pattern: string, id = "does-not-exist") => pattern.replace(/:\w+/g, id);
const send = (route: { method: string; pattern: string }, cookie?: string, id?: string, body: string | undefined = "{}", headers?: Record<string, string>) =>
  raw(route.method, url(route.pattern, id), cookie, route.method === "GET" ? undefined : body, headers);
const label = (r: { method: string; pattern: string }) => `${r.method} ${r.pattern}`;

test("every endpoint refuses visitors who are not signed in", async () => {
  assert.ok(guarded.length > 90);
  assert.deepEqual(routes.filter((r) => r.access === "public").map(label), ["POST /auth/login"]);
  for (const route of guarded) assert.equal((await send(route)).status, 401, label(route));
});

test("every change refuses requests that come from another website", async () => {
  for (const route of routes.filter((r) => r.method !== "GET")) {
    for (const origin of ["https://evil.example", "null", ""]) assert.equal((await send(route, us.OWNER.cookie, undefined, "{}", { origin })).status, 403, `${label(route)} from ${origin}`);
  }
});

test("every endpoint checks the role, and odd input never breaks the server", async () => {
  const skip = new Set(["POST /auth/logout", "DELETE /auth/devices"]);
  for (const route of guarded.filter((r) => !skip.has(label(r)))) {
    for (const role of roles) {
      const may = route.access === "any" || (route.access as Role[]).includes(role);
      for (const body of may ? ["{}", "[]", "null", "not json", `{"id":{"$ne":1},"clientId":["x"],"name":"\\u0000"}`] : ["{}"]) {
        const res = await send(route, at(route)[role].cookie, undefined, body);
        const text = await res.text();
        if (may) assert.ok(res.status < 500 || res.status === 503, `${label(route)} as ${role} with ${body}: ${res.status} ${text}`);
        else assert.ok(res.status === 403 && /permission/.test(text), `${label(route)} as ${role}: ${res.status} ${text}`);
        assert.ok(!/prisma|select |at \w+ \(|passwordHash/i.test(text), `${label(route)} leaks internals: ${text.slice(0, 200)}`);
      }
      if (route.method === "GET") break;
    }
  }
  for (const route of guarded.filter((r) => r.method === "GET")) for (const role of roles) {
    const may = route.access === "any" || (route.access as Role[]).includes(role);
    assert.equal((await send(route, at(route)[role].cookie)).status === 403, !may, `${label(route)} as ${role}`);
  }
});

test("a new password must be chosen before anything else opens", async () => {
  const fresh = await person(gym, "OWNER", { mustChangePassword: true });
  const open = ["/auth/me", "/auth/logout", "/auth/change-password"];
  for (const route of guarded.filter((r) => !open.includes(r.pattern))) assert.equal((await send(route, fresh.cookie)).status, 403, label(route));
});

test("ids of another organization open nothing and change nothing", async () => {
  const other = await db.company.create({ data: { name: "Rival" } });
  const them = await person(other.id, "OWNER");
  const companyId = other.id;
  const client = await db.client.create({ data: { companyId, name: "Rival Client", joinedOn: new Date() } });
  const plan = await db.membershipPlan.create({ data: { companyId, name: "Gold", price: 100, durationMonths: 1 } });
  const location = await db.location.create({ data: { companyId, name: "Rival Hall", latitude: 25, longitude: 55, radiusM: 100 } });
  const staff = await db.staff.create({ data: { companyId, name: "Rival Coach", isTrainer: true } });
  const lesson = await db.gymClass.create({ data: { companyId, name: "Rival Yoga", startsAt: new Date(Date.now() + 86_400_000), durationMinutes: 60, capacity: 5 } });
  const ticket = await db.ticket.create({ data: { companyId, number: 1, subject: "Rival", category: "General", openedByName: "x", clientId: client.id, messages: { create: { authorName: "x", fromTeam: true, body: "rival text" } } } });
  const board = await db.board.create({ data: { companyId, name: "Rival board", lists: { create: { name: "To do", position: 0 } } }, include: { lists: true } });
  const card = await db.boardCard.create({ data: { companyId, listId: board.lists[0].id, title: "Rival card", position: 0 } });
  const room = await db.chatRoom.create({ data: { companyId, kind: "GROUP", name: "Rival room", members: { create: { userId: them.id } } } });
  const payment = await db.payment.create({ data: { companyId, clientId: client.id, number: 1, amount: 100, vat: 0, currency: "AED", method: "CASH", description: "x", paidOn: toDate("2026-01-01") } });
  const note = await db.announcement.create({ data: { companyId, title: "Rival news", body: "x" } });
  const inquiry = await db.inquiry.create({ data: { companyId, name: "Rival Inquiry", source: "Walk-in", askedOn: toDate("2026-01-01"), byName: "x" } });
  const session = await db.trainingSession.create({ data: { companyId, clientId: client.id, title: "Rival session", startsAt: new Date(), durationMinutes: 60 } });
  const attendance = await db.attendance.create({ data: { companyId, userId: them.id, personName: "Rival", clockInAt: new Date() } });
  const visit = await db.checkIn.create({ data: { companyId, clientId: client.id } });
  const file = await db.attachment.create({ data: { companyId, cardId: card.id, name: "a.pdf", publicId: "rival-file", bytes: 1, isImage: false } });
  const product = await db.product.create({ data: { companyId, name: "Rival shirt", type: "Shirts", sku: "RIVAL-1", price: 100, quantity: 5, movements: { create: { kind: "RECEIVED", change: 5, byName: "Rival" } } } });
  await db.whatsAppMessage.create({ data: { companyId, clientId: client.id, fromClient: true, body: "Rival secret" } });
  const ids: Record<string, string> = {
    clients: client.id, plans: plan.id, locations: location.id, staff: staff.id, classes: lesson.id, tickets: ticket.id, boards: board.id, lists: board.lists[0].id, cards: card.id,
    chat: room.id, payments: payment.id, announcements: note.id, training: session.id, attendance: attendance.id, checkins: visit.id, attachments: file.id, pictures: file.id, products: product.id, whatsapp: client.id, inquiries: inquiry.id,
  };
  // Complete, valid bodies: only the organization may be the reason for the refusal.
  const body = JSON.stringify({
    source: "Walk-in", name: "Hacked", title: "Hacked", subject: "Hacked", body: "Hacked", details: "", status: "RESOLVED", priority: "LOW", price: 1, durationMonths: 1, latitude: 25, longitude: 55, radiusM: 100, role: "TRAINER", password: "welcome123",
    listId: board.lists[0].id, planId: plan.id, clientId: client.id, assigneeIds: [], checklist: [], userIds: [us.MANAGER.id], day: "2026-01-01", time: "10:00", durationMinutes: 60, clockIn: "10:00", goal: "Hacked", isActive: true, type: "Hacked", sku: "HACKED", kind: "SOLD", quantity: 1,
  });
  const snapshot = async () => JSON.stringify(await Promise.all([
    db.client.findMany({ where: { companyId } }), db.membershipPlan.findMany({ where: { companyId } }), db.location.findMany({ where: { companyId } }), db.staff.findMany({ where: { companyId } }), db.gymClass.findMany({ where: { companyId }, include: { bookings: true } }),
    db.ticket.findMany({ where: { companyId }, include: { messages: true } }), db.board.findMany({ where: { companyId }, include: { lists: { include: { cards: { include: { comments: true, assignees: true, attachments: true } } } } } }),
    db.inquiry.findMany({ where: { companyId } }), db.whatsAppMessage.findMany({ where: { companyId } }), db.chatRoom.findMany({ where: { companyId }, include: { members: true, messages: true } }), db.payment.findMany({ where: { companyId } }), db.announcement.findMany({ where: { companyId } }), db.trainingSession.findMany({ where: { companyId } }),
    db.attendance.findMany({ where: { companyId } }), db.checkIn.findMany({ where: { companyId } }), db.subscription.findMany({ where: { companyId } }), db.organizationMember.findMany({ where: { companyId } }), db.product.findMany({ where: { companyId }, include: { movements: true } }),
  ]));
  const before = await snapshot();
  let tried = 0;
  for (const route of guarded.filter((r) => r.pattern.includes(":"))) {
    const kind = route.pattern.split("/").filter((p) => p !== "my" && p !== "organizations")[1];
    assert.ok(ids[kind], `add an id for ${route.pattern} to this test`);
    for (const role of roles.filter((r) => route.access === "any" || (route.access as Role[]).includes(r))) {
      const res = await send(route, at(route)[role].cookie, ids[kind], body);
      const text = await res.text();
      // Removing your own booking of a class you never booked is a quiet no-op.
      if (label(route) !== "DELETE /my/classes/:id") assert.ok([400, 403, 404, 409].includes(res.status), `${label(route)} as ${role}: ${res.status} ${text}`);
      assert.ok(!/\brival/i.test(text), `${label(route)} as ${role} shows: ${text}`);
      tried++;
    }
  }
  assert.ok(tried > 100);
  // Foreign ids inside a body, on endpoints without an id in the address.
  for (const [path, extra] of [["/payments", { amount: 5, method: "CASH" }], ["/checkins", {}], ["/training", {}], ["/tickets", {}], ["/classes", { trainerId: staff.id, capacity: 5, day: "2030-01-01" }], ["/clients", { locationId: location.id }], ["/staff", { locationId: location.id }]] as const) {
    const res = await call("POST", path, { cookie: us.OWNER.cookie, body: { ...JSON.parse(body), ...extra } });
    assert.ok(res.status >= 400 && res.status < 500, `POST ${path}: ${res.status} ${JSON.stringify(res.data)}`);
  }
  assert.equal(await snapshot(), before);
  for (const route of guarded.filter((r) => r.method === "GET" && !r.pattern.includes(":"))) assert.ok(!/\brival/i.test(await (await send(route, at(route).OWNER.cookie)).text()), label(route));
  assert.ok(!/\brival/i.test(await (await raw("GET", `/stock?product=${product.id}`, shop.OWNER.cookie, undefined)).text()));
  const membership = await db.organizationMember.findFirstOrThrow({ where: { companyId } });
  assert.equal((await call("POST", "/organizations/switch", { cookie: us.OWNER.cookie, body: { membershipId: membership.id } })).status, 403);
  assert.equal((await call("GET", "/clients", { cookie: us.OWNER.cookie, headers: { "x-company-id": companyId } })).status, 409);
});

test("a gym has no products, and a store has no clients, payments or classes", async () => {
  for (const route of guarded.filter((r) => r.module)) {
    const role = route.access === "any" ? "OWNER" : (route.access as Role[])[0];
    const gymOnly = ["clients", "payments", "checkins", "classes", "training", "reports"].includes(route.module!);
    if (route.module !== "products" && !gymOnly) continue;
    const res = await send(route, (gymOnly ? shop : us)[role].cookie);
    assert.ok(res.status === 403 && /module/.test(await res.text()), label(route));
  }
});

test("a module that is off is closed on every one of its endpoints", async () => {
  await db.company.update({ where: { id: gym }, data: { disabledModules: ["payments", "checkins", "attendance", "classes", "training", "staff", "announcements", "tickets", "tasks", "chat", "reports", "assistant"] } });
  for (const route of guarded.filter((r) => r.module && r.module !== "clients")) {
    const role = route.access === "any" ? "OWNER" : (route.access as Role[])[0];
    const res = await send(route, us[role].cookie);
    assert.ok(res.status === 403 && /module/.test(await res.text()), label(route));
  }
  await db.company.update({ where: { id: gym }, data: { disabledModules: [] } });
});

test("forged, foreign, expired and revoked sessions are refused", async () => {
  const me = async (cookie: string) => (await call("GET", "/auth/me", { cookie })).status;
  const row = await db.authSession.findFirstOrThrow({ where: { userId: us.OWNER.id } });
  const token = (secret: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(us.OWNER.id).setJti(row.id).setIssuer("leisure-crm").setExpirationTime("1h").sign(new TextEncoder().encode(secret));
  assert.equal(await me(`leisure_session=${await token("another-secret-".repeat(4))}`), 401);
  assert.equal(await me(`leisure_session=${await token(process.env.AUTH_SECRET!)}`), 200);
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = part({ sub: us.OWNER.id, jti: row.id, iss: "leisure-crm", exp: Date.now() });
  assert.equal(await me(`leisure_session=${part({ alg: "none" })}.${claims}.`), 401);
  // Somebody else's session id with your own user id.
  const mixed = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(us.CLIENT.id).setJti(row.id).setIssuer("leisure-crm").setExpirationTime("1h").sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
  assert.equal(await me(`leisure_session=${mixed}`), 401);

  const guest = await person(gym, "MANAGER");
  assert.equal(await me(guest.cookie), 200);
  await db.authSession.updateMany({ where: { userId: guest.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(await me(guest.cookie), 401);
  const second = await person(gym, "MANAGER");
  await call("POST", "/auth/logout", { cookie: second.cookie });
  assert.equal(await me(second.cookie), 401);
  const third = await person(gym, "MANAGER");
  await db.organizationMember.updateMany({ where: { userId: third.id }, data: { isActive: false } });
  assert.equal(await me(third.cookie), 401);

  const cookie = (await raw("POST", "/auth/login", undefined, JSON.stringify({ email: "owner@test.local", password: OWNER_PASSWORD }))).headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
});

test("guessing passwords is slowed down, recorded, and tells nothing", async () => {
  const wrong = await signIn("owner@test.local", "wrong-password-1");
  const unknown = await signIn("nobody@test.local", "wrong-password-1");
  assert.deepEqual([wrong.status, wrong.data.error], [unknown.status, unknown.data.error]);
  assert.equal(await db.auditLog.count({ where: { action: "auth.login.failed", companyId: gym } }), 1);
  await db.rateLimitBucket.deleteMany();
  const answers = await Promise.all(Array.from({ length: 14 }, () => signIn("nobody@test.local", "x")));
  assert.equal(answers.filter((a) => a.status === 429).length, 4);
  await db.rateLimitBucket.deleteMany();
});

test("two-step sign-in: setup, codes work once, recovery codes, switching off", async () => {
  // The test vector of RFC 6238 for SHA-1 at 59 seconds (last six digits).
  assert.equal(codeAt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1), "287082");

  assert.equal((await call("POST", "/auth/two-step", { cookie: owner, body: { password: "wrong" } })).status, 400);
  const { secret, uri } = (await call("POST", "/auth/two-step", { cookie: owner, body: { password: OWNER_PASSWORD }, headers: { "idempotency-key": "two-step-setup-0001" } })).data;
  assert.match(uri, new RegExp(`^otpauth://totp/.*secret=${secret}`));
  // Not confirmed yet: signing in works as before.
  assert.ok((await signIn("owner@test.local", OWNER_PASSWORD)).cookie);
  const elsewhere = (await signIn("owner@test.local", OWNER_PASSWORD)).cookie!;
  assert.equal((await call("PUT", "/auth/two-step", { cookie: owner, body: { code: "000000" } })).status, 400);
  // Fixed codes, so that the test does not depend on the 30 seconds running out in the middle of it.
  const step = currentStep();
  const on = await call("PUT", "/auth/two-step", { cookie: owner, body: { code: codeAt(secret, step) }, headers: { "idempotency-key": "two-step-setup-0002" } });
  assert.equal(on.data.recoveryCodes.length, 8, JSON.stringify(on.data));
  assert.equal((await call("GET", "/auth/me", { cookie: elsewhere })).status, 401);

  const user = await db.user.findUniqueOrThrow({ where: { email: "owner@test.local" } });
  assert.ok(!user.totpSecret!.includes(secret));
  assert.ok(!JSON.stringify(user.recoveryCodes).includes(on.data.recoveryCodes[0]));
  const kept = JSON.stringify(await db.idempotentRequest.findMany());
  assert.ok(!kept.includes(secret) && !kept.includes(on.data.recoveryCodes[0]));

  const enter = (code?: string) => call("POST", "/auth/login", { body: { email: "owner@test.local", password: OWNER_PASSWORD, code } });
  const half = await enter();
  assert.deepEqual([half.status, half.data, half.cookie], [200, { needsCode: true }, undefined]);
  assert.equal((await enter("123456")).status, 401);
  // The code that confirmed the setup is used up.
  assert.equal((await enter(codeAt(secret, step))).status, 401);
  const code = codeAt(secret, step + 1);
  const twice = await Promise.all([enter(code), enter(code)]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 401]);
  const recovery = on.data.recoveryCodes[3];
  assert.deepEqual((await Promise.all([enter(recovery), enter(recovery)])).map((r) => r.status).sort(), [200, 401]);
  assert.equal((await call("GET", "/auth/two-step", { cookie: owner })).data.recoveryCodesLeft, 7);
  assert.equal((await call("POST", "/auth/two-step", { cookie: owner, body: { password: OWNER_PASSWORD } })).status, 409);

  assert.equal((await call("POST", "/auth/two-step/off", { cookie: owner, body: { password: "wrong" } })).status, 400);
  assert.equal((await call("POST", "/auth/two-step/off", { cookie: owner, body: { password: OWNER_PASSWORD } })).status, 200);
  await db.rateLimitBucket.deleteMany();
  assert.ok((await signIn("owner@test.local", OWNER_PASSWORD)).cookie);
});

test("files: the content decides, not the name; size is limited; names are cleaned", async () => {
  const upload = (bytes: BodyInit, name = "photo.png") => raw("PUT", "/auth/photo", us.OWNER.cookie, bytes, { "x-file-name": name, "content-type": "image/png" });
  for (const bad of ["<script>alert(1)</script>", "<svg xmlns='http://www.w3.org/2000/svg' onload='x'/>", "GIF89a", "MZ\x90"]) assert.equal((await upload(bad)).status, 400, bad);
  assert.equal((await upload(new Uint8Array(4 * 1024 * 1024 + 1))).status, 413);
  assert.equal((await upload("")).status, 400);
  assert.equal((await raw("POST", "/tickets", us.OWNER.cookie, JSON.stringify({ subject: "x".repeat(70_000) }))).status, 413);
});

test("injection: text stays text", async () => {
  const nasty = `Robert'); DROP TABLE "Client";-- <img src=x onerror=alert(1)>`;
  const { id } = (await call("POST", "/clients", { cookie: us.OWNER.cookie, body: { name: nasty } })).data;
  assert.equal((await call("GET", `/clients/${id}`, { cookie: us.OWNER.cookie })).data.name, nasty);
  for (const path of [`/checkins?day=${encodeURIComponent("2026-01-01' OR 1=1")}`, "/attendance?month=2026-13", "/classes?from=__proto__", "/activity?before=x", "/chat/../../etc/passwd", "/clients/%00", "/checkins?day=%00"]) assert.ok((await raw("GET", path, us.OWNER.cookie, undefined)).status < 500, path);
  assert.equal((await call("GET", `/clients/${encodeURIComponent("' OR '1'='1")}`, { cookie: us.OWNER.cookie })).status, 404);
  // Fields the form doesn't have are ignored: nobody moves a record to another organization.
  await call("PUT", `/clients/${id}`, { cookie: us.OWNER.cookie, body: { name: "Bobby", status: "ACTIVE", companyId: "other", userId: us.OWNER.id } });
  const saved = await db.client.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([saved.companyId, saved.userId, saved.name], [gym, null, "Bobby"]);
});

test("the live site sends its protection headers and keeps secrets out of the browser's files", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  const headers = Object.fromEntries(config.headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]));
  assert.match(headers["Content-Security-Policy"], /default-src 'self'/);
  assert.ok(!/script-src|unsafe-eval/.test(headers["Content-Security-Policy"]));
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.match(headers["Strict-Transport-Security"], /max-age=31536000/);
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.match(readFileSync(".gitignore", "utf8"), /^\.env\.\*$/m);
});
