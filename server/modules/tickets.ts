/** Tickets: questions and complaints from clients, and internal ones between staff. */
import { z } from "zod";
import { DESK, storeTicketCategories, ticketCategories } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { attachmentSelect, storeUpload, type Upload } from "./attachments.js";
import { assertTeam, listTeam } from "./team.js";

const body = z.string().trim().min(1, "Write a message").max(4000);
const priority = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);
const category = z.enum([...new Set([...ticketCategories, ...storeTicketCategories])]);
const status = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]);
const optionalId = z.string().max(100).transform((v) => v || null).nullish();

export const ticketInput = z.object({
  subject: z.string().trim().min(2, "Enter a subject").max(150),
  body,
  category: category.default("General"),
  priority: priority.default("MEDIUM"),
  clientId: optionalId,
  assigneeId: optionalId,
});
export const ticketMessageInput = z.object({ body, internal: z.boolean().default(false) });
export const ticketUpdateInput = z.object({ status, priority: priority.optional(), category: category.optional(), assigneeId: optionalId });

const isDesk = (session: Session) => DESK.includes(session.role);

/** A client sees their own tickets, a trainer those they opened or were given, the front desk all. */
export const visibleTickets = (session: Session) => ({
  companyId: session.companyId,
  ...(session.role === "CLIENT" ? { client: { userId: session.userId } }
    : isDesk(session) ? {}
    : { OR: [{ assigneeId: session.userId }, { openedById: session.userId }] }),
});

export async function listTickets(session: Session) {
  const isClient = session.role === "CLIENT";
  const [tickets, team] = await Promise.all([
    db.ticket.findMany({
      where: visibleTickets(session),
      include: { client: { select: { id: true, name: true, photoUrl: true } }, assignee: { select: { id: true, name: true } } },
      orderBy: { updatedAt: "desc" },
      take: 300,
    }),
    isDesk(session) ? listTeam(session) : [],
  ]);
  return {
    team,
    tickets: tickets.map((t) => ({
      id: t.id, number: t.number, subject: t.subject, category: t.category, status: t.status, needsReply: t.needsReply, updatedAt: t.updatedAt,
      client: t.client, openedByName: t.openedByName,
      // How the team handles it is not the client's business.
      priority: isClient ? null : t.priority,
      assignee: isClient ? null : t.assignee,
    })),
  };
}

async function findTicket(session: Session, id: string) {
  const ticket = await db.ticket.findFirst({ where: { id, ...visibleTickets(session) } });
  if (!ticket) throw new ApiError(404, "Ticket not found");
  return ticket;
}

export async function listTicketMessages(session: Session, id: string) {
  await findTicket(session, id);
  const isClient = session.role === "CLIENT";
  const messages = await db.ticketMessage.findMany({
    where: { ticketId: id, ...(isClient ? { internal: false } : {}) },
    select: { id: true, authorName: true, fromTeam: true, internal: true, body: true, createdAt: true, attachments: { select: attachmentSelect } },
    orderBy: { createdAt: "asc" },
  });
  return messages.map((m) => ({ ...m, authorName: isClient && m.fromTeam ? session.companyName : m.authorName }));
}

export async function createTicket(session: Session, input: z.infer<typeof ticketInput>) {
  const isClient = session.role === "CLIENT";
  let clientId: string | null = null;
  if (isClient) {
    const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
    clientId = client.id;
    if ((await db.ticket.count({ where: { clientId, status: { not: "RESOLVED" } } })) >= 10) {
      throw new ApiError(409, "You have many open tickets. Please wait for a reply first.");
    }
  } else if (isDesk(session)) {
    clientId = input.clientId ?? null;
    if (clientId && !(await db.client.count({ where: { id: clientId, companyId: session.companyId } }))) throw new ApiError(400, "Choose one of your clients");
    if (input.assigneeId) await assertTeam(session, [input.assigneeId]);
  }
  return db.$transaction(async (tx) => {
    // The increment locks the company row, so numbers are unique.
    const { ticketCounter } = await tx.company.update({ where: { id: session.companyId }, data: { ticketCounter: { increment: 1 } } });
    const ticket = await tx.ticket.create({
      data: {
        companyId: session.companyId, number: ticketCounter, clientId, openedById: session.userId, openedByName: session.name,
        subject: input.subject, category: input.category, needsReply: isClient,
        priority: isClient ? "MEDIUM" : input.priority,
        assigneeId: isDesk(session) ? (input.assigneeId ?? null) : null,
        messages: { create: { authorName: session.name, fromTeam: !isClient, body: input.body } },
      },
    });
    return { id: ticket.id };
  });
}

type TicketFile = Parameters<Parameters<typeof storeUpload>[2]>[0];
async function addMessage(session: Session, ticket: { id: string; status: string }, input: z.infer<typeof ticketMessageInput>, file?: TicketFile) {
  const isClient = session.role === "CLIENT";
  const internal = !isClient && input.internal;
  await db.$transaction([
    db.ticketMessage.create({
      data: { ticketId: ticket.id, authorName: session.name, fromTeam: !isClient, internal, body: input.body, ...(file ? { attachments: { create: file } } : {}) },
    }),
    db.ticket.update({
      where: { id: ticket.id },
      data: {
        updatedAt: new Date(),
        ...(isClient ? { needsReply: true } : internal ? {} : { needsReply: false }),
        // A new message from the client opens a resolved ticket again.
        ...(isClient && ticket.status === "RESOLVED" ? { status: "OPEN" as const } : {}),
      },
    }),
  ]);
}

async function assertRoom(ticketId: string) {
  if ((await db.ticketMessage.count({ where: { ticketId } })) >= 300) throw new ApiError(409, "This ticket is too long. Please open a new one.");
}

export async function replyToTicket(session: Session, id: string, input: z.infer<typeof ticketMessageInput>) {
  const ticket = await findTicket(session, id);
  await assertRoom(id);
  await addMessage(session, ticket, input);
}

export async function addTicketFile(session: Session, id: string, upload: Upload, internal: boolean) {
  const ticket = await findTicket(session, id);
  await assertRoom(id);
  await storeUpload(session, upload, (file) => addMessage(session, ticket, { body: "", internal }, file));
}

/** The front desk changes everything; a trainer only the status of their own tickets. */
export async function updateTicket(session: Session, id: string, input: z.infer<typeof ticketUpdateInput>) {
  await findTicket(session, id);
  if (isDesk(session) && input.assigneeId) await assertTeam(session, [input.assigneeId]);
  const resolved = input.status === "RESOLVED" ? { needsReply: false } : {};
  await db.ticket.update({ where: { id }, data: { ...(isDesk(session) ? input : { status: input.status }), ...resolved } });
}
