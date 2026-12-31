import assert from "node:assert/strict";
import { after, test } from "node:test";
import { staffRoles } from "../shared/config.js";
import { OWNER_PASSWORD, setup } from "./setup.js";

const { db, raw, call, signIn, owner, gym } = await setup("leisure_test_team");
const { addDays, todayIn } = await import("../server/modules/dates.js");
const today = todayIn("Asia/Dubai");
after(() => db.$disconnect());

const get = async (path: string, cookie = owner) => (await call("GET", path, { cookie })).data;
const status = async (method: string, path: string, cookie: string, body?: unknown) => (await call(method, path, { cookie, body })).status;
async function enter(email: string) {
  const first = await signIn(email, "welcome123");
  await call("POST", "/auth/change-password", { cookie: first.cookie, body: { currentPassword: "welcome123", newPassword: "teampass11" } });
  return first.cookie!;
}
const people: Record<string, { staff: string; cookie: string; user: string }> = {};
async function hire(name: string, role: string, by = owner) {
  const email = `${name.toLowerCase()}@test.local`;
  const staff = (await call("POST", "/staff", { cookie: by, body: { name, email, isTrainer: role === "TRAINER", monthlySalary: 4000 } })).data.id;
  const login = await call("POST", `/staff/${staff}/login`, { cookie: by, body: { role, password: "welcome123" } });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  people[name] = { staff, cookie: await enter(email), user: (await db.user.findUniqueOrThrow({ where: { email } })).id };
}
const as = (name: string) => people[name].cookie;
let clientId = "";
let client = "";

test("roles: who may create logins, and what each role reaches", async () => {
  await hire("Mona", "MANAGER");
  await hire("Rida", "RECEPTIONIST", as("Mona"));
  await hire("Tariq", "TRAINER", as("Mona"));
  await hire("Usman", "TRAINER");

  // Nobody can give or take rights at or above their own level.
  assert.equal(await status("POST", `/staff/${people.Rida.staff}/login`, as("Mona"), { role: "MANAGER" }), 403);
  assert.equal(await status("POST", `/staff/${people.Mona.staff}/login`, as("Mona"), { role: "TRAINER" }), 403);
  assert.equal(await status("POST", `/staff/${people.Rida.staff}/login`, owner, { role: "OWNER" }), 400);
  assert.equal(await status("DELETE", `/staff/${people.Mona.staff}`, as("Mona")), 403);
  const extra = (await call("POST", "/staff", { cookie: as("Mona"), body: { name: "Fake", email: "owner@test.local" } })).data.id;
  assert.equal(await status("POST", `/staff/${extra}/login`, as("Mona"), { role: "TRAINER", password: "welcome123" }), 409);
  assert.equal((await signIn("owner@test.local", OWNER_PASSWORD)).status, 200);
  await call("DELETE", `/staff/${extra}`, { cookie: owner });

  // Salaries: only the owner sees them, and a manager's save doesn't erase them.
  assert.equal((await get("/staff", as("Mona"))).find((s: any) => s.name === "Rida").monthlySalary, null);
  assert.equal(await status("PUT", `/staff/${people.Usman.staff}`, as("Mona"), { name: "Usman", email: "usman@test.local", isTrainer: true, monthlySalary: 1 }), 200);
  assert.equal((await get("/staff")).find((s: any) => s.name === "Usman").monthlySalary, 4000);

  const made = await call("POST", "/clients", { cookie: as("Rida"), body: { name: "Hina", email: "hina@test.local", phone: "0501", notes: "secret note", password: "welcome123" } });
  assert.equal(made.status, 200);
  clientId = made.data.id;
  client = await enter("hina@test.local");
  const allowed: [string, string, string[]][] = [
    ["GET", "/organizations/current", ["owner"]], ["GET", "/staff", ["owner", "Mona"]], ["GET", "/reports", ["owner", "Mona"]], ["GET", "/attendance", ["owner", "Mona"]],
    ["GET", "/clients", ["owner", "Mona", "Rida"]], ["GET", "/payments", ["owner", "Mona", "Rida"]], ["GET", `/clients/${clientId}`, ["owner", "Mona", "Rida"]],
    ["GET", "/classes", ["owner", "Mona", "Rida", "Tariq"]], ["GET", "/dashboard", ["owner", "Mona", "Rida", "Tariq"]], ["GET", "/chat", ["owner", "Mona", "Rida", "Tariq"]],
    ["GET", "/boards", ["owner", "Mona", "Rida", "Tariq"]], ["GET", "/training", ["owner", "Mona", "Rida", "Tariq"]], ["GET", "/my/membership", ["client"]],
  ];
  const cookies: Record<string, string> = { owner, Mona: as("Mona"), Rida: as("Rida"), Tariq: as("Tariq"), client };
  for (const [method, path, who] of allowed) {
    for (const [name, cookie] of Object.entries(cookies)) assert.equal(await status(method, path, cookie), who.includes(name) ? 200 : 403, `${name} ${path}`);
  }
  assert.equal(await status("DELETE", `/clients/${clientId}`, as("Rida")), 403);
  assert.equal(await status("POST", "/locations", as("Mona"), {}), 403);

  // The name of the organization: only the owner changes it, and only of the open one.
  for (const cookie of [as("Mona"), as("Rida"), as("Tariq"), client]) assert.equal(await status("PUT", "/organizations/current/name", cookie, { name: "Taken over" }), 403);
  assert.equal(await status("PUT", "/organizations/current/name", owner, { name: " " }), 400);
  const { name: oldName, ...details } = await get("/organizations/current");
  assert.equal(await status("PUT", "/organizations/current/name", owner, { name: "New Name Gym", country: "PK" }), 200);
  assert.deepEqual(await get("/organizations/current"), { name: "New Name Gym", ...details });
  assert.equal((await get("/auth/me", as("Rida"))).user.companyName, "New Name Gym");
  assert.equal(await status("PUT", "/organizations/current/name", owner, { name: oldName }), 200);

  // Dashboards contain only what the role may see.
  const trainer = await get("/dashboard", as("Tariq"));
  assert.deepEqual([trainer.clients, trainer.income, trainer.visits, trainer.onDuty], [null, null, null, null]);
  const desk = await get("/dashboard", as("Rida"));
  assert.deepEqual([desk.income, desk.onDuty, desk.clients.counts.clients], [null, null, 1]);
  assert.equal((await get("/dashboard")).visits.trend.length, 7);
});

