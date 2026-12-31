import assert from "node:assert/strict";
import { after, test } from "node:test";
import { OWNER_PASSWORD, setup } from "./setup.js";

const { db, raw, call, signIn, owner, gym } = await setup("leisure_test");
const { signParams } = await import("../server/storage.js");
const { periodEnd, addDays, todayIn, zonedTime } = await import("../server/modules/dates.js");
const { membershipOf } = await import("../server/modules/clients.js");
const today = todayIn("Asia/Dubai");
after(() => db.$disconnect());

test("period and membership date rules", () => {
  assert.equal(periodEnd("2027-01-15", 1), "2027-02-14");
  assert.equal(periodEnd("2027-01-31", 1), "2027-02-28");
  assert.equal(periodEnd("2027-01-01", 12), "2027-12-31");
  const row = (start: string, end: string) => ({ planName: "P", startDate: new Date(start), endDate: new Date(end) }) as never;
  const rows = [row("2027-01-01", "2027-01-31"), row("2027-02-01", "2027-02-28")];
  assert.deepEqual(membershipOf(rows, "2027-01-30"), { state: "ACTIVE", planName: "P", startDate: "2027-01-01", endDate: "2027-02-28" });
  assert.equal(membershipOf(rows, "2027-02-21").state, "ACTIVE");
  assert.equal(membershipOf(rows, "2027-02-22").state, "EXPIRING");
  assert.equal(membershipOf(rows, "2027-02-28").state, "EXPIRING");
  assert.equal(membershipOf(rows, "2027-03-01").state, "EXPIRED");
  assert.equal(membershipOf(rows, "2026-12-01").state, "UPCOMING");
  assert.equal(membershipOf([], "2027-01-01").state, "NONE");
});

