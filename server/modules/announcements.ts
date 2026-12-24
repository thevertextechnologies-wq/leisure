/** Announcements: everyone in the organization sees them. */
import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";

const body = z.string().trim().min(1, "Write a message").max(4000);

export const announcementInput = z.object({ title: z.string().trim().min(2, "Enter a title").max(150), body, pinned: z.boolean().default(false) });

export const listAnnouncements = (session: Session) =>
  db.announcement.findMany({
    where: { companyId: session.companyId },
    select: { id: true, title: true, body: true, pinned: true, createdAt: true },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

export async function saveAnnouncement(session: Session, id: string | null, input: z.infer<typeof announcementInput>) {
  await db.$transaction(async (tx) => {
    if (id) {
      const { count } = await tx.announcement.updateMany({ where: { id, companyId: session.companyId }, data: input });
      if (!count) throw new ApiError(404, "Announcement not found");
    } else {
      id = (await tx.announcement.create({ data: { ...input, companyId: session.companyId } })).id;
    }
    await audit(tx, session, "announcement.save", id, input.title);
  });
}

export async function deleteAnnouncement(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.announcement.deleteMany({ where: { id, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Announcement not found");
    await audit(tx, session, "announcement.delete", id);
  });
}
