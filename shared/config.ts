/** Settings shared by the server and the portal. */
export type Role = "OWNER" | "MANAGER" | "RECEPTIONIST" | "TRAINER" | "CLIENT";
export const roleRank: Record<Role, number> = { CLIENT: 0, TRAINER: 1, RECEPTIONIST: 2, MANAGER: 3, OWNER: 4 };
export const roleLabels: Record<Role, string> = { OWNER: "Owner", MANAGER: "Manager", RECEPTIONIST: "Receptionist", TRAINER: "Trainer", CLIENT: "Client" };
/** Who may use what: the server's routes and the portal's menu both use these groups. */
export const MANAGERS: Role[] = ["OWNER", "MANAGER"];
export const DESK: Role[] = [...MANAGERS, "RECEPTIONIST"];
export const TEAM: Role[] = [...DESK, "TRAINER"];
export const staffRoles = {
  MANAGER: "Everything in this organization, except settings and salaries",
  RECEPTIONIST: "Clients, check-ins, payments, training and tickets",
  TRAINER: "Their own clients, sessions, classes and attendance",
} as const;

export const moduleList = [
  { key: "payments", label: "Payments", description: "Record payments, print receipts and see who owes money." },
  { key: "checkins", label: "Check-ins", description: "Record visits at the front desk." },
  { key: "attendance", label: "Staff attendance", description: "Staff clock in and out at your locations." },
  { key: "classes", label: "Classes", description: "Class timetable that clients can book themselves." },
  { key: "training", label: "Personal training", description: "Trainers, workout plans and sessions for each client." },
  { key: "staff", label: "Staff", description: "Staff and trainers, with ID, visa and certificate expiry dates." },
  { key: "announcements", label: "Announcements", description: "News that clients see in their portal." },
  { key: "tickets", label: "Tickets", description: "Questions and complaints from clients, and internal issues, with replies and files." },
  { key: "tasks", label: "Task boards", description: "Boards with cards for the team, with checklists, comments and files." },
  { key: "chat", label: "Team messages", description: "Private and group chats between the owner and staff." },
  { key: "reports", label: "Reports", description: "Income, visits and busy hours." },
  { key: "assistant", label: "AI assistant", description: "Answers questions, writes the daily summary and prepares work for your approval. Names, phone numbers and emails from your records are hidden from the AI service." },
] as const;
export type ModuleKey = (typeof moduleList)[number]["key"];

/** Only switched-off modules are stored, so new modules are on by default. */
export const enabledModules = (disabled: string[]): ModuleKey[] => moduleList.map((m) => m.key).filter((key) => !disabled.includes(key));

export const countries = {
  AE: { label: "United Arab Emirates (AED)", currency: "AED", timezone: "Asia/Dubai", vatPercent: 5 },
  PK: { label: "Pakistan (PKR)", currency: "PKR", timezone: "Asia/Karachi", vatPercent: 0 },
} as const;
export type Country = keyof typeof countries;

export const paymentMethods = { CASH: "Cash", CARD: "Card", BANK_TRANSFER: "Bank transfer", ONLINE: "Online" } as const;

export const ticketCategories = ["General", "Membership", "Payment", "Training", "Equipment", "Cleaning", "Complaint"] as const;
export const priorities = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" } as const;
export type Priority = keyof typeof priorities;
