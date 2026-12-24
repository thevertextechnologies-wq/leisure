/** Finds the route, then checks origin, sign-in, role and organization before running it. */
import { enforceRateLimit } from "./auth/rate-limit.js";
import { getSession } from "./auth/session.js";
import { ApiError, toErrorResponse } from "./errors.js";
import { runOnce } from "./idempotency.js";
import { routes } from "./routes.js";
import { MAX_FILE_BYTES } from "./storage.js";

const PREFIX = "/api/v1";
const MAX_BODY_BYTES = 64 * 1024;
const PASSWORD_CHANGE_ALLOWED = new Set(["/auth/me", "/auth/logout", "/auth/change-password"]);

const compiled = routes.map((route) => ({
  route,
  regex: new RegExp(`^${PREFIX}${route.pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`),
}));

/** CSRF guard: browsers always send Origin on state-changing requests. */
function assertSameOrigin(req: Request) {
  if (req.method === "GET") return;
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new Error("APP_URL must be configured.");
  if (req.headers.get("origin") !== new URL(appUrl).origin) throw new ApiError(403, "Request origin is not allowed");
}

async function readJson(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "That request is too large");
  // The database cannot store the zero character, and nobody can type it.
  if (text.includes("\\u0000")) throw new ApiError(400, "Invalid request");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "Invalid request");
  }
}

async function readFile(req: Request) {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) throw new ApiError(400, "Choose a file");
  if (bytes.length > MAX_FILE_BYTES) throw new ApiError(413, "Files can be at most 4 MB");
  return bytes;
}

export async function dispatch(req: Request): Promise<Response> {
  try {
    const { pathname, search } = new URL(req.url);
    if (/%00/.test(pathname + search)) throw new ApiError(400, "Invalid request");
    const matches = compiled.flatMap(({ route, regex }) => {
      const hit = regex.exec(pathname);
      return hit ? [{ route, params: { ...hit.groups } }] : [];
    });
    const found = matches.find((m) => m.route.method === req.method);
    if (!found) throw new ApiError(matches.length ? 405 : 404, matches.length ? "Method not allowed" : "Not found");

    assertSameOrigin(req);
    const { route, params } = found;
    const ctx = { req, params, body: () => readJson(req), file: () => readFile(req) };

    let result: unknown;
    if (route.access === "public") {
      result = await route.handle(ctx);
    } else {
      const session = await getSession(req);
      if (!session) throw new ApiError(401, "Please sign in");
      if (session.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(route.pattern)) {
        throw new ApiError(403, "Please change your password to continue", "PASSWORD_CHANGE_REQUIRED");
      }
      if (route.access !== "any" && !route.access.includes(session.role)) {
        throw new ApiError(403, "You don't have permission for this");
      }
      if (route.module && !session.modules.includes(route.module)) {
        throw new ApiError(403, "This module is turned off for this organization");
      }
      // The active organization is shared by all tabs. If another tab switched it,
      // refuse, so nothing is read from or saved to the wrong organization.
      const expected = req.headers.get("x-company-id");
      if (expected && expected !== session.companyId) {
        throw new ApiError(409, "You switched organization in another tab", "ORGANIZATION_CHANGED");
      }
      const file = async () => {
        await enforceRateLimit(`upload:${session.userId}`, 100, 15 * 60 * 1000);
        return ctx.file();
      };
      const work = () => route.handle({ ...ctx, session, file });
      result = await (route.secret ? work() : runOnce(session, req, work));
    }
    return result instanceof Response ? result : Response.json(result ?? { ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
