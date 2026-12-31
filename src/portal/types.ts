import type { BusinessKind, ModuleKey, Role } from "../../shared/config";

export type User = { name: string; email: string; photoUrl: string | null; role: Role; mustChangePassword: boolean; companyId: string; companyName: string; kind: BusinessKind; logoUrl: string | null; currency: string; timezone: string; modules: ModuleKey[] };
export type Organization = { membershipId: string; companyId: string; name: string; industry: string | null; isActive: boolean };
export type Me = { user: User; organizations: Organization[]; uploads: boolean; assistant: boolean };
export type StoredFile = { id: string; name: string; bytes: number; createdAt: string };

export type Membership = { state: "NONE" | "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED"; planName: string | null; startDate: string | null; endDate: string | null };
export type Kind = "NEW" | "RENEWAL";
/** Paid and due are in minor units, and null when the payments module is off. */
export type Period = { id: string; planName: string; price: number; startDate: string; endDate: string; kind: Kind; state: "ACTIVE" | "UPCOMING" | "ENDED"; paid: number | null; due: number | null };
export type Credit = { id: string; amount: number; reason: string; byName: string; createdAt: string };
export type Visits = { total: number; month: number; months: Record<string, number>; latest: { id: string; at: string; location: string | null }[] };
/** A client's memberships and money. */
export type AccountInfo = { subscriptions: Period[]; payments: Payment[]; credits: Credit[]; balance: number; received: number; next: { on: string; amount: number } | null; visits: Visits | null };
export type ClientRow = {
  id: string; name: string; email: string | null; phone: string | null; photoUrl: string | null; status: "ACTIVE" | "INACTIVE";
  joinedOn: string; hasLogin: boolean; lastLoginAt: string | null; membership: Membership; kind: Kind | null; balance: number;
  /** Only in the list: when the oldest unpaid membership started. */
  owedSince?: string | null;
};
export type ClientDetail = ClientRow & {
  gender: string | null; dateOfBirth: string | null; address: string | null; emergencyContact: string | null; notes: string | null; locationId: string | null; location: string | null; files: StoredFile[]; pictures: StoredFile[];
} & TrainingInfo & AccountInfo;
export type Plan = { id: string; name: string; description: string | null; price: number; durationMonths: number; isActive: boolean; _count: { subscriptions: number } };
export type Payment = { id: string; number: number; amount: number; vat: number; currency: string; method: "CASH" | "CARD" | "BANK_TRANSFER" | "ONLINE"; description: string; paidOn: string; voided: boolean; kind?: Kind | null };
export type Option = { id: string; name: string };
export type TrainingRow = { id: string; title: string; startsAt: string; day: string; durationMinutes: number; status: "PLANNED" | "DONE" | "MISSED"; notes: string | null; weightKg: number | null; trainer: Option | null };
export type TrainingInfo = { trainer: Option | null; goal: string | null; trainingPlan: string | null; training: TrainingRow[] };
export type Attachment = { id: string; name: string; bytes: number; isImage: boolean };
export type TeamMember = { id: string; name: string; photoUrl: string | null; role: Role; isMe: boolean };
export type Location = { id: string; name: string; address: string | null; latitude: number; longitude: number; radiusM: number };
