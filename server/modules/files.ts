import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { privateFileUrl, removeImage, removePrivateFile, uploadImage, uploadPrivateFile } from "../storage.js";
import { audit } from "./audit.js";

type Bytes = Uint8Array<ArrayBuffer>;
const MAX_FILES_PER_CLIENT = 20;

async function findClient(session: Session, id: string) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include: { _count: { select: { files: true } } } });
  if (!client) throw new ApiError(404, "Client not found");
  return client;
}

/** Saves the reference; if that fails, the just-uploaded file is removed again. */
async function saveOr<T>(save: Promise<T>, undo: () => Promise<void>) {
  try {
    return await save;
  } catch (error) {
    await undo();
    throw error;
  }
}

export async function setClientPhoto(session: Session, id: string, bytes: Bytes | null) {
  const client = await findClient(session, id);
  const photo = bytes && (await uploadImage(`${session.companyId}/photos`, bytes));
  await saveOr(
    db.$transaction([
      db.client.update({ where: { id }, data: { photoUrl: photo?.url ?? null, photoPublicId: photo?.publicId ?? null } }),
      audit(db, session, photo ? "client.photo.set" : "client.photo.remove", id),
    ]),
    () => removeImage(photo?.publicId ?? null),
  );
  await removeImage(client.photoPublicId);
}

export async function setLogo(session: Session, bytes: Bytes | null) {
  const company = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  const logo = bytes && (await uploadImage(`${session.companyId}/logo`, bytes));
  await saveOr(
    db.$transaction([
      db.company.update({ where: { id: company.id }, data: { logoUrl: logo?.url ?? null, logoPublicId: logo?.publicId ?? null } }),
      audit(db, session, logo ? "organization.logo.set" : "organization.logo.remove", company.id),
    ]),
    () => removeImage(logo?.publicId ?? null),
  );
  await removeImage(company.logoPublicId);
}

export async function addClientFile(session: Session, clientId: string, name: string, bytes: Bytes) {
  const client = await findClient(session, clientId);
  if (client._count.files >= MAX_FILES_PER_CLIENT) throw new ApiError(409, `A client can have at most ${MAX_FILES_PER_CLIENT} files`);
  const { publicId } = await uploadPrivateFile(`${session.companyId}/files`, bytes);
  await saveOr(
    db.$transaction([
      db.clientFile.create({ data: { companyId: session.companyId, clientId, name, publicId, bytes: bytes.length } }),
      audit(db, session, "client.file.add", clientId, name),
    ]),
    () => removePrivateFile(publicId),
  );
}

async function findFile(session: Session, clientId: string, id: string) {
  const file = await db.clientFile.findFirst({ where: { id, clientId, companyId: session.companyId } });
  if (!file) throw new ApiError(404, "File not found");
  return file;
}

export async function openClientFile(session: Session, clientId: string, id: string) {
  const file = await findFile(session, clientId, id);
  return new Response(null, { status: 302, headers: { Location: privateFileUrl(file.publicId), "Referrer-Policy": "no-referrer" } });
}

export async function deleteClientFile(session: Session, clientId: string, id: string) {
  const file = await findFile(session, clientId, id);
  await db.$transaction([db.clientFile.delete({ where: { id } }), audit(db, session, "client.file.delete", clientId, file.name)]);
  await removePrivateFile(file.publicId);
}
