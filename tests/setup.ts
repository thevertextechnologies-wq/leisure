/** Runs the real API against a separate test database (start `npm run db:local` first). Each test file has its own. */
import assert from "node:assert/strict";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";

const server = "postgresql://leisure:leisure@127.0.0.1:54329";
export const OWNER_PASSWORD = "owner-password-1";

export async function setup(database: `leisure_test${string}`) {
  const url = `${server}/${database}`;
  Object.assign(process.env, { DATABASE_URL: url, DIRECT_URL: url, AUTH_SECRET: "test-secret-".repeat(4), APP_URL: "http://localhost:5180", CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" });
  const admin = new pg.Client(`${server}/leisure`);
  await admin.connect();
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${database}"`);
  await admin.end();
  await promisify(exec)("npx prisma migrate deploy", { env: process.env });

  const { dispatch } = await import("../server/router.js");
  const { db } = await import("../server/db.js");
  const { hashPassword } = await import("../server/auth/passwords.js");
  await db.$executeRaw`TRUNCATE "Company", "User", "RateLimitBucket" CASCADE`;

  const raw = (method: string, path: string, cookie: string | undefined, body: BodyInit | null | undefined, headers: Record<string, string> = {}) =>
    dispatch(new Request(`http://localhost:5180/api/v1${path}`, { method, headers: { origin: "http://localhost:5180", ...(cookie ? { cookie } : {}), ...headers }, body }));
  async function call(method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; data: any; cookie?: string }> {
    const res = await raw(method, path, opts.cookie, opts.body === undefined ? undefined : JSON.stringify(opts.body), opts.headers);
    return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] };
  }
  const signIn = (email: string, password: string) => call("POST", "/auth/login", { body: { email, password } });

  const company = await db.company.create({
    data: { name: "Gym", memberships: { create: { role: "OWNER", user: { create: { name: "Owner", email: "owner@test.local", passwordHash: await hashPassword(OWNER_PASSWORD) } } } } },
  });
  const owner = (await signIn("owner@test.local", OWNER_PASSWORD)).cookie!;
  assert.ok(owner);
  return { db, raw, call, signIn, owner, gym: company.id };
}