const here = { latitude: 25.2048, longitude: 55.2708, accuracy: 20 };
const away = { ...here, latitude: 25.2148 }; // about 1.1 km north
test("attendance: only at a location, corrections by a manager", async () => {
  const clock = (kind: "in" | "out", name: string, position: object = here) => call("POST", `/my/attendance/clock-${kind}`, { cookie: as(name), body: position });
  assert.equal((await clock("in", "Rida")).status, 409); // no location yet
  assert.equal(await status("POST", "/locations", owner, { name: "Marina", latitude: 25.2048, longitude: 55.2708, radiusM: 10 }), 400);
  assert.equal(await status("POST", "/locations", owner, { name: "Marina", latitude: 25.2048, longitude: 55.2708, radiusM: 100 }), 200);
  // Only the owner sets, changes or deletes a location, whatever role somebody else has.
  const [marina] = await get("/locations");
  const moved = { name: "Moved", latitude: 24, longitude: 54, radiusM: 500 };
  const refused = async (who: string, cookie: string, expected: number) => {
    for (const [method, path] of [["POST", "/locations"], ["PUT", `/locations/${marina.id}`], ["DELETE", `/locations/${marina.id}`]]) assert.equal(await status(method, path, cookie, moved), expected, `${who} ${method}`);
  };
  for (const role of Object.keys(staffRoles) as (keyof typeof staffRoles)[]) {
    await db.organizationMember.updateMany({ where: { userId: people.Rida.user }, data: { role } });
    assert.equal((await get("/auth/me", as("Rida"))).user.role, role);
    await refused(role, as("Rida"), 403);
  }
  await db.organizationMember.updateMany({ where: { userId: people.Rida.user }, data: { role: "RECEPTIONIST" } });
  await refused("client", client, 403);
  await refused("signed out", "", 401);
  assert.deepEqual(await get("/locations"), [marina]);
  const far = await clock("in", "Rida", away);
  assert.deepEqual([far.status, far.data.code], [403, "OUTSIDE_LOCATION"]);
  assert.match(far.data.error, /1\.1 km from Marina/);
  assert.equal((await clock("in", "Rida", { ...here, accuracy: 5000 })).status, 400);
  assert.deepEqual((await Promise.all([clock("in", "Rida"), clock("in", "Rida")])).map((r) => r.status).sort(), [200, 409]);
  assert.equal((await get("/my/attendance", as("Rida"))).open.inLocation, "Marina");
  assert.equal((await get("/dashboard")).onDuty[0].personName, "Rida");
  assert.equal((await clock("out", "Rida", away)).status, 200);
  assert.equal((await clock("out", "Rida")).status, 409);
  const { records } = await get("/attendance");
  assert.deepEqual([records.length, records[0].outOutside, records[0].outLocation], [1, true, null]);
  await db.attendance.update({ where: { id: records[0].id }, data: { clockInAt: new Date(Date.now() - 2 * 86_400_000) } });
  assert.equal(await status("PUT", `/attendance/${records[0].id}`, as("Rida"), { clockIn: "09:00", clockOut: "17:30" }), 403);
  assert.equal(await status("PUT", `/attendance/${records[0].id}`, as("Mona"), { clockIn: "22:00", clockOut: "06:00" }), 200);
  const own = (await get("/my/attendance", as("Rida"))).recent[0];
  assert.deepEqual([own.minutes, own.corrected], [480, true]);

  // Clients check in themselves with the same rule, and need a membership.
  assert.equal(await status("POST", "/my/checkin", client, away), 403);
  assert.equal((await call("POST", "/my/checkin", { cookie: client, body: here })).data.code, "NO_MEMBERSHIP");
  const plan = (await call("POST", "/plans", { cookie: owner, body: { name: "Month", price: 100, durationMonths: 1 } })).data.id;
  await call("POST", `/clients/${clientId}/subscriptions`, { cookie: as("Rida"), body: { planId: plan } });
  assert.equal((await call("POST", "/my/checkin", { cookie: client, body: here })).data.location, "Marina");
  const { visits } = await get("/dashboard");
  assert.deepEqual(visits.places, [{ name: "Marina", count: 1 }]);
  assert.deepEqual([visits.hours.length, visits.hours.reduce((a: number, b: number) => a + b, 0)], [24, visits.today]);
});

