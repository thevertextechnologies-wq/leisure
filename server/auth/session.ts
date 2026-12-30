import { SignJWT, jwtVerify } from "jose";
import { db } from "../db.js";
import { enabledModules, type BusinessKind, type ModuleKey } from "../../shared/config.js";
import type { Role } from "../generated/prisma/enums.js";

const COOKIE = "leisure_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export type Session = {
  sessionId: string;
  userId: string;
  name: string;
  email: string;
  photoUrl: string | null;
  mustChangePassword: boolean;
  /** The active organization and the user's role in it. */
  membershipId: string;
  companyId: string;
  companyName: string;
  kind: BusinessKind;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  modules: ModuleKey[];
  role: Role;
};

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters.");
  return new TextEncoder().encode(value);
}

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${process.env.APP_URL?.startsWith("https:") ? "; Secure" : ""}`;

export const clearedCookie = () => cookie("", 0);

/** "Chrome on Windows": enough to recognize a device. */
export function deviceName(userAgent: string | null) {
  const find = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const browser = find([[/Edg/, "Edge"], [/OPR|Opera/, "Opera"], [/SamsungBrowser/, "Samsung Internet"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  const system = find([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]]);
  return `${browser ?? "Browser"}${system ? ` on ${system}` : ""}`;
}

export async function startSession(userId: string, membershipId: string, device: string) {
  const row = await db.authSession.create({
    data: { userId, activeMembershipId: membershipId, device, expiresAt: new Date(Date.now() + MAX_AGE_SECONDS * 1000) },
  });
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setJti(row.id)
    .setIssuer("leisure-crm")
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(secret());
  return cookie(token, MAX_AGE_SECONDS);
}

/** The JWT only names a session; company and role always come from the database. */
export async function getSession(req: Request): Promise<Session | null> {
  const token = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  if (!token) return null;

  const key = secret();
  const claims = await jwtVerify(token, key, { issuer: "leisure-crm", algorithms: ["HS256"] }).catch(() => null);
  if (!claims?.payload.jti) return null;

  const row = await db.authSession.findUnique({
    where: { id: claims.payload.jti },
    include: { user: true, activeMembership: { include: { company: true } } },
  });
  if (!row || row.revokedAt || row.expiresAt <= new Date() || row.userId !== claims.payload.sub) return null;

  const membership = row.activeMembership;
  if (!membership || !membership.isActive || membership.userId !== row.userId) return null;

  return {
    sessionId: row.id,
    userId: row.userId,
    name: row.user.name,
    email: row.user.email,
    photoUrl: row.user.photoUrl,
    mustChangePassword: row.user.mustChangePassword,
    membershipId: membership.id,
    companyId: membership.companyId,
    companyName: membership.company.name,
    kind: membership.company.kind,
    logoUrl: membership.company.logoUrl,
    currency: membership.company.currency,
    timezone: membership.company.timezone,
    modules: enabledModules(membership.company.disabledModules, membership.company.kind),
    role: membership.role,
  };
}
