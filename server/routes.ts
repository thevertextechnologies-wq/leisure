/** Every API endpoint, with who may call it. */
import { clientIp, enforceRateLimit } from "./auth/rate-limit.js";
import { changePassword, changePasswordInput, listDevices, login, loginInput, ownAccountInput, signOutOtherDevices, updateOwnAccount } from "./auth/service.js";
import { clearedCookie, deviceName, type Session } from "./auth/session.js";
import * as twoStep from "./auth/two-step.js";
import { db } from "./db.js";
import { COACHES, DESK, MANAGERS, MONEY, REPORTS, TEAM, type ModuleKey, type Role } from "../shared/config.js";
import { listActivity } from "./modules/activity.js";
import * as attendance from "./modules/attendance.js";
import { getBadges, getCommandCentre } from "./modules/dashboard.js";
import * as locations from "./modules/locations.js";
import * as checkins from "./modules/checkins.js";
import * as classes from "./modules/classes.js";
import * as clients from "./modules/clients.js";
import * as inquiries from "./modules/inquiries.js";
import * as announcements from "./modules/announcements.js";
import { openAttachment } from "./modules/attachments.js";
import * as boards from "./modules/boards.js";
import * as chat from "./modules/chat.js";
import * as files from "./modules/files.js";
import * as orgs from "./modules/organizations.js";
import * as payments from "./modules/payments.js";
import * as products from "./modules/products.js";
import * as plans from "./modules/plans.js";
import { addCredit, creditInput } from "./modules/accounts.js";
import { listNews } from "./modules/news.js";
import { listNotices, readNotices } from "./modules/notices.js";
import { aiReady } from "./ai.js";
import * as assistant from "./modules/assistant.js";
import { getReports } from "./modules/reports.js";
import * as staff from "./modules/staff.js";
import * as tickets from "./modules/tickets.js";
import * as whatsapp from "./modules/whatsapp.js";
import * as training from "./modules/training.js";
import { storageReady } from "./storage.js";

type Params = Record<string, string>;
type Context = { req: Request; params: Params; session: Session; body: () => Promise<unknown>; file: () => Promise<Uint8Array<ArrayBuffer>> };
type PublicContext = Omit<Context, "session">;

/** `secret`: the answer must not be kept, not even to repeat it after a lost connection. */
export type Route = { method: string; pattern: string; module?: ModuleKey; secret?: boolean } & (
  | { access: "public"; handle: (ctx: PublicContext) => Promise<unknown> }
  | { access: "any" | Role[]; handle: (ctx: Context) => Promise<unknown> }
);

const query = (req: Request, name: string) => new URL(req.url).searchParams.get(name);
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
const OWNER: Role[] = ["OWNER"];
const CLIENT: Role[] = ["CLIENT"];
const MONEY_OR_CLIENT: Role[] = [...MONEY, "CLIENT"];
const FIFTEEN_MINUTES = 15 * 60 * 1000;