test("training: a trainer reaches only their own clients", async () => {
  const session = { clientId, title: "Leg day", day: addDays(today, -1), time: "18:00", durationMinutes: 60, weightKg: 61.5, status: "DONE" };
  assert.equal((await get("/training", as("Tariq"))).clients.length, 0);
  assert.equal(await status("POST", "/training", as("Tariq"), session), 404);
  assert.equal(await status("PUT", `/clients/${clientId}/training-plan`, as("Rida"), { goal: "Lose 5 kg", trainingPlan: "Squats 3x10", trainerId: people.Tariq.staff }), 200);
  assert.equal(await status("PUT", `/clients/${clientId}/training-plan`, as("Usman"), { goal: "x" }), 404);
  assert.equal(await status("PUT", `/clients/${clientId}/training-plan`, as("Tariq"), { goal: "Lose 4 kg", trainingPlan: "Squats 4x10", trainerId: people.Usman.staff }), 200);
  assert.equal(await status("POST", "/training", as("Tariq"), { ...session, day: addDays(today, 1) }), 400); // future can't be done
  assert.equal(await status("POST", "/training", as("Tariq"), session), 200);
  const mine = await get("/my/membership", client);
  assert.deepEqual([mine.goal, mine.trainer.name, mine.training[0].weightKg, mine.training[0].trainer.name], ["Lose 4 kg", "Tariq", 61.5, "Tariq"]);
  assert.ok(!JSON.stringify(mine).includes("secret note"));
  const list = await get(`/training?from=${addDays(today, -2)}`, as("Tariq"));
  assert.ok(!JSON.stringify(list).includes("0501")); // no phone numbers
  assert.equal((await get(`/training?from=${addDays(today, -2)}`, as("Usman"))).sessions.length, 0);
  assert.equal(await status("DELETE", `/training/${list.sessions[0].id}`, as("Usman")), 404);
});

test("the radius of 100 steps is kept, and vague positions are refused", async () => {
  await db.attendance.deleteMany();
  await db.location.updateMany({ data: { radiusM: 75 } });
  // One degree of latitude is about 111 km.
  const at = (metres: number, accuracy: number) => ({ ...here, latitude: here.latitude + metres / 111_195, accuracy });
  const clock = async (metres: number, accuracy: number) => {
    const res = await status("POST", "/my/attendance/clock-in", as("Rida"), at(metres, accuracy));
    await db.attendance.deleteMany();
    return res;
  };
  assert.deepEqual([await clock(60, 5), await clock(100, 30), await clock(100, 5), await clock(120, 90), await clock(10, 150)], [200, 200, 403, 403, 400]);
});

