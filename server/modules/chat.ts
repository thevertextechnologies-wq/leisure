/** Messages between the owner and staff. Only the members of a chat can read it. */
import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { attachmentSelect, storeUpload, type Upload } from "./attachments.js";
import { assertTeam, listTeam } from "./team.js";

export const roomInput = z.object({ userIds: z.array(z.string().max(100)).min(1, "Choose at least one person").max(100), name: z.string().trim().max(80).optional() });
export const membersInput = z.object({ userIds: z.array(z.string().max(100)).min(1, "Choose at least one person").max(100) });
export const chatMessageInput = z.object({ body: z.string().trim().min(1, "Write a message").max(4000) });

export const visibleRooms = (session: Session) => ({ companyId: session.companyId, members: { some: { userId: session.userId } } });

/** Everyone in the organization shares one room; people join it the first time they open Messages. */
async function joinTeamRoom(session: Session) {
  const where = { companyId_key: { companyId: session.companyId, key: "team" } };
  const room = await db.chatRoom.upsert({ where, create: { companyId: session.companyId, kind: "TEAM", key: "team" }, update: {} });
  await db.chatMember.createMany({ data: [{ roomId: room.id, userId: session.userId }], skipDuplicates: true });
}

const unreadByRoom = async (session: Session) => {
  const rows = await db.$queryRaw<{ roomId: string; count: number }[]>`
    SELECT m."roomId", COUNT(*)::int AS "count"
    FROM "ChatMember" me
    JOIN "ChatRoom" r ON r."id" = me."roomId" AND r."companyId" = ${session.companyId}
    JOIN "ChatMessage" m ON m."roomId" = me."roomId" AND m."createdAt" > me."lastReadAt" AND m."senderId" IS DISTINCT FROM me."userId"
    WHERE me."userId" = ${session.userId}
    GROUP BY m."roomId"`;
  return new Map(rows.map((r) => [r.roomId, r.count]));
};
export const unreadMessages = async (session: Session) => [...(await unreadByRoom(session)).values()].reduce((a, b) => a + b, 0);

export async function listRooms(session: Session) {
  await joinTeamRoom(session);
  const [rooms, unread, people] = await Promise.all([
    db.chatRoom.findMany({
      where: visibleRooms(session),
      include: {
        members: { select: { user: { select: { id: true, name: true, photoUrl: true } } } },
        messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, senderId: true, senderName: true, createdAt: true } },
      },
    }),
    unreadByRoom(session),
    listTeam(session),
  ]);
  return {
    people: people.filter((p) => !p.isMe),
    rooms: rooms
      .map((r) => {
        const other = r.kind === "DIRECT" ? r.members.find((m) => m.user.id !== session.userId)?.user : undefined;
        const last = r.messages[0];
        return {
          id: r.id, kind: r.kind, otherId: other?.id ?? null, photoUrl: other?.photoUrl ?? null,
          title: r.kind === "TEAM" ? "Everyone" : r.kind === "DIRECT" ? (other?.name ?? "Former colleague") : (r.name ?? "Group"),
          unread: unread.get(r.id) ?? 0,
          last: last ? { text: `${last.senderId === session.userId ? "You: " : r.kind === "DIRECT" ? "" : `${last.senderName}: `}${last.body || "File"}`, at: last.createdAt } : null,
          sort: (last?.createdAt ?? r.createdAt).getTime(),
        };
      })
      .sort((a, b) => b.sort - a.sort)
      .map(({ sort: _sort, ...r }) => r),
  };
}

export async function openRoom(session: Session, input: z.infer<typeof roomInput>) {
  const others = (await assertTeam(session, input.userIds)).filter((id) => id !== session.userId);
  if (!others.length) throw new ApiError(400, "Choose at least one other person");
  const members = { createMany: { data: [session.userId, ...others].map((userId) => ({ userId })) } };
  if (others.length === 1 && !input.name) {
    const key = [session.userId, others[0]].sort().join(":");
    const room = await db.chatRoom.upsert({
      where: { companyId_key: { companyId: session.companyId, key } },
      create: { companyId: session.companyId, kind: "DIRECT", key, members },
      update: {},
    });
    return { id: room.id };
  }
  if (!input.name) throw new ApiError(400, "Give the group a name");
  const room = await db.chatRoom.create({ data: { companyId: session.companyId, kind: "GROUP", name: input.name, members } });
  return { id: room.id };
}

async function findRoom(session: Session, id: string) {
  const room = await db.chatRoom.findFirst({ where: { id, ...visibleRooms(session) }, include: { members: { select: { user: { select: { id: true, name: true, photoUrl: true } } } } } });
  if (!room) throw new ApiError(404, "Chat not found");
  return room;
}

/** The latest messages; reading them clears the unread mark. */
export async function getRoom(session: Session, id: string, takeParam: string | null) {
  const room = await findRoom(session, id);
  const take = Math.min(1000, Math.max(50, Number(takeParam) || 50));
  const now = new Date();
  const rows = await db.chatMessage.findMany({
    where: { roomId: id },
    include: { sender: { select: { photoUrl: true } }, attachments: { select: attachmentSelect } },
    orderBy: { createdAt: "desc" },
    take: take + 1,
  });
  await db.chatMember.updateMany({ where: { roomId: id, userId: session.userId }, data: { lastReadAt: now } });
  return {
    kind: room.kind,
    members: room.members.map((m) => m.user),
    hasOlder: rows.length > take,
    messages: rows.slice(0, take).reverse().map((m) => ({
      id: m.id, body: m.body, at: m.createdAt, mine: m.senderId === session.userId, sender: m.senderName, photoUrl: m.sender?.photoUrl ?? null, attachments: m.attachments,
    })),
  };
}

export async function sendMessage(session: Session, id: string, input: z.infer<typeof chatMessageInput>) {
  await findRoom(session, id);
  await db.chatMessage.create({ data: { roomId: id, senderId: session.userId, senderName: session.name, body: input.body } });
}

export async function sendFile(session: Session, id: string, upload: Upload) {
  await findRoom(session, id);
  await storeUpload(session, upload, (file) =>
    db.chatMessage.create({ data: { roomId: id, senderId: session.userId, senderName: session.name, body: "", attachments: { create: file } } }));
}

async function findGroup(session: Session, id: string) {
  const room = await findRoom(session, id);
  if (room.kind !== "GROUP") throw new ApiError(409, "Only groups can be changed");
}

export async function addMembers(session: Session, id: string, input: z.infer<typeof membersInput>) {
  await findGroup(session, id);
  const userIds = await assertTeam(session, input.userIds);
  await db.chatMember.createMany({ data: userIds.map((userId) => ({ roomId: id, userId })), skipDuplicates: true });
}

export async function leaveRoom(session: Session, id: string) {
  await findGroup(session, id);
  await db.chatMember.deleteMany({ where: { roomId: id, userId: session.userId } });
}
