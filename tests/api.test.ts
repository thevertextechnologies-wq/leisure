/** Runs the real API against the leisure_test database (start `npm run db:local` first). */
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { after, before, test } from "node:test";

const url = "postgresql://leisure:leisure@127.0.0.1:54329/leisure_test";
Object.assign(process.env, { DATABASE_URL: url, DIRECT_URL: url, AUTH_SECRET: "test-secret-".repeat(4), APP_URL: "http://localhost:5180", CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" });

const { signParams } = await import("../server/storage.js");
const { dispatch } = await import("../server/router.js");
const { db } = await import("../server/db.js");
const { hashPassword } = await import("../server/auth/passwords.js");
const { periodEnd, addDays, todayIn } = await import("../server/modules/dates.js");
const { membershipOf } = await import("../server/modules/clients.js");

type Result = { status: number; data: any; cookie?: string };
async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Result> {
  const res = await dispatch(
    new Request(`http://localhost:5180/api/v1${path}`, {
      method,
      headers: { origin: "http://localhost:5180", ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
const signIn = (email: string, password: string) => call("POST", "/auth/login", { body: { email, password } });

const OWNER_PASSWORD = "owner-password-1";
const today = todayIn("Asia/Karachi");
let owner = "";
let gym = "";

before(async () => {
  execSync("npx prisma migrate deploy", { env: process.env, stdio: "pipe" });
  await db.$executeRaw`TRUNCATE "Company", "User", "RateLimitBucket" CASCADE`;
  const company = await db.company.create({
    data: {
      name: "Gym",
      memberships: { create: { role: "OWNER", user: { create: { name: "Owner", email: "owner@test.local", passwordHash: await hashPassword(OWNER_PASSWORD) } } } },
    },
  });
  gym = company.id;
  owner = (await signIn("owner@test.local", OWNER_PASSWORD)).cookie!;
  assert.ok(owner);
});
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

  const second = await call("POST", "/organizations", { cookie: owner, body: { name: "Second" } });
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
    const res = await dispatch(new Request(`http://localhost:5180/api/v1${path}`, { method, headers: { origin: "http://localhost:5180", cookie, "x-file-name": encodeURIComponent("CNIC علی.pdf") }, body: bytes && new Uint8Array(bytes) }));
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