export const routes: Route[] = [
  // Account
  {
    method: "POST", pattern: "/auth/login", access: "public",
    handle: async ({ req, body }) => {
      const input = loginInput.parse(await body());
      await enforceRateLimit(`login:ip:${clientIp(req)}`, 50, FIFTEEN_MINUTES);
      await enforceRateLimit(`login:email:${input.email}`, 10, FIFTEEN_MINUTES);
      const cookie = await login(input, deviceName(req.headers.get("user-agent")));
      return cookie ? withCookie(cookie) : { needsCode: true };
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
      return { user: { ...user, photoUrl: await files.getOwnPhoto(session) }, organizations: await orgs.listOrganizations(session), uploads: storageReady(), assistant: aiReady() };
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
    method: "PUT", pattern: "/auth/account", access: OWNER,
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return updateOwnAccount(session, ownAccountInput.parse(await body()));
    },
  },
  { method: "GET", pattern: "/auth/devices", access: "any", handle: ({ session }) => listDevices(session) },
  { method: "DELETE", pattern: "/auth/devices", access: "any", handle: ({ session }) => signOutOtherDevices(session) },
  { method: "GET", pattern: "/auth/two-step", access: "any", handle: ({ session }) => twoStep.twoStepState(session) },
  {
    method: "POST", pattern: "/auth/two-step", access: "any", secret: true,
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return twoStep.startTwoStep(session, twoStep.passwordInput.parse(await body()));
    },
  },
  {
    method: "PUT", pattern: "/auth/two-step", access: "any", secret: true,
    handle: async ({ session, body }) => {
      await enforceRateLimit(`code:${session.userId}`, 10, FIFTEEN_MINUTES);
      return twoStep.confirmTwoStep(session, twoStep.codeInput.parse(await body()));
    },
  },
  {
    method: "POST", pattern: "/auth/two-step/off", access: "any",
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return twoStep.stopTwoStep(session, twoStep.passwordInput.parse(await body()));
    },
  },
  { method: "GET", pattern: "/activity", access: OWNER, handle: ({ req, session }) => listActivity(session, query(req, "before")) },
  { method: "PUT", pattern: "/auth/photo", access: "any", handle: async ({ session, file }) => files.setOwnPhoto(session, await file()) },
  { method: "DELETE", pattern: "/auth/photo", access: "any", handle: ({ session }) => files.setOwnPhoto(session, null) },
  { method: "GET", pattern: "/badges", access: TEAM, handle: ({ session }) => getBadges(session) },
  { method: "GET", pattern: "/notices", access: "any", handle: ({ session }) => listNotices(session) },
  { method: "GET", pattern: "/news", access: "any", handle: ({ session }) => listNews(session) },
  { method: "POST", pattern: "/notices/read", access: "any", handle: ({ session }) => readNotices(session) },
  { method: "GET", pattern: "/attachments/:id", access: "any", handle: ({ session, params }) => openAttachment(session, params.id) },

  // Organizations
  { method: "POST", pattern: "/organizations/switch", access: "any", handle: async ({ session, body }) => orgs.switchOrganization(session, orgs.switchInput.parse(await body()).membershipId) },
  { method: "POST", pattern: "/organizations", access: OWNER, handle: async ({ session, body }) => orgs.createOrganization(session, orgs.organizationInput.parse(await body())) },
  { method: "GET", pattern: "/organizations/current", access: OWNER, handle: ({ session }) => orgs.getOrganization(session) },
  { method: "PUT", pattern: "/organizations/current", access: OWNER, handle: async ({ session, body }) => orgs.updateOrganization(session, orgs.organizationInput.parse(await body())) },
  { method: "PUT", pattern: "/organizations/current/name", access: OWNER, handle: async ({ session, body }) => orgs.renameOrganization(session, orgs.organizationNameInput.parse(await body())) },
  { method: "PUT", pattern: "/organizations/current/modules", access: OWNER, handle: async ({ session, body }) => orgs.setModules(session, orgs.modulesInput.parse(await body())) },
  { method: "PUT", pattern: "/organizations/current/logo", access: OWNER, handle: async ({ session, file }) => files.setLogo(session, await file()) },
  { method: "DELETE", pattern: "/organizations/current/logo", access: OWNER, handle: ({ session }) => files.setLogo(session, null) },

  // Locations
  { method: "GET", pattern: "/locations", access: TEAM, handle: ({ session }) => locations.listLocations(session) },
  { method: "POST", pattern: "/locations", access: OWNER, handle: async ({ session, body }) => locations.saveLocation(session, null, locations.locationInput.parse(await body())) },
  { method: "PUT", pattern: "/locations/:id", access: OWNER, handle: async ({ session, params, body }) => locations.saveLocation(session, params.id, locations.locationInput.parse(await body())) },
  { method: "DELETE", pattern: "/locations/:id", access: OWNER, handle: ({ session, params }) => locations.deleteLocation(session, params.id) },

  // Clients and plans of the active organization
  { method: "GET", pattern: "/dashboard", access: TEAM, handle: ({ session }) => getCommandCentre(session) },
  { method: "GET", pattern: "/clients", module: "clients", access: DESK, handle: ({ session }) => clients.listClients(session) },
  { method: "POST", pattern: "/clients", module: "clients", access: DESK, handle: async ({ session, body }) => clients.createClient(session, clients.createClientInput.parse(await body())) },
  { method: "GET", pattern: "/clients/:id", module: "clients", access: DESK, handle: ({ session, params }) => clients.getClient(session, params.id) },
  { method: "PUT", pattern: "/clients/:id", module: "clients", access: DESK, handle: async ({ session, params, body }) => clients.updateClient(session, params.id, clients.updateClientInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id", module: "clients", access: MANAGERS, handle: ({ session, params }) => clients.deleteClient(session, params.id) },
  { method: "GET", pattern: "/inquiries", module: "clients", access: DESK, handle: ({ session }) => inquiries.listInquiries(session) },
  { method: "POST", pattern: "/inquiries", module: "clients", access: DESK, handle: async ({ session, body }) => inquiries.saveInquiry(session, null, inquiries.inquiryInput.parse(await body())) },
  { method: "PUT", pattern: "/inquiries/:id", module: "clients", access: DESK, handle: async ({ session, params, body }) => inquiries.saveInquiry(session, params.id, inquiries.inquiryInput.parse(await body())) },
  { method: "PUT", pattern: "/inquiries/:id/status", module: "clients", access: DESK, handle: async ({ session, params, body }) => inquiries.setInquiryStatus(session, params.id, inquiries.inquiryStatusInput.parse(await body()).status) },
  { method: "DELETE", pattern: "/inquiries/:id", module: "clients", access: DESK, handle: ({ session, params }) => inquiries.deleteInquiry(session, params.id) },
  { method: "POST", pattern: "/clients/:id/login", module: "clients", access: DESK, handle: async ({ session, params, body }) => clients.setClientLogin(session, params.id, clients.clientLoginInput.parse(await body()).password) },
  { method: "POST", pattern: "/clients/:id/subscriptions", module: "clients", access: DESK, handle: async ({ session, params, body }) => clients.addSubscription(session, params.id, clients.subscriptionInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id/subscriptions/:subscriptionId", module: "clients", access: MANAGERS, handle: ({ session, params }) => clients.deleteSubscription(session, params.id, params.subscriptionId) },
  { method: "PUT", pattern: "/clients/:id/photo", module: "clients", access: DESK, handle: async ({ session, params, file }) => files.setClientPhoto(session, params.id, await file()) },
  { method: "DELETE", pattern: "/clients/:id/photo", module: "clients", access: DESK, handle: ({ session, params }) => files.setClientPhoto(session, params.id, null) },
  { method: "POST", pattern: "/clients/:id/files", module: "clients", access: DESK, handle: async ({ req, session, params, file }) => files.addClientFile(session, params.id, "DOCUMENT", fileName(req), await file()) },
  { method: "POST", pattern: "/clients/:id/pictures", module: "clients", access: DESK, handle: async ({ req, session, params, file }) => files.addClientFile(session, params.id, "PICTURE", fileName(req), await file()) },
  { method: "GET", pattern: "/clients/:id/files/:fileId", module: "clients", access: DESK, handle: ({ session, params }) => files.openClientFile(session, params.id, params.fileId) },
  { method: "DELETE", pattern: "/clients/:id/files/:fileId", module: "clients", access: MANAGERS, handle: ({ session, params }) => files.deleteClientFile(session, params.id, params.fileId) },
  { method: "GET", pattern: "/plans", module: "clients", access: DESK, handle: ({ session }) => plans.listPlans(session) },
  { method: "POST", pattern: "/plans", module: "clients", access: MANAGERS, handle: async ({ session, body }) => plans.createPlan(session, plans.planInput.parse(await body())) },
  { method: "PUT", pattern: "/plans/:id", module: "clients", access: MANAGERS, handle: async ({ session, params, body }) => plans.updatePlan(session, params.id, plans.planInput.parse(await body())) },
  { method: "DELETE", pattern: "/plans/:id", module: "clients", access: MANAGERS, handle: ({ session, params }) => plans.deletePlan(session, params.id) },

  // Products and stock of a store
  { method: "GET", pattern: "/products", module: "products", access: TEAM, handle: ({ session }) => products.listProducts(session) },
  { method: "POST", pattern: "/products", module: "products", access: DESK, handle: async ({ session, body }) => products.createProduct(session, products.newProductInput.parse(await body())) },
  { method: "PUT", pattern: "/products/:id", module: "products", access: DESK, handle: async ({ session, params, body }) => products.updateProduct(session, params.id, products.productInput.parse(await body())) },
  { method: "DELETE", pattern: "/products/:id", module: "products", access: MANAGERS, handle: ({ session, params }) => products.deleteProduct(session, params.id) },
  { method: "PUT", pattern: "/products/:id/photo", module: "products", access: DESK, handle: async ({ session, params, file }) => files.setProductPhoto(session, params.id, await file()) },
  { method: "DELETE", pattern: "/products/:id/photo", module: "products", access: DESK, handle: ({ session, params }) => files.setProductPhoto(session, params.id, null) },
  { method: "POST", pattern: "/products/:id/stock", module: "products", access: DESK, handle: async ({ session, params, body }) => products.recordStock(session, params.id, products.stockInput.parse(await body())) },
  { method: "GET", pattern: "/stock", module: "products", access: MONEY, handle: ({ req, session }) => products.listStock(session, query(req, "product")) },

  // Payments
  { method: "GET", pattern: "/payments", module: "payments", access: MONEY, handle: ({ session }) => payments.listPayments(session) },
  { method: "POST", pattern: "/payments", module: "payments", access: MONEY, handle: async ({ session, body }) => payments.createPayment(session, payments.paymentInput.parse(await body())) },
  { method: "DELETE", pattern: "/payments/:id", module: "payments", access: MANAGERS, handle: ({ session, params }) => payments.voidPayment(session, params.id) },
  { method: "GET", pattern: "/payments/:id/receipt", module: "payments", access: MONEY_OR_CLIENT, handle: ({ session, params }) => payments.getReceipt(session, params.id) },

  { method: "POST", pattern: "/clients/:id/credits", module: "payments", access: MANAGERS, handle: async ({ session, params, body }) => addCredit(session, params.id, creditInput.parse(await body())) },

  // WhatsApp of the organization: the owner's phone, so only the owner
  { method: "GET", pattern: "/whatsapp", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.getWhatsApp(session) },
  { method: "GET", pattern: "/whatsapp/sent", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.listSent(session) },
  { method: "GET", pattern: "/whatsapp/link", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.isLinked(session) },
  { method: "POST", pattern: "/whatsapp/link", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.startLink(session) },
  { method: "DELETE", pattern: "/whatsapp/link", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.endLink(session) },
  { method: "PUT", pattern: "/whatsapp/settings", module: "clients", access: OWNER, handle: async ({ session, body }) => whatsapp.saveWhatsAppSettings(session, whatsapp.whatsAppSettingsInput.parse(await body())) },
  { method: "GET", pattern: "/whatsapp/chats", module: "clients", access: OWNER, handle: ({ session }) => whatsapp.listWhatsAppChats(session) },
  { method: "GET", pattern: "/whatsapp/chats/:id", module: "clients", access: OWNER, handle: ({ req, session, params }) => whatsapp.getWhatsAppChat(session, params.id, query(req, "take")) },
  { method: "POST", pattern: "/whatsapp/chats/:id/read", module: "clients", access: OWNER, handle: ({ session, params }) => whatsapp.readWhatsAppChat(session, params.id) },
  { method: "POST", pattern: "/whatsapp/chats/:id/messages", module: "clients", access: OWNER, handle: async ({ session, params, body }) => whatsapp.writeWhatsApp(session, params.id, whatsapp.whatsAppMessageInput.parse(await body())) },

  // Check-ins
  { method: "GET", pattern: "/checkins", module: "checkins", access: DESK, handle: ({ req, session }) => checkins.listCheckIns(session, query(req, "day")) },
  { method: "GET", pattern: "/checkins/month", module: "checkins", access: DESK, handle: ({ req, session }) => checkins.listVisitMonth(session, query(req, "month"), query(req, "client")) },
  { method: "POST", pattern: "/checkins", module: "checkins", access: DESK, handle: async ({ session, body }) => checkins.checkIn(session, checkins.checkInInput.parse(await body())) },
  { method: "DELETE", pattern: "/checkins/:id", module: "checkins", access: DESK, handle: ({ session, params }) => checkins.deleteCheckIn(session, params.id) },
  { method: "POST", pattern: "/my/checkin", module: "checkins", access: CLIENT, handle: async ({ session, body }) => checkins.checkInSelf(session, locations.positionInput.parse(await body())) },

  // Staff attendance
  { method: "GET", pattern: "/my/attendance", module: "attendance", access: TEAM, handle: ({ session }) => attendance.getOwnAttendance(session) },
  { method: "POST", pattern: "/my/attendance/clock-in", module: "attendance", access: TEAM, handle: async ({ session, body }) => attendance.clockIn(session, locations.positionInput.parse(await body())) },
  { method: "POST", pattern: "/my/attendance/clock-out", module: "attendance", access: TEAM, handle: async ({ session, body }) => attendance.clockOut(session, locations.positionInput.parse(await body())) },
  { method: "GET", pattern: "/attendance", module: "attendance", access: MANAGERS, handle: ({ req, session }) => attendance.listAttendance(session, query(req, "month")) },
  { method: "PUT", pattern: "/attendance/:id", module: "attendance", access: MANAGERS, handle: async ({ session, params, body }) => attendance.correctAttendance(session, params.id, attendance.correctionInput.parse(await body())) },
  { method: "DELETE", pattern: "/attendance/:id", module: "attendance", access: MANAGERS, handle: ({ session, params }) => attendance.deleteAttendance(session, params.id) },

  // Classes
  { method: "GET", pattern: "/classes", module: "classes", access: COACHES, handle: ({ req, session }) => classes.listClasses(session, query(req, "from")) },
  { method: "POST", pattern: "/classes", module: "classes", access: MANAGERS, handle: async ({ session, body }) => classes.createClasses(session, classes.classInput.parse(await body())) },
  { method: "DELETE", pattern: "/classes/:id", module: "classes", access: MANAGERS, handle: ({ session, params }) => classes.cancelClass(session, params.id) },
  { method: "GET", pattern: "/my/classes", module: "classes", access: CLIENT, handle: ({ session }) => classes.listOwnClasses(session) },
  { method: "PUT", pattern: "/my/classes/:id", module: "classes", access: CLIENT, handle: ({ session, params }) => classes.bookOwnClass(session, params.id) },
  { method: "DELETE", pattern: "/my/classes/:id", module: "classes", access: CLIENT, handle: ({ session, params }) => classes.cancelOwnBooking(session, params.id) },

  // Staff
  { method: "GET", pattern: "/staff", module: "staff", access: MANAGERS, handle: ({ session }) => staff.listStaff(session) },
  { method: "POST", pattern: "/staff", module: "staff", access: MANAGERS, handle: async ({ session, body }) => staff.saveStaff(session, null, staff.staffInput.parse(await body())) },
  { method: "PUT", pattern: "/staff/:id", module: "staff", access: MANAGERS, handle: async ({ session, params, body }) => staff.saveStaff(session, params.id, staff.staffInput.parse(await body())) },
  { method: "DELETE", pattern: "/staff/:id", module: "staff", access: MANAGERS, handle: ({ session, params }) => staff.deleteStaff(session, params.id) },
  { method: "POST", pattern: "/staff/:id/login", module: "staff", access: MANAGERS, handle: async ({ session, params, body }) => staff.setStaffLogin(session, params.id, staff.staffLoginInput.parse(await body())) },

  // Announcements
  { method: "GET", pattern: "/announcements", module: "announcements", access: "any", handle: ({ session }) => announcements.listAnnouncements(session) },
  { method: "POST", pattern: "/announcements", module: "announcements", access: MANAGERS, handle: async ({ session, body }) => announcements.saveAnnouncement(session, null, announcements.announcementInput.parse(await body())) },
  { method: "PUT", pattern: "/announcements/:id", module: "announcements", access: MANAGERS, handle: async ({ session, params, body }) => announcements.saveAnnouncement(session, params.id, announcements.announcementInput.parse(await body())) },
  { method: "DELETE", pattern: "/announcements/:id", module: "announcements", access: MANAGERS, handle: ({ session, params }) => announcements.deleteAnnouncement(session, params.id) },

  // Tickets: a client sees their own, a trainer those they opened or were given
  { method: "GET", pattern: "/tickets", module: "tickets", access: "any", handle: ({ session }) => tickets.listTickets(session) },
  { method: "POST", pattern: "/tickets", module: "tickets", access: "any", handle: async ({ session, body }) => tickets.createTicket(session, tickets.ticketInput.parse(await body())) },
  { method: "PUT", pattern: "/tickets/:id", module: "tickets", access: TEAM, handle: async ({ session, params, body }) => tickets.updateTicket(session, params.id, tickets.ticketUpdateInput.parse(await body())) },
  { method: "GET", pattern: "/tickets/:id/messages", module: "tickets", access: "any", handle: ({ session, params }) => tickets.listTicketMessages(session, params.id) },
  { method: "POST", pattern: "/tickets/:id/messages", module: "tickets", access: "any", handle: async ({ session, params, body }) => tickets.replyToTicket(session, params.id, tickets.ticketMessageInput.parse(await body())) },
  { method: "POST", pattern: "/tickets/:id/files", module: "tickets", access: "any", handle: async ({ req, session, params, file }) => tickets.addTicketFile(session, params.id, { name: fileName(req), bytes: await file() }, query(req, "internal") === "1") },

  // Task boards
  { method: "GET", pattern: "/boards", module: "tasks", access: TEAM, handle: ({ session }) => boards.listBoards(session) },
  { method: "POST", pattern: "/boards", module: "tasks", access: MANAGERS, handle: async ({ session, body }) => boards.createBoard(session, boards.boardInput.parse(await body())) },
  { method: "GET", pattern: "/boards/:id", module: "tasks", access: TEAM, handle: ({ session, params }) => boards.getBoard(session, params.id) },
  { method: "PUT", pattern: "/boards/:id", module: "tasks", access: MANAGERS, handle: async ({ session, params, body }) => boards.updateBoard(session, params.id, boards.boardInput.parse(await body())) },
  { method: "DELETE", pattern: "/boards/:id", module: "tasks", access: MANAGERS, handle: ({ session, params }) => boards.deleteBoard(session, params.id) },
  { method: "POST", pattern: "/boards/:id/lists", module: "tasks", access: MANAGERS, handle: async ({ session, params, body }) => boards.createList(session, params.id, boards.listInput.parse(await body())) },
  { method: "PUT", pattern: "/lists/:id", module: "tasks", access: MANAGERS, handle: async ({ session, params, body }) => boards.updateList(session, params.id, boards.listInput.parse(await body())) },
  { method: "DELETE", pattern: "/lists/:id", module: "tasks", access: MANAGERS, handle: ({ session, params }) => boards.deleteList(session, params.id) },
  { method: "POST", pattern: "/lists/:id/cards", module: "tasks", access: TEAM, handle: async ({ session, params, body }) => boards.createCard(session, params.id, boards.newCardInput.parse(await body())) },
  { method: "GET", pattern: "/cards/:id", module: "tasks", access: TEAM, handle: ({ session, params }) => boards.getCard(session, params.id) },
  { method: "PUT", pattern: "/cards/:id", module: "tasks", access: TEAM, handle: async ({ session, params, body }) => boards.updateCard(session, params.id, boards.cardInput.parse(await body())) },
  { method: "PUT", pattern: "/cards/:id/move", module: "tasks", access: TEAM, handle: async ({ session, params, body }) => boards.moveCard(session, params.id, boards.moveInput.parse(await body())) },
  { method: "DELETE", pattern: "/cards/:id", module: "tasks", access: MANAGERS, handle: ({ session, params }) => boards.deleteCard(session, params.id) },
  { method: "POST", pattern: "/cards/:id/comments", module: "tasks", access: TEAM, handle: async ({ session, params, body }) => boards.commentOnCard(session, params.id, boards.commentInput.parse(await body())) },
  { method: "POST", pattern: "/cards/:id/files", module: "tasks", access: TEAM, handle: async ({ req, session, params, file }) => boards.addCardFile(session, params.id, { name: fileName(req), bytes: await file() }) },
  { method: "DELETE", pattern: "/cards/:id/files/:fileId", module: "tasks", access: TEAM, handle: ({ session, params }) => boards.deleteCardFile(session, params.id, params.fileId) },

  // Team messages
  { method: "GET", pattern: "/chat", module: "chat", access: TEAM, handle: ({ session }) => chat.listRooms(session) },
  { method: "POST", pattern: "/chat", module: "chat", access: TEAM, handle: async ({ session, body }) => chat.openRoom(session, chat.roomInput.parse(await body())) },
  { method: "GET", pattern: "/chat/:id", module: "chat", access: TEAM, handle: ({ req, session, params }) => chat.getRoom(session, params.id, query(req, "take")) },
  { method: "DELETE", pattern: "/chat/:id", module: "chat", access: TEAM, handle: ({ session, params }) => chat.leaveRoom(session, params.id) },
  { method: "POST", pattern: "/chat/:id/members", module: "chat", access: TEAM, handle: async ({ session, params, body }) => chat.addMembers(session, params.id, chat.membersInput.parse(await body())) },
  { method: "POST", pattern: "/chat/:id/messages", module: "chat", access: TEAM, handle: async ({ session, params, body }) => chat.sendMessage(session, params.id, chat.chatMessageInput.parse(await body())) },
  { method: "POST", pattern: "/chat/:id/files", module: "chat", access: TEAM, handle: async ({ req, session, params, file }) => chat.sendFile(session, params.id, { name: fileName(req), bytes: await file() }) },

  // Personal training: a trainer reaches only the clients assigned to them
  { method: "GET", pattern: "/training", module: "training", access: COACHES, handle: ({ req, session }) => training.listTraining(session, query(req, "from")) },
  { method: "POST", pattern: "/training", module: "training", access: COACHES, handle: async ({ session, body }) => training.saveTraining(session, null, training.trainingInput.parse(await body())) },
  { method: "PUT", pattern: "/training/:id", module: "training", access: COACHES, handle: async ({ session, params, body }) => training.saveTraining(session, params.id, training.trainingInput.parse(await body())) },
  { method: "DELETE", pattern: "/training/:id", module: "training", access: COACHES, handle: ({ session, params }) => training.deleteTraining(session, params.id) },
  { method: "PUT", pattern: "/clients/:id/training-plan", module: "training", access: COACHES, handle: async ({ session, params, body }) => training.savePlan(session, params.id, training.trainingPlanInput.parse(await body())) },

  // Reports
  { method: "GET", pattern: "/reports", module: "reports", access: REPORTS, handle: ({ session }) => getReports(session) },

  // AI assistant
  { method: "POST", pattern: "/assistant/step", module: "assistant", access: TEAM, handle: async ({ session, body }) => assistant.assistantStep(session, assistant.stepInput.parse(await body())) },
  { method: "POST", pattern: "/assistant/approve", module: "assistant", access: TEAM, handle: async ({ session, body }) => assistant.approveAction(session, assistant.approveInput.parse(await body())) },
  { method: "POST", pattern: "/assistant/brief", module: "assistant", access: MANAGERS, handle: async ({ session, body }) => assistant.dailyBrief(session, assistant.briefInput.parse(await body())) },

  // Client: their own record only
  { method: "GET", pattern: "/my/membership", module: "clients", access: CLIENT, handle: ({ session }) => clients.getOwnProfile(session) },
  { method: "POST", pattern: "/my/pictures", module: "clients", access: CLIENT, handle: async ({ req, session, file }) => files.addClientFile(session, await files.ownClientId(session), "PICTURE", fileName(req), await file()) },
  { method: "GET", pattern: "/my/pictures/:id", module: "clients", access: CLIENT, handle: async ({ session, params }) => files.openClientFile(session, await files.ownClientId(session), params.id) },
  { method: "DELETE", pattern: "/my/pictures/:id", module: "clients", access: CLIENT, handle: async ({ session, params }) => files.deleteClientFile(session, await files.ownClientId(session), params.id) },
];
