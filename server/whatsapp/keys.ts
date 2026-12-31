/** The login of a linked phone, encrypted in the database. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { db } from "../db.js";

const secret = () => {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters.");
  return Buffer.from(hkdfSync("sha256", value, "leisure-crm", "whatsapp", 32));
};
/** The place is part of the check, so a row cannot be moved to another organization. */
function seal(text: string, place: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(), iv).setAAD(Buffer.from(place));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), data]));
}
function open(value: Uint8Array, place: string) {
  const bytes = Buffer.from(value);
  const decipher = createDecipheriv("aes-256-gcm", secret(), bytes.subarray(0, 12)).setAAD(Buffer.from(place)).setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

export async function readKeys(companyId: string, names: string[]) {
  const rows = await db.whatsAppKey.findMany({ where: { companyId, name: { in: names } } });
  return new Map(rows.map((r) => [r.name, open(r.value, `${companyId}/${r.name}`)]));
}
/** Null deletes. All or nothing: half a login is a broken one. */
export async function writeKeys(companyId: string, values: Record<string, string | null>) {
  const entries = Object.entries(values);
  const gone = entries.filter(([, value]) => value === null).map(([name]) => name);
  const kept = entries.filter((e): e is [string, string] => e[1] !== null);
  const names = kept.map(([name]) => name);
  const sealed = kept.map(([name, value]) => seal(value, `${companyId}/${name}`));
  await db.$transaction([
    ...(gone.length ? [db.whatsAppKey.deleteMany({ where: { companyId, name: { in: gone } } })] : []),
    // In one statement: linking a phone writes hundreds of keys, and the database is far away.
    ...(kept.length ? [db.$executeRaw`INSERT INTO "WhatsAppKey" ("companyId", "name", "value") SELECT ${companyId}, k.name, k.value FROM unnest(${names}::text[], ${sealed}::bytea[]) AS k(name, value) ON CONFLICT ("companyId", "name") DO UPDATE SET "value" = EXCLUDED."value"`] : []),
  ]);
}
export const forgetKeys = (companyId: string) => db.whatsAppKey.deleteMany({ where: { companyId } });