test("client login: created by owner, forced password change, own data only, deactivation", async () => {
  const plan = await call("POST", "/plans", { cookie: owner, body: { name: "Monthly", price: 5000, durationMonths: 1 } });
  assert.equal(plan.status, 200);
  const created = await call("POST", "/clients", {
    cookie: owner,
    body: { name: "Ali Khan", email: "Ali@Test.local", notes: "private", password: "welcome123", subscription: { planId: plan.data.id } },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  assert.equal(created.data.login, "created");
  const id = created.data.id;

  let ali = await signIn("ali@test.local", "welcome123");
  assert.equal(ali.status, 200);
  assert.equal((await call("GET", "/my/membership", { cookie: ali.cookie })).data.code, "PASSWORD_CHANGE_REQUIRED");
  assert.equal((await call("POST", "/auth/change-password", { cookie: ali.cookie, body: { currentPassword: "welcome123", newPassword: "mynewpass1" } })).status, 200);

  const mine = await call("GET", "/my/membership", { cookie: ali.cookie });
  assert.equal(mine.status, 200);
  assert.equal(mine.data.membership.startDate, today);
  assert.equal(mine.data.membership.endDate, periodEnd(today, 1));
  assert.ok(!JSON.stringify(mine.data).includes("private"));

  for (const [method, path] of [["GET", "/clients"], ["GET", `/clients/${id}`], ["GET", "/dashboard"], ["GET", "/plans"], ["POST", "/organizations"], ["DELETE", `/clients/${id}`]]) {
    assert.equal((await call(method, path, { cookie: ali.cookie, body: method === "POST" ? { name: "Hack" } : undefined })).status, 403, `${method} ${path}`);
  }

  // Renewal continues after the running period; overlaps are refused.
  assert.equal((await call("POST", `/clients/${id}/subscriptions`, { cookie: owner, body: { planId: plan.data.id } })).status, 200);
  const detail = await call("GET", `/clients/${id}`, { cookie: owner });
  assert.equal(detail.data.subscriptions[0].startDate, addDays(periodEnd(today, 1), 1));
  assert.equal((await call("POST", `/clients/${id}/subscriptions`, { cookie: owner, body: { planId: plan.data.id, startDate: today } })).status, 409);
  assert.equal((await call("DELETE", `/plans/${plan.data.id}`, { cookie: owner })).status, 409);

  // Password reset signs the client out everywhere.
  assert.equal((await call("POST", `/clients/${id}/login`, { cookie: owner, body: { password: "resetpass9" } })).data.login, "reset");
  assert.equal((await call("GET", "/auth/me", { cookie: ali.cookie })).status, 401);
  ali = await signIn("ali@test.local", "resetpass9");

  // Changing the email changes the sign-in name; deactivating ends access at once.
  assert.equal((await call("PUT", `/clients/${id}`, { cookie: owner, body: { name: "Ali Khan", email: "ali2@test.local", status: "INACTIVE" } })).status, 200);
  assert.equal((await call("GET", "/auth/me", { cookie: ali.cookie })).status, 401);
  assert.equal((await signIn("ali2@test.local", "resetpass9")).status, 403);

  assert.equal((await call("DELETE", `/clients/${id}`, { cookie: owner })).status, 200);
  assert.equal(await db.user.count({ where: { email: "ali2@test.local" } }), 0);
});

test("organizations: create, switch and full isolation", async () => {
  const plan = await call("POST", "/plans", { cookie: owner, body: { name: "Isolated", price: 1, durationMonths: 1 } });
  const sara = await call("POST", "/clients", { cookie: owner, body: { name: "Sara", email: "sara@test.local", password: "welcome123" } });

  const second = await call("POST", "/organizations", { cookie: owner, body: { name: "Second", country: "PK" } });
  assert.equal(second.status, 200);
  const me = await call("GET", "/auth/me", { cookie: owner });
  assert.equal(me.data.user.companyId, second.data.companyId);
  assert.equal(me.data.organizations.length, 2);

  // Nothing from the gym is visible or usable here.
  assert.deepEqual((await call("GET", "/clients", { cookie: owner })).data, []);
  assert.deepEqual((await call("GET", "/plans", { cookie: owner })).data, []);
  const body = { name: "Sara", email: "sara@test.local", status: "ACTIVE" };
  assert.equal((await call("GET", `/clients/${sara.data.id}`, { cookie: owner })).status, 404);
  assert.equal((await call("PUT", `/clients/${sara.data.id}`, { cookie: owner, body })).status, 404);
  assert.equal((await call("DELETE", `/clients/${sara.data.id}`, { cookie: owner })).status, 404);
  assert.equal((await call("POST", `/clients/${sara.data.id}/login`, { cookie: owner, body: { password: "welcome123" } })).status, 404);
  assert.equal((await call("PUT", `/plans/${plan.data.id}`, { cookie: owner, body: { name: "X2", price: 1, durationMonths: 1 } })).status, 404);

  // The same person as a client here keeps their one login; a gym plan can't be used.
  const linked = await call("POST", "/clients", { cookie: owner, body: { name: "Sara", email: "sara@test.local", password: "different123" } });
  assert.equal(linked.data.login, "linked");
  assert.equal((await signIn("sara@test.local", "welcome123")).status, 200);
  assert.equal((await signIn("sara@test.local", "different123")).status, 401);
  assert.equal((await call("POST", `/clients/${linked.data.id}/subscriptions`, { cookie: owner, body: { planId: plan.data.id } })).status, 400);

  // A tab still showing the gym can't save into the second organization.
  const stale = await call("POST", "/clients", { cookie: owner, headers: { "x-company-id": gym }, body: { name: "Wrong place" } });
  assert.equal(stale.data.code, "ORGANIZATION_CHANGED");

  const gymMembership = me.data.organizations.find((o: any) => o.companyId === gym).membershipId;
  assert.equal((await call("POST", "/organizations/switch", { cookie: owner, body: { membershipId: gymMembership } })).status, 200);
  assert.equal((await call("GET", "/clients", { cookie: owner })).data.length, 1);

  // A client can't switch into someone else's membership.
  const saraSession = await signIn("sara@test.local", "welcome123");
  await call("POST", "/auth/change-password", { cookie: saraSession.cookie, body: { currentPassword: "welcome123", newPassword: "sarapass11" } });
  assert.equal((await call("POST", "/organizations/switch", { cookie: saraSession.cookie, body: { membershipId: gymMembership } })).status, 403);
});

test("photos and private files (fake Cloudinary)", async (t) => {
  // Example from Cloudinary's documentation.
  assert.equal(
    signParams({ timestamp: "1315060510", public_id: "sample_image", eager: "w_400,h_300,c_pad|w_260,h_200,c_crop" }, "abcd"),
    "bfd09f95f331f558cbd1320e67aa8d488770583e",
  );
  const sent: { action: string; id: string }[] = [];
  let failing = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: { body: FormData }) => {
    const action = url.split("/demo/")[1];
    const id = String(init.body.get("public_id"));
    sent.push({ action, id });
    return failing ? Response.json({ error: { message: "no" } }, { status: 500 }) : Response.json({ secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${id}` });
  });
  const send = async (method: string, path: string, bytes: Buffer | null, cookie = owner) => {
    const res = await raw(method, path, cookie, bytes && new Uint8Array(bytes), { "x-file-name": encodeURIComponent("CNIC علی.pdf") });
    return { status: res.status, location: res.headers.get("location"), data: res.status === 302 ? null : await res.json() };
  };
  const jpg = Buffer.from("\xff\xd8\xff rest of image", "latin1");
  const pdf = Buffer.from("%PDF-1.7 content");
  const { id } = (await call("POST", "/clients", { cookie: owner, body: { name: "Photo Client", email: "photo@test.local", password: "welcome123" } })).data;
  const detail = async () => (await call("GET", `/clients/${id}`, { cookie: owner })).data;

  assert.equal((await send("PUT", `/clients/${id}/photo`, Buffer.from("<svg onload=alert(1)>"))).status, 400);
  assert.equal((await send("PUT", `/clients/${id}/photo`, pdf)).status, 400);
  assert.equal((await send("POST", `/clients/${id}/files`, Buffer.alloc(4 * 1024 * 1024 + 1))).status, 413);
  assert.equal(sent.length, 0);

  assert.equal((await send("PUT", `/clients/${id}/photo`, jpg)).status, 200);
  const first = sent[0].id;
  assert.ok((await detail()).photoUrl.endsWith(first));
  assert.equal((await send("PUT", `/clients/${id}/photo`, jpg)).status, 200);
  assert.deepEqual(sent.at(-1), { action: "image/destroy", id: first }); // the old photo is removed

  assert.equal((await send("POST", `/clients/${id}/files`, pdf)).status, 200);
  const file = (await detail()).files[0];
  assert.equal(file.name, "CNIC علی.pdf");
  assert.equal(file.publicId, undefined);
  const opened = await send("GET", `/clients/${id}/files/${file.id}`, null);
  assert.equal(opened.status, 302);
  assert.ok(new URL(opened.location!).searchParams.get("expires_at"));

  // A client can't open files, and neither can another organization.
  const login = await signIn("photo@test.local", "welcome123");
  await call("POST", "/auth/change-password", { cookie: login.cookie, body: { currentPassword: "welcome123", newPassword: "photopass1" } });
  assert.equal((await send("GET", `/clients/${id}/files/${file.id}`, null, login.cookie)).status, 403);
  const { organizations } = (await call("GET", "/auth/me", { cookie: owner })).data;
  const move = (o: any) => call("POST", "/organizations/switch", { cookie: owner, body: { membershipId: o.membershipId } });
  await move(organizations.find((o: any) => o.companyId !== gym));
  assert.equal((await send("GET", `/clients/${id}/files/${file.id}`, null)).status, 404);
  assert.equal((await send("PUT", `/clients/${id}/photo`, jpg)).status, 404);
  await move(organizations.find((o: any) => o.companyId === gym));

  failing = true;
  const before = (await detail()).photoUrl;
  assert.equal((await send("PUT", `/clients/${id}/photo`, jpg)).status, 502);
  assert.equal((await detail()).photoUrl, before);
  failing = false;

  sent.length = 0;
  assert.equal((await call("DELETE", `/clients/${id}`, { cookie: owner })).status, 200);
  assert.deepEqual(sent.map((s) => s.action).sort(), ["image/destroy", "raw/destroy"]);
});

test("owner changes their own sign-in email", async () => {
  const change = (body: object, cookie = owner) => call("PUT", "/auth/account", { cookie, body: { name: "Boss", email: "boss@test.local", currentPassword: OWNER_PASSWORD, ...body } });
  assert.equal((await change({ currentPassword: "wrong" })).status, 400);
  assert.equal((await change({ email: "sara@test.local" })).status, 409);
  const sara = await signIn("sara@test.local", "sarapass11");
  assert.equal((await change({ currentPassword: "sarapass11" }, sara.cookie)).status, 403);
  assert.equal((await change({})).status, 200);
  assert.equal((await signIn("owner@test.local", OWNER_PASSWORD)).status, 401);
  assert.equal((await signIn("boss@test.local", OWNER_PASSWORD)).status, 200);
  assert.equal((await change({ email: "owner@test.local" })).status, 200);
});

test("payments: VAT, receipt numbers, balance, void, privacy", async () => {
  const org = (trn: string) => call("PUT", "/organizations/current", { cookie: owner, body: { name: "Gym", nameAr: "نادي", phone: "056", phone2: "050", receiptNote: "Not refundable", country: "AE", trn } });
  assert.equal((await org("123")).status, 400);
  assert.equal((await org("100000000000003")).status, 200);
  const plan = await call("POST", "/plans", { cookie: owner, body: { name: "Paid", price: 315, durationMonths: 1 } });
  const make = async (email: string) => (await call("POST", "/clients", { cookie: owner, body: { name: email, email, password: "welcome123", subscription: { planId: plan.data.id } } })).data.id as string;
  const [a, b] = [await make("pay-a@test.local"), await make("pay-b@test.local")];
  const pay = (clientId: string, amount: number, extra = {}) => call("POST", "/payments", { cookie: owner, body: { clientId, amount, method: "CARD", ...extra } });

  assert.equal((await pay(a, 1.005)).status, 400);
  assert.equal((await pay(a, -5)).status, 400);
  assert.equal((await pay(a, 5, { paidOn: addDays(today, 1) })).status, 400);
  const first = await pay(a, 210);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  const both = await Promise.all([pay(b, 100.5), pay(b, 14.5)]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);

  const receipt = (await call("GET", `/payments/${first.data.id}/receipt`, { cookie: owner })).data;
  assert.equal(receipt.amount, 21000);
  assert.equal(receipt.vat, 1000);
  assert.equal(receipt.trn, "100000000000003");
  assert.deepEqual(receipt.organization, { name: "Gym", nameAr: "نادي", address: null, phone: "056", phone2: "050", logoUrl: null, receiptNote: "Not refundable" });
  let list = (await call("GET", "/payments", { cookie: owner })).data;
  assert.deepEqual(list.payments.map((p: any) => p.number), [3, 2, 1]);
  assert.deepEqual(list.owing.map((o: any) => [o.id, o.balance]).sort(), [[a, 10500], [b, 20000]].sort());

  const login = await signIn("pay-b@test.local", "welcome123");
  await call("POST", "/auth/change-password", { cookie: login.cookie, body: { currentPassword: "welcome123", newPassword: "paypass111" } });
  assert.equal((await call("GET", `/payments/${first.data.id}/receipt`, { cookie: login.cookie })).status, 404); // someone else's
  assert.equal((await call("GET", `/payments/${both[0].data.id}/receipt`, { cookie: login.cookie })).status, 200);
  assert.equal((await call("GET", "/payments", { cookie: login.cookie })).status, 403);
  assert.equal((await call("GET", "/my/membership", { cookie: login.cookie })).data.balance, 20000);

  assert.equal((await call("DELETE", `/payments/${first.data.id}`, { cookie: owner })).status, 200);
  assert.equal((await call("DELETE", `/payments/${first.data.id}`, { cookie: owner })).status, 404);
  list = (await call("GET", "/payments", { cookie: owner })).data;
  assert.equal(list.owing.find((o: any) => o.id === a).balance, 31500);
  // Only the owner deletes a client with payments.
  const gymId = (await db.client.findUniqueOrThrow({ where: { id: b } })).companyId;
  await db.organizationMember.updateMany({ where: { companyId: gymId, role: "OWNER" }, data: { role: "MANAGER" } });
  assert.equal((await call("DELETE", `/clients/${b}`, { cookie: owner })).status, 403);
  await db.organizationMember.updateMany({ where: { companyId: gymId, role: "MANAGER" }, data: { role: "OWNER" } });
  assert.equal(await db.payment.count({ where: { clientId: b } }), 2);
  assert.equal((await call("PUT", "/organizations/current", { cookie: owner, body: { name: "Gym", country: "PK" } })).status, 409);

  const reports = (await call("GET", "/reports", { cookie: owner })).data;
  assert.equal(reports.months.length, 6);
  assert.equal(reports.months.at(-1).month, today.slice(0, 7));
  assert.equal(reports.months.at(-1).amount, 11500);

  // The payments go with the client: the others stay, the totals drop, and the activity log says what was deleted.
  assert.equal((await call("DELETE", `/clients/${b}`, { cookie: owner })).status, 200);
  assert.deepEqual([await db.client.count({ where: { id: b } }), await db.payment.count({ where: { clientId: b } }), await db.payment.count({ where: { clientId: a } })], [0, 0, 1]);
  assert.equal((await call("GET", "/reports", { cookie: owner })).data.months.at(-1).amount, 0);
  assert.match((await db.auditLog.findFirstOrThrow({ where: { action: "client.delete", entityId: b } })).detail!, /with payments #2 AED \d+\.50, #3 AED \d+\.50$/);
});

test("classes: timezone, booking rules, last place", async () => {
  assert.equal(zonedTime("2027-01-10", "18:30", "Asia/Dubai").toISOString(), "2027-01-10T14:30:00.000Z");
  const plan = (await call("GET", "/plans", { cookie: owner })).data.find((p: any) => p.name === "Paid").id;
  const person = async (email: string, gender: string, member = true) => {
    await call("POST", "/clients", { cookie: owner, body: { name: email, email, gender, password: "welcome123", ...(member ? { subscription: { planId: plan } } : {}) } });
    const s = await signIn(email, "welcome123");
    await call("POST", "/auth/change-password", { cookie: s.cookie, body: { currentPassword: "welcome123", newPassword: "classpass1" } });
    return s.cookie!;
  };
  const [amna, zara, omar, nomember] = [await person("amna@test.local", "Female"), await person("zara@test.local", "Female"), await person("omar@test.local", "Male"), await person("none@test.local", "Female", false)];
  await call("POST", "/staff", { cookie: owner, body: { name: "Coach", isTrainer: true, visaExpiry: addDays(today, 10) } });
  const trainer = (await call("GET", "/staff", { cookie: owner })).data[0];
  assert.equal(trainer.visaExpiry, addDays(today, 10));
  const day = addDays(today, 1);
  const body = { name: "Ladies HIIT", trainerId: trainer.id, day, time: "18:30", durationMinutes: 45, capacity: 1, ladiesOnly: true, weeks: 3 };
  assert.equal((await call("POST", "/classes", { cookie: owner, body: { ...body, day: addDays(today, -1) } })).status, 400);
  assert.equal((await call("POST", "/classes", { cookie: owner, body: { ...body, trainerId: "nope" } })).status, 400);
  assert.equal((await call("POST", "/classes", { cookie: owner, body })).status, 200);

  const offered = (await call("GET", "/my/classes", { cookie: amna })).data;
  assert.equal(offered.length, 2);
  assert.equal(offered[0].day, day);
  const book = (cookie: string, id = offered[0].id) => call("PUT", `/my/classes/${id}`, { cookie });
  assert.equal((await book(omar)).status, 403);
  assert.equal((await book(nomember)).status, 403);
  const race = await Promise.all([book(amna), book(zara)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winner = race[0].status === 200 ? amna : zara;
  const week = (await call("GET", `/classes?from=${day}`, { cookie: owner })).data;
  assert.equal(week.classes[0].clients.length, 1);
  assert.equal(week.classes[0].trainer.name, "Coach");
  assert.ok(!JSON.stringify((await call("GET", "/my/classes", { cookie: omar })).data).includes("@test.local"));
  assert.equal((await call("DELETE", `/my/classes/${offered[0].id}`, { cookie: winner })).status, 200);
  assert.equal((await book(zara)).status, 200);
  assert.equal((await call("DELETE", `/classes/${offered[0].id}`, { cookie: owner })).status, 200);
  assert.equal((await book(amna)).status, 409);
});

test("check-ins, tickets, announcements, boards and module switches", async () => {
  const clients = (await call("GET", "/clients", { cookie: owner })).data;
  const id = (email: string) => clients.find((c: any) => c.email === email).id;
  const visit = (clientId: string, extra = {}) => call("POST", "/checkins", { cookie: owner, body: { clientId, ...extra } });
  assert.deepEqual((await Promise.all([visit(id("amna@test.local")), visit(id("amna@test.local"))])).map((r) => r.status).sort(), [200, 409]);
  assert.equal((await visit(id("none@test.local"))).data.code, "NO_MEMBERSHIP");
  assert.equal((await visit(id("none@test.local"), { allowWithoutMembership: true })).status, 200);
  assert.equal((await call("GET", "/checkins", { cookie: owner })).data.visits.length, 2);
  const reports = (await call("GET", "/reports", { cookie: owner })).data;
  assert.equal(reports.visits, 2);
  assert.equal(reports.hours[0].hour, Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Dubai" }).format(new Date())));

  const amna = (await signIn("amna@test.local", "classpass1")).cookie!;
  const omar = (await signIn("omar@test.local", "classpass1")).cookie!;
  assert.equal((await call("POST", "/tickets", { cookie: amna, body: { subject: "Locker", body: "It is broken", priority: "URGENT" } })).status, 200);
  const ticket = (await call("GET", "/tickets", { cookie: owner })).data.tickets[0];
  assert.deepEqual([ticket.number, ticket.needsReply, ticket.priority], [1, true, "MEDIUM"]); // a client can't set the priority
  assert.equal((await call("GET", "/tickets", { cookie: omar })).data.tickets.length, 0);
  assert.equal((await call("GET", `/tickets/${ticket.id}/messages`, { cookie: omar })).status, 404);
  assert.equal((await call("POST", `/tickets/${ticket.id}/messages`, { cookie: omar, body: { body: "hi" } })).status, 404);
  assert.equal((await call("POST", `/tickets/${ticket.id}/messages`, { cookie: owner, body: { body: "Hidden note", internal: true } })).status, 200);
  assert.equal((await call("GET", "/tickets", { cookie: owner })).data.tickets[0].needsReply, true);
  assert.equal((await call("POST", `/tickets/${ticket.id}/messages`, { cookie: owner, body: { body: "Fixed" } })).status, 200);
  assert.equal((await call("PUT", `/tickets/${ticket.id}`, { cookie: amna, body: { status: "RESOLVED" } })).status, 403);
  assert.equal((await call("PUT", `/tickets/${ticket.id}`, { cookie: owner, body: { status: "RESOLVED", priority: "HIGH" } })).status, 200);
  const seen = await call("GET", `/tickets/${ticket.id}/messages`, { cookie: amna });
  assert.deepEqual(seen.data.map((m: any) => [m.body, m.authorName]), [["It is broken", "amna@test.local"], ["Fixed", "Gym"]]);
  const listed = (await call("GET", "/tickets", { cookie: amna })).data;
  assert.deepEqual([listed.tickets[0].priority, listed.team], [null, []]);
  await call("POST", `/tickets/${ticket.id}/messages`, { cookie: amna, body: { body: "Broken again" } });
  assert.equal((await call("GET", "/tickets", { cookie: owner })).data.tickets[0].status, "OPEN");

  assert.equal((await call("POST", "/announcements", { cookie: amna, body: { title: "Spam", body: "x" } })).status, 403);
  assert.equal((await call("POST", "/announcements", { cookie: owner, body: { title: "Eid hours", body: "Open 4pm" } })).status, 200);
  assert.equal((await call("GET", "/announcements", { cookie: amna })).data[0].title, "Eid hours");

  const board = (await call("POST", "/boards", { cookie: owner, body: { name: "Shop floor" } })).data.id;
  assert.equal((await call("GET", "/boards", { cookie: amna })).status, 403);

  // Other organizations can't reach any of it.
  const { organizations } = (await call("GET", "/auth/me", { cookie: owner })).data;
  const move = (o: any) => call("POST", "/organizations/switch", { cookie: owner, body: { membershipId: o.membershipId } });
  await move(organizations.find((o: any) => o.companyId !== gym));
  const { user } = (await call("GET", "/auth/me", { cookie: owner })).data;
  assert.deepEqual([user.currency, user.timezone], ["PKR", "Asia/Karachi"]);
  assert.equal((await call("GET", "/payments", { cookie: owner })).data.payments.length, 0);
  assert.equal((await call("GET", "/staff", { cookie: owner })).data.length, 0);
  assert.equal((await call("GET", "/tickets", { cookie: owner })).data.tickets.length, 0);
  assert.equal((await call("GET", `/boards/${board}`, { cookie: owner })).status, 404);
  assert.equal((await visit(id("amna@test.local"))).status, 404);
  assert.equal((await call("POST", "/payments", { cookie: owner, body: { clientId: id("amna@test.local"), amount: 5, method: "CASH" } })).status, 404);
  await move(organizations.find((o: any) => o.companyId === gym));

  assert.equal((await call("PUT", "/organizations/current/modules", { cookie: owner, body: { disabled: ["tickets"] } })).status, 200);
  assert.equal((await call("GET", "/tickets", { cookie: amna })).status, 403);
  assert.ok(!(await call("GET", "/auth/me", { cookie: amna })).data.user.modules.includes("tickets"));
  await call("PUT", "/organizations/current/modules", { cookie: owner, body: { disabled: [] } });
});

test("request guards", async () => {
  assert.equal((await call("GET", "/clients")).status, 401);
  assert.equal((await call("POST", "/plans", { cookie: owner, headers: { origin: "https://evil.example" }, body: {} })).status, 403);
  assert.equal((await call("GET", "/nope", { cookie: owner })).status, 404);
  assert.equal((await call("POST", "/clients", { cookie: owner, body: { name: "Owner clash", email: "owner@test.local", password: "welcome123" } })).status, 409);
  assert.equal(await db.client.count({ where: { name: "Owner clash" } }), 0);
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await signIn("nobody@test.local", "x")).status;
  assert.equal(last, 429);
  const out = await call("POST", "/auth/logout", { cookie: owner });
  assert.equal(out.status, 200);
  assert.equal((await call("GET", "/auth/me", { cookie: owner })).status, 401);
});

test("subscriptions by length: expiry, first payment, credit, renewal, notices", async () => {
  const owner = (await signIn("owner@test.local", OWNER_PASSWORD)).cookie!; // an earlier test signed the others out
  await db.rateLimitBucket.deleteMany();
  const add = (body: object) => call("POST", "/clients", { cookie: owner, body: { name: "Nadia", email: "nadia@test.local", password: "welcome123", ...body } });
  const before = (await call("GET", "/payments", { cookie: owner })).data.payments.length;
  // Nothing is saved when one part is wrong.
  for (const subscription of [{}, { months: 3 }, { months: 0, price: 5 }, { months: 1, price: 300, startDate: today, endDate: addDays(today, -1) }, { months: 1, price: 300, endDate: addDays(today, 4000) }, { months: 1, price: 300, payment: { amount: -1, method: "CASH" } }, { months: 1, price: 300, payment: { amount: 5, method: "CASH", paidOn: addDays(today, 1) } }])
    assert.equal((await add({ subscription })).status, 400, JSON.stringify(subscription));
  assert.equal(await db.client.count({ where: { name: "Nadia" } }), 0);
  assert.equal((await call("GET", "/payments", { cookie: owner })).data.payments.length, before);

  const start = addDays(today, -27);
  const made = await add({ joinedOn: start, subscription: { months: 1, price: 300, startDate: start, endDate: addDays(today, 3), payment: { amount: 100, method: "CASH" } } });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const { id, paymentId } = made.data;
  const receipt = (await call("GET", `/payments/${paymentId}/receipt`, { cookie: owner })).data;
  assert.deepEqual([receipt.amount, receipt.clientId, receipt.clientJoinedOn, receipt.taking.before, receipt.taking.plan, receipt.taking.kind, receipt.taking.until, receipt.taking.price, receipt.taking.due, receipt.taking.credit], [10000, id, start, 0, "Monthly", "NEW", addDays(today, 3), 30000, 20000, 0]);
  // An old receipt without the membership kept with it still names the one that was running.
  const kept = (await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).taking!;
  await db.$executeRaw`UPDATE "Payment" SET "taking" = NULL WHERE "id" = ${paymentId}`;
  assert.deepEqual((await call("GET", `/payments/${paymentId}/receipt`, { cookie: owner })).data.taking, { plan: "Monthly", from: start, until: addDays(today, 3), trainer: null, training: [] });
  await db.payment.update({ where: { id: paymentId }, data: { taking: kept } });
  const detail = async () => (await call("GET", `/clients/${id}`, { cookie: owner })).data;
  let c = await detail();
  assert.deepEqual([c.kind, c.balance, c.received, c.subscriptions[0].paid, c.subscriptions[0].due, c.next], ["NEW", 20000, 10000, 10000, 20000, { on: addDays(today, 4), amount: 30000 }]);
  // The list says since when a client owes, so an open payment can stand on its day.
  const listed = async () => { const row = (await call("GET", "/clients", { cookie: owner })).data.find((r: any) => r.id === id); return [row.balance, row.owedSince]; };
  assert.deepEqual(await listed(), [20000, start]);
  assert.equal(c.membership.endDate, addDays(today, 3));

  // The notice goes to the owner and the member, once, and says it again closer to the end.
  // New clients count on the day they joined, in the last 7 days with today at the end.
  const week = async () => { const { counts, joined } = (await call("GET", "/dashboard", { cookie: owner })).data.clients; return { today: counts.newToday, days: joined.map((d: any) => d.day), last: joined[6].count, before: joined[4].count }; };
  const was = await week();
  assert.deepEqual([was.days[0], was.days[6], was.today], [addDays(today, -6), today, was.last]);
  await db.client.update({ where: { id }, data: { joinedOn: new Date(today) } });
  assert.equal((await week()).today, was.today + 1);
  await db.client.update({ where: { id }, data: { joinedOn: new Date(addDays(today, -2)) } });
  assert.deepEqual([(await week()).today, (await week()).before], [was.today, was.before + 1]);
  await db.client.update({ where: { id }, data: { joinedOn: new Date(start) } });
  const nadia = (await signIn("nadia@test.local", "welcome123")).cookie!;
  await call("POST", "/auth/change-password", { cookie: nadia, body: { currentPassword: "welcome123", newPassword: "nadiapass1" } });
  const bell = async (cookie: string) => (await call("GET", "/notices", { cookie })).data;
  const mine = (list: any) => list.notices.filter((n: any) => n.client.id === id && n.kind !== "DUE");
  const dues = async (cookie: string) => (await bell(cookie)).notices.filter((n: any) => n.client.id === id && n.kind === "DUE").map((n: any) => [n.amount, n.read]);
  await Promise.all([bell(owner), bell(nadia)]);
  assert.deepEqual(mine(await bell(owner)).map((n: any) => [n.kind, n.endDate, n.read]), [["EXPIRING", addDays(today, 3), false]]);
  const own = await bell(nadia);
  assert.deepEqual([own.unread, own.notices.map((n: any) => n.kind).sort(), own.notices[0].client.id], [2, ["DUE", "EXPIRING"], id]);
  assert.equal((await call("POST", "/notices/read", { cookie: nadia })).status, 200);
  assert.equal((await bell(nadia)).unread, 0);
  // Half was paid: the owner and the member both hear what is left, once.
  assert.deepEqual([await dues(owner), await dues(nadia)], [[[20000, false]], [[20000, true]]]);
  assert.equal(mine(await bell(owner))[0].read, false);
  // The owner's phone says the same, for owners only.
  const phone = async (cookie: string) => (await call("GET", "/news", { cookie })).data.news.filter((n: any) => n.title.includes("Nadia")).map((n: any) => n.title).sort();
  assert.deepEqual([await phone(owner), await phone(nadia)], [["Membership of Nadia ends soon", "Nadia still has to pay"], []]);
  await db.subscription.updateMany({ where: { clientId: id }, data: { endDate: new Date(addDays(today, 1)) } });
  assert.equal((await bell(nadia)).unread, 1);
  await db.subscription.updateMany({ where: { clientId: id }, data: { endDate: new Date(addDays(today, -1)) } });
  assert.deepEqual(mine(await bell(owner)).map((n: any) => n.kind), ["EXPIRED"]);
  await db.subscription.updateMany({ where: { clientId: id }, data: { endDate: new Date(addDays(today, 3)) } });

  // The expiry can be corrected on the client's form; other changes leave it alone.
  const edit = (body: object) => call("PUT", `/clients/${id}`, { cookie: owner, body: { name: "Nadia", email: "nadia@test.local", status: "ACTIVE", ...body } });
  const saved = { price: 300, startDate: start, endDate: addDays(today, 3) };
  assert.equal((await edit({ membership: { ...saved, endDate: addDays(today, 5) } })).status, 200);
  assert.deepEqual([(await detail()).membership.endDate, mine(await bell(owner))[0].endDate], [addDays(today, 5), addDays(today, 5)]);
  assert.equal((await edit({ membership: { ...saved, endDate: addDays(start, -1) } })).status, 400);
  assert.equal((await edit({ membership: { ...saved, price: -1 } })).status, 400);
  assert.equal((await edit({ membership: { ...saved, startDate: "0023-11-11" } })).status, 400);
  assert.equal((await edit({ joinedOn: "0226-05-22" })).status, 400);
  assert.equal((await edit({})).status, 200);
  assert.equal((await detail()).membership.endDate, addDays(today, 5));
  assert.equal((await edit({ membership: { months: 3, price: 900, startDate: today, endDate: periodEnd(today, 3) } })).status, 200);
  c = await detail();
  assert.deepEqual([c.subscriptions.length, c.subscriptions[0].planName, c.subscriptions[0].startDate, c.balance], [1, "3 months", today, 80000]);
  assert.equal((await edit({ membership: { ...saved, months: 1 } })).status, 200);

  // Credit: paid too much, or given by a manager. Dues are paid first.
  const credit = (body: object, cookie = owner) => call("POST", `/clients/${id}/credits`, { cookie, body });
  assert.equal((await credit({ amount: 0, reason: "x y" })).status, 400);
  assert.equal((await credit({ amount: 5 })).status, 400);
  assert.equal((await credit({ amount: 50, reason: "Gift" }, nadia)).status, 403);
  // A part of it changes the notice, the rest ends it.
  await call("POST", "/payments", { cookie: owner, body: { clientId: id, amount: 50, method: "CARD" } });
  assert.deepEqual([await dues(owner), await dues(nadia)], [[[15000, false]], [[15000, false]]]);
  await call("POST", "/payments", { cookie: owner, body: { clientId: id, amount: 200, method: "CARD" } });
  assert.deepEqual([await dues(owner), await dues(nadia)], [[], []]);
  assert.equal((await credit({ amount: 70, reason: "Gift" })).status, 200);
  assert.equal((await credit({ amount: -20, reason: "Correction" })).status, 200);
  c = await detail();
  assert.deepEqual([c.balance, c.subscriptions[0].due, c.credits.map((x: any) => x.amount), c.next.amount], [-10000, 0, [-2000, 7000], 20000]);

  // A renewal continues the next day, uses the credit, and ends the notices.
  const renewed = await call("POST", `/clients/${id}/subscriptions`, { cookie: owner, body: { months: 3, price: 800, payment: { amount: 200, method: "CASH" } } });
  assert.equal(renewed.status, 200, JSON.stringify(renewed.data));
  c = await detail();
  assert.deepEqual([c.kind, c.subscriptions[0].planName, c.subscriptions[0].kind, c.subscriptions[0].startDate, c.subscriptions[0].endDate, c.subscriptions[0].paid, c.balance], ["RENEWAL", "3 months", "RENEWAL", addDays(today, 4), periodEnd(addDays(today, 4), 3), 30000, 50000]);
  // The renewal can not be moved over the membership before it.
  assert.equal((await edit({ membership: { months: 3, price: 800, startDate: today, endDate: periodEnd(today, 3) } })).status, 409);
  const second = (await call("GET", `/payments/${renewed.data.paymentId}/receipt`, { cookie: owner })).data.taking;
  assert.deepEqual([second.plan, second.kind, second.before, second.due], ["3 months", "RENEWAL", 10000, 50000]);
  assert.deepEqual(mine(await bell(owner)), []);
  assert.deepEqual((await bell(nadia)).notices.map((n: any) => n.kind).sort(), ["DUE", "RENEWED"]);

  const { accounts, totals, owing } = (await call("GET", "/payments", { cookie: owner })).data;
  const row = accounts.find((a: any) => a.id === id);
  assert.deepEqual([row.period.planName, row.end, row.balance, row.received], ["3 months", periodEnd(addDays(today, 4), 3), 50000, 55000]);
  assert.equal(totals.due, owing.reduce((n: number, o: any) => n + o.balance, 0));
  assert.equal((await call("GET", "/reports", { cookie: owner })).data.months.at(-1).renewed, 1);
  // The graphs add up to the same numbers.
  const centre = (await call("GET", "/dashboard", { cookie: owner })).data;
  const { counts, plans, ending } = centre.clients;
  const total = (rows: { count: number }[]) => rows.reduce((sum, r) => sum + r.count, 0);
  assert.equal(counts.renewedThisMonth, 1);
  assert.equal(counts.running + counts.expired + counts.upcoming + counts.none, counts.clients);
  assert.deepEqual([total(plans), total(ending)], [counts.running, counts.expiring]);
  assert.deepEqual([centre.growth.months.length, centre.growth.months[5].amount], [6, centre.income.month]);
  assert.equal(centre.growth.methods.reduce((sum: number, m: any) => sum + m.amount, 0), centre.income.month);
  assert.deepEqual([centre.money.due, centre.money.received], (({ totals }) => [totals.due, totals.received])((await call("GET", "/payments", { cookie: owner })).data));
  const portal = (await call("GET", "/my/membership", { cookie: nadia })).data;
  assert.deepEqual([portal.balance, portal.visits.total, portal.subscriptions.length], [50000, 0, 2]);

  // Without the payments module no amounts are shown and none can be taken.
  await call("PUT", "/organizations/current/modules", { cookie: owner, body: { disabled: ["payments"] } });
  c = await detail();
  assert.deepEqual([c.balance, c.subscriptions[0].paid, c.payments, c.credits, c.next], [0, null, [], [], null]);
  assert.deepEqual(await listed(), [0, null]);
  assert.equal((await call("POST", `/clients/${id}/subscriptions`, { cookie: owner, body: { months: 1, price: 1, payment: { amount: 1, method: "CASH" } } })).status, 403);
  assert.equal((await detail()).subscriptions.length, 2);
  await call("PUT", "/organizations/current/modules", { cookie: owner, body: { disabled: [] } });
});