test("accountant and gym staff: own tools, no clients' profiles", async () => {
  await hire("Adil", "ACCOUNTANT", as("Mona"));
  await hire("Bilal", "STAFF", as("Mona"));
  const reach: [string, number, number][] = [
    ["/payments", 200, 403], ["/reports", 200, 403], ["/clients", 403, 403], [`/clients/${clientId}`, 403, 403], ["/checkins/month", 403, 403], ["/training", 403, 403], ["/classes", 403, 403],
    ["/attendance", 403, 403], ["/staff", 403, 403], ["/my/attendance", 200, 200], ["/boards", 200, 200], ["/chat", 200, 200], ["/tickets", 200, 200], ["/dashboard", 200, 200],
  ];
  for (const [path, accountant, staff] of reach) assert.deepEqual([await status("GET", path, as("Adil")), await status("GET", path, as("Bilal"))], [accountant, staff], path);
  assert.equal(await status("POST", "/payments", as("Adil"), { clientId, amount: 50, method: "CASH" }), 200);
  assert.equal(await status("POST", "/payments", as("Bilal"), { clientId, amount: 50, method: "CASH" }), 403);
  // The receipt shows the client and what they were taking when they paid, also after it changes.
  const paid = await db.payment.findFirstOrThrow();
  await db.client.update({ where: { id: clientId }, data: { trainerId: null } });
  const receipt = await get(`/payments/${paid.id}/receipt`, as("Adil"));
  assert.deepEqual([receipt.clientName, receipt.taking.plan, receipt.taking.trainer, receipt.taking.training], ["Hina", "Month", "Tariq", ["Leg day"]]);
  assert.equal((await get(`/payments/${paid.id}/receipt`, client)).clientName, "Hina");
  await db.client.update({ where: { id: clientId }, data: { trainerId: people.Tariq.staff } });
  await db.payment.deleteMany(); // a client with payments can not be deleted, which a later test does
  // A trainer sees their own clients, a manager who looks after whom.
  assert.deepEqual((await get("/dashboard", as("Tariq"))).myClients.total, 1);
  assert.deepEqual((await get("/dashboard", as("Usman"))).myClients, { total: 0, planned: 0 });
  assert.deepEqual((await get("/dashboard")).trainers.find((x: any) => x.name === "Tariq").clients, 1);
  assert.equal((await get("/dashboard", as("Rida"))).trainers, null);
  const board = await get("/dashboard", as("Bilal"));
  assert.deepEqual([board.clients, board.income, board.classes, board.training, board.onDuty], [null, null, null, null, null]);
  assert.deepEqual([board.growth, board.money, board.tickets, board.staff, board.visits], [null, null, null, null, null]);
  const books = await get("/dashboard", as("Adil"));
  assert.ok(books.income && books.growth.methods && books.money);
  assert.deepEqual([books.clients, books.tickets, books.staff], [null, null, null]);
  assert.deepEqual([(await get("/dashboard", as("Rida"))).growth, (await get("/dashboard", as("Tariq"))).growth], [null, null]);
  // Same rank or higher can't be handed out by an accountant, and staff can't see each other's hours.
  assert.equal(await status("POST", `/staff/${people.Bilal.staff}/login`, as("Adil"), { role: "MANAGER" }), 403);

  assert.equal(await status("POST", "/my/attendance/clock-in", as("Bilal"), here), 200);
  const month = await get("/attendance");
  assert.deepEqual(month.totals.map((x: any) => [x.person, x.role]), [["Bilal", "STAFF"]]);
});

test("clients' attendance: visits per month, for everyone or one client", async () => {
  const month = await get("/checkins/month", as("Rida"));
  const hina = month.clients.find((c: any) => c.name === "Hina");
  assert.ok(hina.visits >= 1 && hina.last);
  assert.equal(month.visits.filter((v: any) => v.name === "Hina").length, hina.visits);
  assert.equal((await get(`/checkins/month?client=${hina.id}`)).visits.length, hina.visits);
  assert.equal((await get("/checkins/month?client=someone-else")).visits.length, 0);
  const past = await get("/checkins/month?month=2020-01");
  assert.deepEqual([past.month, past.visits.length, past.clients.find((c: any) => c.name === "Hina").visits], ["2020-01", 0, 0]);
});

