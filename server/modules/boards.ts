/** Task boards for the team: boards hold lists, lists hold cards that can be dragged between them. */
import { z } from "zod";
import { MANAGERS } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError } from "../errors.js";
import { attachmentSelect, removeFiles, storeUpload, type Upload } from "./attachments.js";
import { audit } from "./audit.js";
import { daySchema, toDate, toDay, todayIn } from "./dates.js";
import { assertTeam, listTeam } from "./team.js";

const name = z.string().trim().min(1, "Enter a name").max(80);
const title = z.string().trim().min(2, "Enter a title").max(200);
export const boardInput = z.object({ name, managersOnly: z.boolean().default(false) });
export const listInput = z.object({ name, isDone: z.boolean().default(false) });
export const newCardInput = z.object({ title });
export const moveInput = z.object({ listId: z.string().max(100), beforeId: z.string().max(100).nullish() });
export const commentInput = z.object({ body: z.string().trim().min(1, "Write a comment").max(2000) });
const checklist = z.array(z.object({ text: z.string().trim().min(1).max(200), done: z.boolean() })).max(50, "At most 50 checklist items");
export const cardInput = z.object({
  title,
  details: z.string().trim().max(4000).transform((v) => v || null).nullish(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  dueOn: z.preprocess((v) => (v === "" ? null : v), daySchema.transform(toDate).nullish()),
  assigneeIds: z.array(z.string().max(100)).max(20),
  checklist,
});

const visibleBoards = (session: Session) => ({ companyId: session.companyId, ...(MANAGERS.includes(session.role) ? {} : { managersOnly: false }) });
export const visibleCards = (session: Session) => ({ companyId: session.companyId, list: { board: visibleBoards(session) } });

const cardInclude = {
  assignees: { select: { user: { select: { id: true, name: true, photoUrl: true } } } },
  _count: { select: { comments: true, attachments: true } },
} as const;

export async function listBoards(session: Session) {
  const today = toDate(todayIn(session.timezone));
  const boards = await db.board.findMany({
    where: visibleBoards(session),
    include: { lists: { select: { isDone: true, cards: { select: { dueOn: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  return boards.map((b) => {
    const count = (lists: typeof b.lists) => lists.reduce((sum, l) => sum + l.cards.length, 0);
    return {
      id: b.id, name: b.name, managersOnly: b.managersOnly, cards: count(b.lists), done: count(b.lists.filter((l) => l.isDone)),
      overdue: b.lists.filter((l) => !l.isDone).flatMap((l) => l.cards).filter((c) => c.dueOn && c.dueOn < today).length,
    };
  });
}

export async function createBoard(session: Session, input: z.infer<typeof boardInput>) {
  const board = await db.board.create({
    data: {
      ...input, companyId: session.companyId,
      lists: { create: ["To do", "In progress", "Review", "Done"].map((list, position) => ({ name: list, position, isDone: list === "Done" })) },
    },
  });
  return { id: board.id };
}

export async function updateBoard(session: Session, id: string, input: z.infer<typeof boardInput>) {
  const { count } = await db.board.updateMany({ where: { id, companyId: session.companyId }, data: input });
  if (!count) throw new ApiError(404, "Board not found");
}

export async function deleteBoard(session: Session, id: string) {
  const files = await db.attachment.findMany({ where: { companyId: session.companyId, card: { list: { boardId: id } } }, select: { publicId: true } });
  await db.$transaction(async (tx) => {
    const { count } = await tx.board.deleteMany({ where: { id, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Board not found");
    await audit(tx, session, "board.delete", id);
  });
  await removeFiles(files);
}

const readChecklist = (value: unknown) => checklist.safeParse(value).data ?? [];

export async function getBoard(session: Session, id: string) {
  const today = todayIn(session.timezone);
  const [board, team] = await Promise.all([
    db.board.findFirst({
      where: { id, ...visibleBoards(session) },
      include: { lists: { orderBy: { position: "asc" }, include: { cards: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], include: cardInclude } } } },
    }),
    listTeam(session),
  ]);
  if (!board) throw new ApiError(404, "Board not found");
  return {
    id: board.id, name: board.name, managersOnly: board.managersOnly, team,
    lists: board.lists.map((l) => ({
      id: l.id, name: l.name, isDone: l.isDone,
      cards: l.cards.map((c) => {
        const items = readChecklist(c.checklist);
        const dueOn = c.dueOn && toDay(c.dueOn);
        return {
          id: c.id, title: c.title, priority: c.priority, dueOn, overdue: !l.isDone && dueOn !== null && dueOn < today,
          assignees: c.assignees.map((a) => a.user), comments: c._count.comments, files: c._count.attachments,
          checked: items.filter((i) => i.done).length, items: items.length,
        };
      }),
    })),
  };
}

// ---------- Lists ----------

export async function createList(session: Session, boardId: string, input: z.infer<typeof listInput>) {
  await db.$transaction(async (tx) => {
    const board = await tx.board.findFirst({ where: { id: boardId, companyId: session.companyId }, include: { lists: { select: { position: true } } } });
    if (!board) throw new ApiError(404, "Board not found");
    if (board.lists.length >= 12) throw new ApiError(409, "A board can have at most 12 lists");
    await tx.boardList.create({ data: { ...input, boardId, position: Math.max(-1, ...board.lists.map((l) => l.position)) + 1 } });
  });
}

export async function updateList(session: Session, id: string, input: z.infer<typeof listInput>) {
  const { count } = await db.boardList.updateMany({ where: { id, board: { companyId: session.companyId } }, data: input });
  if (!count) throw new ApiError(404, "List not found");
}

export async function deleteList(session: Session, id: string) {
  const { count } = await db.boardList.deleteMany({ where: { id, board: { companyId: session.companyId }, cards: { none: {} } } });
  if (!count) throw new ApiError(409, "Move or delete the cards in this list first");
}

// ---------- Cards ----------

async function findList(tx: Tx, session: Session, id: string) {
  // Lock the list, so two moves at once can't mix up the order.
  await tx.$queryRaw`SELECT "id" FROM "BoardList" WHERE "id" = ${id} FOR UPDATE`;
  const list = await tx.boardList.findFirst({ where: { id, board: visibleBoards(session) }, include: { cards: { select: { id: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } } });
  if (!list) throw new ApiError(404, "List not found");
  return list;
}

export async function createCard(session: Session, listId: string, input: z.infer<typeof newCardInput>) {
  return db.$transaction(async (tx) => {
    const list = await findList(tx, session, listId);
    if (list.cards.length >= 300) throw new ApiError(409, "This list is full. Delete finished cards first.");
    const last = await tx.boardCard.aggregate({ where: { listId }, _max: { position: true } });
    const card = await tx.boardCard.create({ data: { ...input, companyId: session.companyId, listId, position: (last._max.position ?? -1) + 1 } });
    return { id: card.id };
  });
}

/** Moves a card before another one, or to the end of a list on the same board. */
export async function moveCard(session: Session, id: string, { listId, beforeId }: z.infer<typeof moveInput>) {
  await db.$transaction(async (tx) => {
    const card = await tx.boardCard.findFirst({ where: { id, ...visibleCards(session) }, include: { list: true } });
    if (!card) throw new ApiError(404, "Card not found");
    const list = await findList(tx, session, listId);
    if (list.boardId !== card.list.boardId) throw new ApiError(400, "Choose a list on the same board");
    const order = list.cards.map((c) => c.id).filter((c) => c !== id);
    const at = beforeId ? order.indexOf(beforeId) : -1;
    order.splice(at < 0 ? order.length : at, 0, id);
    await tx.boardCard.update({ where: { id }, data: { listId } });
    await tx.$executeRaw`UPDATE "BoardCard" c SET "position" = o.pos FROM unnest(${order}::text[]) WITH ORDINALITY AS o(id, pos) WHERE c."id" = o.id`;
  });
}

async function findCard(session: Session, id: string) {
  const card = await db.boardCard.findFirst({ where: { id, ...visibleCards(session) }, include: { _count: { select: { attachments: true } } } });
  if (!card) throw new ApiError(404, "Card not found");
  return card;
}

export async function getCard(session: Session, id: string) {
  await findCard(session, id);
  const c = await db.boardCard.findUniqueOrThrow({
    where: { id },
    include: {
      assignees: { select: { userId: true } },
      comments: { select: { id: true, authorName: true, body: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      attachments: { select: attachmentSelect, orderBy: { createdAt: "asc" } },
    },
  });
  return {
    id: c.id, title: c.title, details: c.details, priority: c.priority, dueOn: c.dueOn && toDay(c.dueOn), checklist: readChecklist(c.checklist),
    assigneeIds: c.assignees.map((a) => a.userId), comments: c.comments, attachments: c.attachments,
  };
}

export async function updateCard(session: Session, id: string, { assigneeIds, ...data }: z.infer<typeof cardInput>) {
  await findCard(session, id);
  // People who left may stay on old cards; only new names are checked.
  const current = new Set((await db.cardAssignee.findMany({ where: { cardId: id } })).map((a) => a.userId));
  const wanted = [...new Set(assigneeIds)];
  await assertTeam(session, wanted.filter((userId) => !current.has(userId)));
  await db.$transaction([
    db.cardAssignee.deleteMany({ where: { cardId: id, userId: { notIn: wanted } } }),
    db.cardAssignee.createMany({ data: wanted.map((userId) => ({ cardId: id, userId })), skipDuplicates: true }),
    db.boardCard.update({ where: { id }, data }),
  ]);
}

export async function deleteCard(session: Session, id: string) {
  await findCard(session, id);
  const files = await db.attachment.findMany({ where: { cardId: id }, select: { publicId: true } });
  await db.$transaction([db.boardCard.delete({ where: { id } }), audit(db, session, "card.delete", id)]);
  await removeFiles(files);
}

export async function commentOnCard(session: Session, id: string, input: z.infer<typeof commentInput>) {
  await findCard(session, id);
  await db.cardComment.create({ data: { ...input, cardId: id, authorName: session.name } });
}

export async function addCardFile(session: Session, id: string, upload: Upload) {
  const card = await findCard(session, id);
  if (card._count.attachments >= 20) throw new ApiError(409, "A card can have at most 20 files");
  await storeUpload(session, upload, (file) => db.attachment.create({ data: { ...file, cardId: id } }));
}

export async function deleteCardFile(session: Session, cardId: string, id: string) {
  await findCard(session, cardId);
  const file = await db.attachment.findFirst({ where: { id, cardId } });
  if (!file) throw new ApiError(404, "File not found");
  await db.attachment.delete({ where: { id } });
  await removeFiles([file]);
}

/** Unfinished cards given to the current user, most urgent date first. */
/** The signed-in person's cards: finished, late and still open. */
export async function myCardCounts(session: Session) {
  const mine = { companyId: session.companyId, assignees: { some: { userId: session.userId } } };
  const open = { ...mine, list: { isDone: false, board: visibleBoards(session) } };
  const [done, all, overdue] = await Promise.all([
    db.boardCard.count({ where: { ...mine, list: { isDone: true, board: visibleBoards(session) } } }),
    db.boardCard.count({ where: open }),
    db.boardCard.count({ where: { ...open, dueOn: { lt: toDate(todayIn(session.timezone)) } } }),
  ]);
  return { done, overdue, open: all - overdue };
}

export async function myCards(session: Session, take: number) {
  const today = todayIn(session.timezone);
  const cards = await db.boardCard.findMany({
    where: { companyId: session.companyId, assignees: { some: { userId: session.userId } }, list: { isDone: false, board: visibleBoards(session) } },
    select: { id: true, title: true, priority: true, dueOn: true, list: { select: { name: true, board: { select: { id: true, name: true } } } } },
    orderBy: [{ dueOn: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take,
  });
  return cards.map((c) => {
    const dueOn = c.dueOn && toDay(c.dueOn);
    return { id: c.id, title: c.title, priority: c.priority, dueOn, overdue: dueOn !== null && dueOn < today, list: c.list.name, board: c.list.board };
  });
}
