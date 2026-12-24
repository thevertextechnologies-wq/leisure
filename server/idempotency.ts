/**
 * Runs a change once, however often it is sent. The portal gives every change a key and repeats it
 * after a lost connection; the repeat gets the first answer instead of saving the same thing twice.
 */
import { createHash } from "node:crypto";
import type { Session } from "./auth/session.js";
import { db } from "./db.js";
import { ApiError } from "./errors.js";

/** Longer than a request can run (vercel.json: 60 seconds), so an abandoned one can be taken over. */
const ABANDONED_MS = 90_000;
const KEEP_MS = 24 * 3_600_000;
const WAIT_MS = 8000;

export async function runOnce(session: Session, req: Request, work: () => Promise<unknown>): Promise<unknown> {
  const sent = req.headers.get("idempotency-key");
  if (!sent || req.method === "GET") return work();
  if (!/^[\w-]{16,100}$/.test(sent)) throw new ApiError(400, "Invalid request");
  const key = createHash("sha256").update([session.userId, session.companyId, req.method, new URL(req.url).pathname, sent].join("\n")).digest("hex");

  for (const end = Date.now() + WAIT_MS; ; ) {
    const now = new Date();
    // One statement, so of two requests at the same moment only one gets the row.
    const claimed = await db.$executeRaw`
      INSERT INTO "IdempotentRequest" AS r ("key", "startedAt") VALUES (${key}, ${now})
      ON CONFLICT ("key") DO UPDATE SET "startedAt" = ${now} WHERE r."result" IS NULL AND r."startedAt" < ${new Date(now.getTime() - ABANDONED_MS)}`;
    if (claimed) break;
    const earlier = await db.idempotentRequest.findUnique({ where: { key } });
    if (earlier?.result) return JSON.parse(earlier.result);
    if (Date.now() > end) throw new ApiError(409, "This is still being saved. Please wait a moment.", "IN_PROGRESS");
    await new Promise((done) => setTimeout(done, 150));
  }

  let result: unknown;
  try {
    result = await work();
  } catch (error) {
    // Nothing was saved, so the same key may try again.
    await db.idempotentRequest.deleteMany({ where: { key } });
    throw error;
  }
  if (result instanceof Response) await db.idempotentRequest.deleteMany({ where: { key } });
  else await db.idempotentRequest.update({ where: { key }, data: { result: JSON.stringify(result ?? { ok: true }) } });
  if (Math.random() < 0.01) await db.idempotentRequest.deleteMany({ where: { startedAt: { lt: new Date(Date.now() - KEEP_MS) } } });
  return result;
}