test("shifts: a late first clock-in is marked, a return after a break is not", async () => {
  await db.attendance.deleteMany();
  const { dayIn, zonedTime } = await import("../server/modules/dates.js");
  const local = (date: Date) => date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });
  assert.equal(await status("PUT", `/staff/${people.Rida.staff}`, owner, { name: "Rida", email: "rida@test.local", shiftStart: "25:00" }), 400);
  assert.equal(await status("PUT", `/staff/${people.Rida.staff}`, owner, { name: "Rida", email: "rida@test.local", shiftStart: "09:00", shiftEnd: "17:00" }), 200);
  const clock = (kind: string) => status("POST", `/my/attendance/clock-${kind}`, as("Rida"), here);
  assert.deepEqual([await clock("in"), await clock("out"), await clock("in")], [200, 200, 200]);
  const rows = await db.attendance.findMany({ orderBy: { clockInAt: "asc" } });
  assert.deepEqual(rows.map((r) => r.shiftStart), ["09:00", null]);
  const yesterday = addDays(dayIn(new Date(), "Asia/Dubai"), -1);
  const lateAt = async (time: string, shiftStart = "09:00", day = yesterday) => {
    const clockInAt = zonedTime(day, time, "Asia/Dubai");
    await db.attendance.update({ where: { id: rows[0].id }, data: { shiftStart, clockInAt, clockOutAt: new Date(clockInAt.getTime() + 3_600_000) } });
    assert.equal(local(clockInAt), time);
    return (await get("/my/attendance", as("Rida"))).recent.find((r: any) => r.id === rows[0].id).late;
  };
  assert.deepEqual([await lateAt("08:50"), await lateAt("09:10"), await lateAt("09:25"), await lateAt("00:20", "23:45"), await lateAt("23:50", "00:00")], [0, 0, 25, 35, 0]);
});

test("boards: order, assignees, private boards", async () => {
  const id = (await call("POST", "/boards", { cookie: as("Mona"), body: { name: "Floor" } })).data.id;
  const hidden = (await call("POST", "/boards", { cookie: owner, body: { name: "Hiring", managersOnly: true } })).data.id;
  assert.equal(await status("GET", `/boards/${hidden}`, as("Mona")), 200);
  assert.equal(await status("GET", `/boards/${hidden}`, as("Tariq")), 404);
  assert.equal(await status("POST", "/boards", as("Tariq"), { name: "Mine" }), 403);
  const [todo, doing, , done] = (await get(`/boards/${id}`)).lists;
  const [hiddenList] = (await get(`/boards/${hidden}`)).lists;
  const add = async (title: string, list = todo.id) => (await call("POST", `/lists/${list}/cards`, { cookie: as("Tariq"), body: { title } })).data.id;
  const [a, b, c] = [await add("Card A"), await add("Card B"), await add("Card C")];
  assert.equal(await status("POST", `/lists/${hiddenList.id}/cards`, as("Tariq"), { title: "Peek" }), 404);
  const move = (card: string, listId: string, beforeId?: string) => status("PUT", `/cards/${card}/move`, as("Tariq"), { listId, beforeId });
  assert.equal(await move(c, todo.id, a), 200);
  assert.equal(await move(b, doing.id), 200);
  assert.equal(await move(a, hiddenList.id), 404);
  let lists = (await get(`/boards/${id}`)).lists;
  assert.deepEqual(lists.map((l: any) => l.cards.map((x: any) => x.title)), [["Card C", "Card A"], ["Card B"], [], []]);

  const card = { title: "Card A", priority: "HIGH", dueOn: addDays(today, -1), assigneeIds: [people.Tariq.user], checklist: [{ text: "one", done: true }, { text: "two", done: false }] };
  assert.equal(await status("PUT", `/cards/${a}`, as("Rida"), { ...card, assigneeIds: ["nobody"] }), 400);
  assert.equal(await status("PUT", `/cards/${a}`, as("Rida"), { ...card, assigneeIds: [(await db.user.findUniqueOrThrow({ where: { email: "hina@test.local" } })).id] }), 400); // a client
  assert.equal(await status("PUT", `/cards/${a}`, as("Rida"), card), 200);
  assert.equal(await status("POST", `/cards/${a}/comments`, as("Tariq"), { body: "On it" }), 200);
  assert.equal((await get(`/cards/${a}`)).comments[0].authorName, "Tariq");
  assert.deepEqual((await get("/dashboard", as("Tariq"))).cards.map((x: any) => [x.title, x.overdue]), [["Card A", true]]);
  assert.equal(await status("DELETE", `/lists/${todo.id}`, owner), 409);
  await move(a, done.id);
  lists = (await get(`/boards/${id}`)).lists;
  assert.deepEqual([lists[3].cards[0].checked, lists[3].cards[0].items, lists[3].cards[0].overdue], [1, 2, false]);
  assert.equal((await get("/dashboard", as("Tariq"))).cards.length, 0);
});

