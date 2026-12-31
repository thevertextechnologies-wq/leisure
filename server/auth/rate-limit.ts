import { createHash } from "node:crypto";
import { db } from "../db.js";
import { ApiError } from "../errors.js";

/** Counts attempts in PostgreSQL (atomic, shared by all servers). Identifiers are stored hashed. */
export async function enforceRateLimit(identifier: string, limit: number, windowMs: number) {
  const key = createHash("sha256").update(identifier).digest("hex");
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" AS b ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN b."resetAt" <= ${now} THEN 1 ELSE b."count" + 1 END,
      "resetAt" = CASE WHEN b."resetAt" <= ${now} THEN ${resetAt} ELSE b."resetAt" END
    RETURNING "count"`;
  if (!row || row.count > limit) throw new ApiError(429, "Too many attempts. Please try again later.");
}

/** Platform-set headers first; the left-most X-Forwarded-For entry can be forged, so use the right-most. */
export function clientIp(req: Request) {
  // Railway puts the visitor here; the header of Vercel could be made up there.
  if (process.env.RAILWAY_ENVIRONMENT_ID) return req.headers.get("x-real-ip")?.trim() || "local";
  return (
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "local"
  );
}
