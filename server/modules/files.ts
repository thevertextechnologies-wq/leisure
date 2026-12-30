import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { isImage, removeImage, removePrivateFile, uploadImage, uploadPrivateFile } from "../storage.js";
import { redirectToFile } from "./attachments.js";
import { audit } from "./audit.js";

type Bytes = Uint8Array<ArrayBuffer>;
type Kind = "DOCUMENT" | "PICTURE";
const MAX_FILES: Record<Kind, number> = { DOCUMENT: 20, PICTURE: 60 };

async function findClient(session: Session, id: string) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId } });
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

export async function setProductPhoto(session: Session, id: string, bytes: Bytes | null) {
  const product = await db.product.findFirst({ where: { id, companyId: session.companyId } });
  if (!product) throw new ApiError(404, "Product not found");
  const photo = bytes && (await uploadImage(`${session.companyId}/products`, bytes));
  await saveOr(
    db.$transaction([
      db.product.update({ where: { id }, data: { photoUrl: photo?.url ?? null, photoPublicId: photo?.publicId ?? null } }),
      audit(db, session, photo ? "product.photo.set" : "product.photo.remove", id, product.name),
    ]),
    () => removeImage(photo?.publicId ?? null),
  );
  await removeImage(product.photoPublicId);
}

/** Everyone may change their own picture. A client's picture is the one on their profile. */
export async function setOwnPhoto(session: Session, bytes: Bytes | null) {
  if (session.role === "CLIENT") return setClientPhoto(session, await ownClientId(session), bytes);
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  const photo = bytes && (await uploadImage("people", bytes));
  await saveOr(
    db.user.update({ where: { id: user.id }, data: { photoUrl: photo?.url ?? null, photoPublicId: photo?.publicId ?? null } }),
    () => removeImage(photo?.publicId ?? null),
  );
  await removeImage(user.photoPublicId);
}

export async function getOwnPhoto(session: Session) {
  if (session.role !== "CLIENT") return session.photoUrl;
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, select: { photoUrl: true } });
  return client?.photoUrl ?? null;
}

export async function ownClientId(session: Session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, select: { id: true } });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  return client.id;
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

export async function addClientFile(session: Session, clientId: string, kind: Kind, name: string, bytes: Bytes) {
  await findClient(session, clientId);
  if (kind === "PICTURE" && !isImage(bytes)) throw new ApiError(400, "Choose a JPG, PNG or WebP image");
  if ((await db.clientFile.count({ where: { clientId, kind } })) >= MAX_FILES[kind]) throw new ApiError(409, `At most ${MAX_FILES[kind]} ${kind === "PICTURE" ? "pictures" : "files"} per client`);
  const { publicId } = await uploadPrivateFile(`${session.companyId}/files`, bytes);
  await saveOr(
    db.$transaction([
      db.clientFile.create({ data: { companyId: session.companyId, clientId, kind, name, publicId, bytes: bytes.length } }),
      audit(db, session, "client.file.add", clientId, name),
    ]),
    () => removePrivateFile(publicId),
  );
}

/** A client can only reach their pictures; documents are for the team. */
async function findFile(session: Session, clientId: string, id: string) {
  const file = await db.clientFile.findFirst({ where: { id, clientId, companyId: session.companyId, ...(session.role === "CLIENT" ? { kind: "PICTURE" } : {}) } });
  if (!file) throw new ApiError(404, "File not found");
  return file;
}

export async function openClientFile(session: Session, clientId: string, id: string) {
  const file = await findFile(session, clientId, id);
  return redirectToFile(file.publicId);
}

export async function deleteClientFile(session: Session, clientId: string, id: string) {
  const file = await findFile(session, clientId, id);
  await db.$transaction([db.clientFile.delete({ where: { id } }), audit(db, session, "client.file.delete", clientId, file.name)]);
  await removePrivateFile(file.publicId);
}