test("chat and attachments stay with their members", async (t) => {
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: { body: FormData }) => {
    sent.push(`${url.split("/demo/")[1]} ${init.body.get("public_id")}`);
    return Response.json({ secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${init.body.get("public_id")}` });
  });
  const upload = async (path: string, cookie: string, bytes = Buffer.from("\xff\xd8\xff image", "latin1"), method = "POST") => (await raw(method, path, cookie, new Uint8Array(bytes), { "x-file-name": "pic.jpg" })).status;

  const direct = (await call("POST", "/chat", { cookie: as("Rida"), body: { userIds: [people.Tariq.user] } })).data.id;
  assert.equal((await call("POST", "/chat", { cookie: as("Tariq"), body: { userIds: [people.Rida.user] } })).data.id, direct);
  assert.equal(await status("POST", `/chat/${direct}/messages`, as("Rida"), { body: "Hello" }), 200);
  assert.equal(await upload(`/chat/${direct}/files`, as("Rida")), 200);
  assert.equal(await upload(`/chat/${direct}/files`, as("Rida"), Buffer.from("MZ program")), 400);
  assert.equal((await get("/badges", as("Tariq")))["/chat"], 2);
  assert.equal(await status("GET", `/chat/${direct}`, owner), 404); // not even the owner
  const room = await get(`/chat/${direct}`, as("Tariq"));
  assert.deepEqual(room.messages.map((m: any) => [m.body, m.mine]), [["Hello", false], ["", false]]);
  assert.equal((await get("/badges", as("Tariq")))["/chat"], 0);
  const file = room.messages[1].attachments[0].id;
  const open = async (cookie: string, id = file) => (await raw("GET", `/attachments/${id}`, cookie, undefined)).status;
  assert.deepEqual([await open(as("Tariq")), await open(owner), await open(client)], [302, 404, 404]);

  const group = (await call("POST", "/chat", { cookie: owner, body: { userIds: [people.Mona.user, people.Rida.user], name: "Managers" } })).data.id;
  assert.equal(await status("GET", `/chat/${group}`, as("Tariq")), 404);
  // The owner's phone tells of messages until they are read, and never of talks the owner is not in.
  const phone = async (title: RegExp) => (await get("/news")).news.filter((n: any) => title.test(n.title)).map((n: any) => n.body);
  assert.equal(await status("POST", `/chat/${group}/messages`, as("Mona"), { body: "Stock is here" }), 200);
  assert.deepEqual([await phone(/Managers/), await phone(/^Rida/)], [["Stock is here"], []]);
  await get(`/chat/${group}`);
  assert.deepEqual(await phone(/Managers/), []);
  assert.equal(await status("POST", `/chat/${group}/members`, as("Tariq"), { userIds: [people.Tariq.user] }), 404);
  assert.equal(await status("DELETE", `/chat/${group}`, as("Rida")), 200);
  assert.equal(await status("GET", `/chat/${group}`, as("Rida")), 404);
  assert.equal((await get("/chat")).rooms.find((r: any) => r.kind === "TEAM").title, "Everyone");

  // Tickets: the client opens files sent to them, not those on internal notes.
  const ticket = (await call("POST", "/tickets", { cookie: client, body: { subject: "Shower", body: "Cold" } })).data.id;
  assert.deepEqual(await phone(/in ticket/), ["Shower: Cold"]);
  assert.equal(await upload(`/tickets/${ticket}/files`, as("Rida")), 200);
  assert.equal(await upload(`/tickets/${ticket}/files?internal=1`, as("Rida")), 200);
  const files = (await get(`/tickets/${ticket}/messages`, as("Rida"))).flatMap((m: any) => m.attachments.map((x: any) => x.id));
  assert.deepEqual([await open(client, files[0]), await open(client, files[1]), await open(as("Rida"), files[1]), await open(as("Tariq"), files[0])], [302, 404, 302, 404]);
  assert.equal(await status("GET", `/tickets/${ticket}/messages`, as("Tariq")), 404);
  assert.equal(await status("PUT", `/tickets/${ticket}`, as("Rida"), { status: "IN_PROGRESS", assigneeId: people.Tariq.user }), 200);
  assert.equal(await status("PUT", `/tickets/${ticket}`, as("Tariq"), { status: "RESOLVED", assigneeId: people.Usman.user }), 200);
  const after = (await get("/tickets")).tickets.find((x: any) => x.id === ticket);
  assert.deepEqual([after.status, after.assignee.name], ["RESOLVED", "Tariq"]);

  // Own picture and progress pictures.
  assert.equal(await upload("/auth/photo", as("Tariq"), undefined, "PUT"), 200);
  assert.ok((await get("/auth/me", as("Tariq"))).user.photoUrl);
  assert.equal(await upload("/auth/photo", client, undefined, "PUT"), 200);
  assert.equal((await get("/auth/me", client)).user.photoUrl, (await get(`/clients/${clientId}`)).photoUrl);
  assert.equal(await upload("/my/pictures", client), 200);
  assert.equal(await upload("/my/pictures", client, Buffer.from("%PDF-1.7")), 400);
  assert.equal(await upload(`/clients/${clientId}/files`, as("Rida"), Buffer.from("%PDF-1.7")), 200);
  const profile = await get(`/clients/${clientId}`);
  assert.deepEqual([profile.pictures.length, profile.files.length], [1, 1]);
  assert.equal((await raw("GET", `/my/pictures/${profile.pictures[0].id}`, client, undefined)).status, 302);
  assert.equal((await raw("GET", `/my/pictures/${profile.files[0].id}`, client, undefined)).status, 404); // a document

  // Deleting the client removes every stored file of theirs.
  sent.length = 0;
  assert.equal(await status("DELETE", `/clients/${clientId}`, owner), 200);
  assert.equal(sent.filter((s) => s.startsWith("raw/destroy")).length, 4);
  assert.equal(sent.filter((s) => s.startsWith("image/destroy")).length, 1);
});

test("another organization sees nothing, and leaving staff lose access", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ result: "ok" }));
  const board = (await get("/boards"))[0].id;
  const [location] = await get("/locations");
  await call("POST", "/organizations", { cookie: owner, body: { name: "Second", country: "AE" } });
  assert.deepEqual([(await get("/boards")).length, (await get("/tickets")).tickets.length, (await get("/locations")).length, (await get("/chat")).people.length, (await get("/attendance")).records.length], [0, 0, 0, 0, 0]);
  assert.equal(await status("GET", `/boards/${board}`, owner), 404);
  assert.equal(await status("DELETE", `/locations/${location.id}`, owner), 404);
  assert.equal(await status("POST", "/chat", owner, { userIds: [people.Mona.user] }), 400);
  assert.equal(await status("POST", "/clients", owner, { name: "Wrong", locationId: location.id }), 400);
  assert.equal(await status("POST", `/staff/${people.Mona.staff}/login`, owner, { role: "TRAINER" }), 404);
  const { organizations } = await get("/auth/me");
  await call("POST", "/organizations/switch", { cookie: owner, body: { membershipId: organizations.find((o: any) => o.companyId === gym).membershipId } });

  // Activity is for the owner; signing out other devices ends their sessions.
  assert.equal(await status("GET", "/activity", as("Mona")), 403);
  assert.ok((await get("/activity")).some((a: any) => a.action === "client.delete" && a.user.name === "Owner"));
  const second = (await signIn("mona@test.local", "teampass11")).cookie!;
  assert.equal((await get("/auth/devices", second)).length, 2);
  assert.equal(await status("DELETE", "/auth/devices", second), 200);
  assert.deepEqual([await status("GET", "/boards", as("Mona")), await status("GET", "/boards", second)], [401, 200]);

  assert.equal(await status("PUT", `/staff/${people.Usman.staff}`, owner, { name: "Usman", email: "usman@test.local", isActive: false }), 200);
  assert.equal(await status("GET", "/boards", as("Usman")), 401);
  assert.equal(await status("DELETE", `/staff/${people.Tariq.staff}`, owner), 200);
  assert.equal(await status("GET", "/boards", as("Tariq")), 401);
  assert.equal(await db.user.count({ where: { email: "tariq@test.local" } }), 0);
});
