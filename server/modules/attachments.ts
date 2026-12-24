/** Private files on tickets, board cards and chat messages. Who may see the parent may open the file. */
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { privateFileUrl, removePrivateFile, uploadPrivateFile } from "../storage.js";
import { visibleCards } from "./boards.js";
import { visibleRooms } from "./chat.js";
import { visibleTickets } from "./tickets.js";

export type Upload = { name: string; bytes: Uint8Array<ArrayBuffer> };

export const attachmentSelect = { id: true, name: true, bytes: true, isImage: true } as const;

/** Uploads the file, then lets `save` store the reference. If that fails, the file is removed again. */
export async function storeUpload<T>(session: Session, { name, bytes }: Upload, save: (data: { companyId: string; name: string; publicId: string; bytes: number; isImage: boolean }) => Promise<T>) {
  const { publicId } = await uploadPrivateFile(`${session.companyId}/files`, bytes);
  try {
    return await save({ companyId: session.companyId, name, publicId, bytes: bytes.length, isImage: !publicId.endsWith(".pdf") });
  } catch (error) {
    await removePrivateFile(publicId);
    throw error;
  }
}

export const redirectToFile = (publicId: string) =>
  new Response(null, { status: 302, headers: { Location: privateFileUrl(publicId), "Referrer-Policy": "no-referrer", "Cache-Control": "private, max-age=240" } });

export async function openAttachment(session: Session, id: string) {
  const isClient = session.role === "CLIENT";
  const file = await db.attachment.findFirst({
    where: {
      id,
      companyId: session.companyId,
      OR: [
        { ticketMessage: { ticket: visibleTickets(session), ...(isClient ? { internal: false } : {}) } },
        ...(isClient ? [] : [{ card: visibleCards(session) }, { chatMessage: { room: visibleRooms(session) } }]),
      ],
    },
  });
  if (!file) throw new ApiError(404, "File not found");
  return redirectToFile(file.publicId);
}

export const removeFiles = (files: { publicId: string }[]) => Promise.all(files.map((f) => removePrivateFile(f.publicId)));
