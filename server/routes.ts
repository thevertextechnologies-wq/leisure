/** Every API endpoint, with who may call it. */
import { clientIp, enforceRateLimit } from "./auth/rate-limit.js";
import { changePassword, changePasswordInput, login, loginInput, ownAccountInput, updateOwnAccount } from "./auth/service.js";
import { clearedCookie, type Session } from "./auth/session.js";
import { db } from "./db.js";
import * as clients from "./modules/clients.js";
import * as files from "./modules/files.js";
import * as orgs from "./modules/organizations.js";
import * as plans from "./modules/plans.js";
import { storageReady } from "./storage.js";

type Params = Record<string, string>;
type Context = { req: Request; params: Params; session: Session; body: () => Promise<unknown>; file: () => Promise<Uint8Array<ArrayBuffer>> };
type PublicContext = Omit<Context, "session">;

export type Route = { method: string; pattern: string } & (
  | { access: "public"; handle: (ctx: PublicContext) => Promise<unknown> }
  | { access: "any" | "owner" | "client"; handle: (ctx: Context) => Promise<unknown> }
);

const withCookie = (cookie: string) => Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } });
/** The original file name travels URL-encoded in a header, next to the raw file body. */
function fileName(req: Request) {
  let name = "";
  try {
    name = decodeURIComponent(req.headers.get("x-file-name") ?? "");
  } catch {
    // Badly encoded: use the fallback.
  }
  return name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 150) || "File";
}
const FIFTEEN_MINUTES = 15 * 60 * 1000;

export const routes: Route[] = [
  // Account
  {
    method: "POST", pattern: "/auth/login", access: "public",
    handle: async ({ req, body }) => {
      const input = loginInput.parse(await body());
      await enforceRateLimit(`login:ip:${clientIp(req)}`, 50, FIFTEEN_MINUTES);
      await enforceRateLimit(`login:email:${input.email}`, 10, FIFTEEN_MINUTES);
      return withCookie(await login(input));
    },
  },
  {
    method: "POST", pattern: "/auth/logout", access: "any",
    handle: async ({ session }) => {
      await db.authSession.update({ where: { id: session.sessionId }, data: { revokedAt: new Date() } });
      return withCookie(clearedCookie());
    },
  },
  {
    method: "GET", pattern: "/auth/me", access: "any",
    handle: async ({ session }) => {
      const { sessionId: _s, userId: _u, membershipId: _m, ...user } = session;
      return { user, organizations: await orgs.listOrganizations(session), uploads: storageReady() };
    },
  },
  {
    method: "POST", pattern: "/auth/change-password", access: "any",
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return changePassword(session, changePasswordInput.parse(await body()));
    },
  },
  {
    method: "PUT", pattern: "/auth/account", access: "owner",
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return updateOwnAccount(session, ownAccountInput.parse(await body()));
    },
  },

  // Organizations
  { method: "POST", pattern: "/organizations/switch", access: "any", handle: async ({ session, body }) => orgs.switchOrganization(session, orgs.switchInput.parse(await body()).membershipId) },
  { method: "POST", pattern: "/organizations", access: "owner", handle: async ({ session, body }) => orgs.createOrganization(session, orgs.organizationInput.parse(await body())) },
  { method: "GET", pattern: "/organizations/current", access: "owner", handle: ({ session }) => orgs.getOrganization(session) },
  { method: "PUT", pattern: "/organizations/current", access: "owner", handle: async ({ session, body }) => orgs.updateOrganization(session, orgs.organizationInput.parse(await body())) },
  { method: "PUT", pattern: "/organizations/current/logo", access: "owner", handle: async ({ session, file }) => files.setLogo(session, await file()) },
  { method: "DELETE", pattern: "/organizations/current/logo", access: "owner", handle: ({ session }) => files.setLogo(session, null) },

  // Owner: the active organization
  { method: "GET", pattern: "/dashboard", access: "owner", handle: ({ session }) => clients.getDashboard(session) },
  { method: "GET", pattern: "/clients", access: "owner", handle: ({ session }) => clients.listClients(session) },
  { method: "POST", pattern: "/clients", access: "owner", handle: async ({ session, body }) => clients.createClient(session, clients.createClientInput.parse(await body())) },
  { method: "GET", pattern: "/clients/:id", access: "owner", handle: ({ session, params }) => clients.getClient(session, params.id) },
  { method: "PUT", pattern: "/clients/:id", access: "owner", handle: async ({ session, params, body }) => clients.updateClient(session, params.id, clients.updateClientInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id", access: "owner", handle: ({ session, params }) => clients.deleteClient(session, params.id) },
  { method: "POST", pattern: "/clients/:id/login", access: "owner", handle: async ({ session, params, body }) => clients.setClientLogin(session, params.id, clients.clientLoginInput.parse(await body()).password) },
  { method: "POST", pattern: "/clients/:id/subscriptions", access: "owner", handle: async ({ session, params, body }) => clients.addSubscription(session, params.id, clients.subscriptionInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id/subscriptions/:subscriptionId", access: "owner", handle: ({ session, params }) => clients.deleteSubscription(session, params.id, params.subscriptionId) },
  { method: "PUT", pattern: "/clients/:id/photo", access: "owner", handle: async ({ session, params, file }) => files.setClientPhoto(session, params.id, await file()) },
  { method: "DELETE", pattern: "/clients/:id/photo", access: "owner", handle: ({ session, params }) => files.setClientPhoto(session, params.id, null) },
  { method: "POST", pattern: "/clients/:id/files", access: "owner", handle: async ({ req, session, params, file }) => files.addClientFile(session, params.id, fileName(req), await file()) },
  { method: "GET", pattern: "/clients/:id/files/:fileId", access: "owner", handle: ({ session, params }) => files.openClientFile(session, params.id, params.fileId) },
  { method: "DELETE", pattern: "/clients/:id/files/:fileId", access: "owner", handle: ({ session, params }) => files.deleteClientFile(session, params.id, params.fileId) },
  { method: "GET", pattern: "/plans", access: "owner", handle: ({ session }) => plans.listPlans(session) },
  { method: "POST", pattern: "/plans", access: "owner", handle: async ({ session, body }) => plans.createPlan(session, plans.planInput.parse(await body())) },
  { method: "PUT", pattern: "/plans/:id", access: "owner", handle: async ({ session, params, body }) => plans.updatePlan(session, params.id, plans.planInput.parse(await body())) },
  { method: "DELETE", pattern: "/plans/:id", access: "owner", handle: ({ session, params }) => plans.deletePlan(session, params.id) },

  // Client: their own record only
  { method: "GET", pattern: "/my/membership", access: "client", handle: ({ session }) => clients.getOwnProfile(session) },
];
