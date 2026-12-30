/**
 * Two-step sign-in with an authenticator app (RFC 6238: 6 digits, 30 seconds, SHA-1).
 * The secret is stored encrypted, recovery codes only as hashes, and a code works once.
 */
import { appName } from "../../shared/config.js";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import type { User } from "../generated/prisma/client.js";
import { audit } from "../modules/audit.js";
import { checkPassword } from "./passwords.js";
import type { Session } from "./session.js";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const RECOVERY_CODES = 8;

const key = (purpose: string) => Buffer.from(hkdfSync("sha256", process.env.AUTH_SECRET!, "leisure-crm", purpose, 32));

function encrypt(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key("two-step"), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
function decrypt(value: string) {
  const bytes = Buffer.from(value, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key("two-step"), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

const newSecret = () => Array.from(randomBytes(32), (b) => BASE32[b % 32]).join("");
function decodeBase32(text: string) {
  let bits = "";
  for (const char of text) bits += BASE32.indexOf(char).toString(2).padStart(5, "0");
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

/** The code of one 30-second step. */
export function codeAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", decodeBase32(secret)).update(counter).digest();
  const offset = hash[19] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const currentStep = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);

/** The matching step: now, or one either side for phones whose clock is slightly off. */
function matchingStep(secret: string, code: string) {
  const now = currentStep();
  return [now, now - 1, now + 1].find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)));
}

const hashRecovery = (code: string) => createHmac("sha256", key("recovery")).update(code.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("hex");
const newRecoveryCode = () => {
  const pick = () => Array.from({ length: 5 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");
  return `${pick()}-${pick()}`;
};

const WRONG = "This code is not correct, or was already used";

/** Checks the second step at sign-in. Both checks are single statements, so a code can't be used twice at once. */
export async function checkSecondStep(user: Pick<User, "id" | "totpSecret">, code: string) {
  const digits = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) {
    const step = matchingStep(decrypt(user.totpSecret!), digits);
    if (step !== undefined) {
      const { count } = await db.user.updateMany({ where: { id: user.id, totpLastStep: { lt: step } }, data: { totpLastStep: step } });
      if (count) return;
    }
  } else {
    const hash = hashRecovery(code);
    const used = await db.$executeRaw`UPDATE "User" SET "recoveryCodes" = array_remove("recoveryCodes", ${hash}) WHERE "id" = ${user.id} AND ${hash} = ANY("recoveryCodes")`;
    if (used) return;
  }
  throw new ApiError(401, WRONG);
}

export const passwordInput = z.object({ password: z.string().min(1, "Enter your password").max(200) });
export const codeInput = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6 digits from the app") });

async function confirmPassword(session: Session, password: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (!(await checkPassword(password, user.passwordHash))) throw new ApiError(400, "Your current password is not correct");
  return user;
}

/** First half: a new secret for the app. Nothing changes at sign-in until a code confirms it. */
export async function startTwoStep(session: Session, { password }: z.infer<typeof passwordInput>) {
  const user = await confirmPassword(session, password);
  if (user.totpEnabledAt) throw new ApiError(409, "Two-step sign-in is already on");
  const secret = newSecret();
  await db.user.update({ where: { id: user.id }, data: { totpSecret: encrypt(secret), totpLastStep: 0 } });
  const label = encodeURIComponent(`${appName}:${user.email}`);
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(appName)}` };
}

export async function confirmTwoStep(session: Session, { code }: z.infer<typeof codeInput>) {
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (user.totpEnabledAt || !user.totpSecret) throw new ApiError(409, "Start the setup again");
  const step = matchingStep(decrypt(user.totpSecret), code);
  if (step === undefined) throw new ApiError(400, WRONG);
  const recoveryCodes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: recoveryCodes.map(hashRecovery) } }),
    // Whoever was already signed in with only the password has to sign in again.
    db.authSession.updateMany({ where: { userId: user.id, revokedAt: null, id: { not: session.sessionId } }, data: { revokedAt: new Date() } }),
    audit(db, session, "auth.twostep.on", user.id),
  ]);
  return { recoveryCodes };
}

export const twoStepOff = { totpSecret: null, totpEnabledAt: null, totpLastStep: 0, recoveryCodes: [] as string[] };

export async function stopTwoStep(session: Session, { password }: z.infer<typeof passwordInput>) {
  const user = await confirmPassword(session, password);
  await db.$transaction([db.user.update({ where: { id: user.id }, data: twoStepOff }), audit(db, session, "auth.twostep.off", user.id)]);
}

export async function twoStepState(session: Session) {
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId }, select: { totpEnabledAt: true, recoveryCodes: true } });
  return { on: user.totpEnabledAt !== null, recoveryCodesLeft: user.recoveryCodes.length };
}
