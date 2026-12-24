import bcrypt from "bcryptjs";
import { z } from "zod";

// bcrypt only reads the first 72 bytes, so longer passwords are refused.
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((v) => Buffer.byteLength(v) <= 72, "Password is too long")
  .refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), "Password must contain a letter and a number");

/** The owner can see every organization, so their password must be stronger. */
export const ownerPasswordSchema = passwordSchema.refine((v) => v.length >= 12, "The owner password must be at least 12 characters");

export const hashPassword = (password: string) => bcrypt.hash(password, 12);

let dummy: Promise<string> | undefined;
/** Always runs bcrypt, so response time doesn't reveal which emails exist. */
export async function checkPassword(password: string, hash: string | undefined) {
  const ok = await bcrypt.compare(password, hash ?? (await (dummy ??= hashPassword(crypto.randomUUID()))));
  return ok && hash !== undefined;
}
