/** Names never leave for the AI service: each person gets a code, which only this server can turn back into a name. */
import { createHmac } from "node:crypto";
import { MONEY, TEAM } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";

type Person = { code: string; name: string; visible: boolean; clientId?: string; staffId?: string; userId?: string };

const CODE = /\bP-[a-z2-7]{6}\b/gi;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
/** Words that are names as well; in lower case they are probably not meant as one. */
const ORDINARY = new Set("may will mark grace rose sunny summer april june august hope joy faith star gold king young long white black brown green day bill art drew chase owner manager trainer client the and for from with new bin bint ibn abu".split(" "));
const EMAIL = /[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}/gi;
/** Dates are matched first so they survive; other long digit runs are phone, ID or card numbers. */
const DATE_OR_NUMBER = /\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?Z?)?)?|\+?\d(?:[\s().-]{0,2}\d){6,}/g;

export async function peopleCodes(session: Session) {
  const { companyId, userId } = session;
  const seesClients = MONEY.includes(session.role);
  const [clients, staff, team, own] = await Promise.all([
    db.client.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { id: "asc" } }),
    db.staff.findMany({ where: { companyId }, select: { id: true, name: true, userId: true }, orderBy: { id: "asc" } }),
    db.organizationMember.findMany({ where: { companyId, role: { in: TEAM } }, select: { user: { select: { id: true, name: true } } }, orderBy: { id: "asc" } }),
    // Trainers and other staff only learn the names they also meet on their own screens.
    seesClients ? null : db.client.findMany({
      where: { companyId, OR: [{ trainer: { userId } }, { bookings: { some: { class: { trainer: { userId } } } } }, { tickets: { some: { OR: [{ assigneeId: userId }, { openedById: userId }] } } }] },
      select: { id: true },
    }),
  ]);
  const ownIds = own && new Set(own.map((c) => c.id));

  const people: Person[] = [];
  const byCode = new Map<string, Person>();
  const add = (id: string, person: Omit<Person, "code">) => {
    let code = "";
    for (let n = 0; !code || byCode.has(code); n++) {
      const bytes = createHmac("sha256", process.env.AUTH_SECRET!).update(`${companyId}:${id}:${n}`).digest();
      code = `p-${Array.from(bytes.subarray(0, 6), (b) => ALPHABET[b % 32]).join("")}`;
    }
    const entry = { ...person, code: `P-${code.slice(2)}` };
    byCode.set(code, entry);
    people.push(entry);
  };
  for (const c of clients) add(c.id, { name: c.name, clientId: c.id, visible: !ownIds || ownIds.has(c.id) });
  for (const s of staff) add(s.id, { name: s.name, staffId: s.id, userId: s.userId ?? undefined, visible: true });
  const linked = new Set(staff.map((s) => s.userId));
  for (const { user } of team) if (!linked.has(user.id)) add(user.id, { name: user.name, userId: user.id, visible: true });

  const byName = new Map<string, Person[]>();
  const learn = (name: string, person: Person) => {
    const list = byName.get(name) ?? [];
    if (!list.includes(person)) byName.set(name, [...list, person]);
  };
  for (const person of people) {
    const full = person.name.trim().toLowerCase().replace(/\s+/g, " ");
    learn(full, person);
    for (const word of full.split(/[\s.-]+/)) if (word.length > 2) learn(word, person);
  }
  const pattern = [...byName.keys()].filter(Boolean).sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")).join("|");
  const names = pattern ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu") : null;

  function maskText(text: string) {
    const clean = text.replace(EMAIL, "[email]").replace(DATE_OR_NUMBER, (m) => (/^\d{4}-\d{2}-\d{2}/.test(m) ? m : "[number]"));
    return names ? clean.replace(names, (found) => {
      if (ORDINARY.has(found)) return found;
      const matches = (byName.get(found.toLowerCase().replace(/\s+/g, " ")) ?? []).filter((p) => p.visible);
      if (!matches.length) return "[name]";
      return matches.length === 1 ? matches[0].code : `[one of ${matches.slice(0, 5).map((p) => p.code).join(", ")}]`;
    }) : clean;
  }
  /** Masks every text inside a value; keys and numbers stay. */
  function mask<T>(value: T): T {
    if (typeof value === "string") return maskText(value) as T;
    if (value instanceof Date) return value.toISOString() as T;
    if (Array.isArray(value)) return value.map(mask) as T;
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v)])) as T;
    return value;
  }
  function restore<T>(value: T): T {
    if (typeof value === "string") {
      return value.replace(CODE, (code) => {
        const person = byCode.get(code.toLowerCase());
        return person?.visible ? person.name : "someone";
      }) as T;
    }
    if (Array.isArray(value)) return value.map(restore) as T;
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restore(v)])) as T;
    return value;
  }
  function find(code: string, kind: "clientId" | "staffId" | "userId") {
    const person = byCode.get(code.trim().toLowerCase());
    const id = person?.visible && person[kind];
    if (!id) throw new ApiError(400, kind === "clientId" ? `${code} is not one of your clients` : kind === "staffId" ? `${code} is not on the staff list` : `${code} has no login for this portal`);
    return id;
  }
  const codeOf = (id: string | null | undefined) => people.find((p) => id && (p.clientId === id || p.staffId === id || p.userId === id))?.code ?? null;
  return { mask, restore, find, codeOf };
}
export type PeopleCodes = Awaited<ReturnType<typeof peopleCodes>>;
