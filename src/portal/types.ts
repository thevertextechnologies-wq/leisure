export type User = { name: string; email: string; role: "OWNER" | "CLIENT"; mustChangePassword: boolean; companyId: string; companyName: string; logoUrl: string | null; currency: string };
export type Organization = { membershipId: string; companyId: string; name: string; industry: string | null; isActive: boolean };
export type Me = { user: User; organizations: Organization[]; uploads: boolean };
export type StoredFile = { id: string; name: string; bytes: number; createdAt: string };

export type Membership = { state: "NONE" | "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED"; planName: string | null; startDate: string | null; endDate: string | null };
export type Period = { id: string; planName: string; price: number; startDate: string; endDate: string };
export type ClientRow = {
  id: string; name: string; email: string | null; phone: string | null; photoUrl: string | null; status: "ACTIVE" | "INACTIVE";
  joinedOn: string; hasLogin: boolean; lastLoginAt: string | null; membership: Membership;
};
export type ClientDetail = ClientRow & {
  gender: string | null; dateOfBirth: string | null; address: string | null; emergencyContact: string | null; notes: string | null; subscriptions: Period[]; files: StoredFile[];
};
export type Plan = { id: string; name: string; description: string | null; price: number; durationMonths: number; isActive: boolean; _count: { subscriptions: number } };
