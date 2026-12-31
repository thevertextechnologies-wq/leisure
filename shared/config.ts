/** Settings shared by the server and the portal. */
/** The name of the portal itself: in the menu, on the sign-in page and in the browser tab (index.html). */
export const appName = "Fitness Journey";
export const appNameLine = "Body Building L.L.C.SP";
export type Role = "OWNER" | "MANAGER" | "RECEPTIONIST" | "ACCOUNTANT" | "TRAINER" | "STAFF" | "CLIENT";
/** A person can only create or change logins below their own rank. */
export const roleRank: Record<Role, number> = { CLIENT: 0, STAFF: 1, TRAINER: 1, ACCOUNTANT: 2, RECEPTIONIST: 2, MANAGER: 3, OWNER: 4 };
export const roleLabels: Record<Role, string> = { OWNER: "Owner", MANAGER: "Manager", RECEPTIONIST: "Receptionist", ACCOUNTANT: "Accountant", TRAINER: "Trainer", STAFF: "Gym staff", CLIENT: "Client" };
/** Who may use what: the server's routes and the portal's menu both use these groups. */
export const MANAGERS: Role[] = ["OWNER", "MANAGER"];
export const DESK: Role[] = [...MANAGERS, "RECEPTIONIST"];
/** Records payments and sees who owes money. */
export const MONEY: Role[] = [...DESK, "ACCOUNTANT"];
export const REPORTS: Role[] = [...MANAGERS, "ACCOUNTANT"];
/** Works with the timetable and personal training. */
export const COACHES: Role[] = [...DESK, "TRAINER"];
/** Everyone who works here. */
export const TEAM: Role[] = [...DESK, "ACCOUNTANT", "TRAINER", "STAFF"];
/** What an organization does: it decides the menu, the dashboard and which parts of the server are open. */
export const businessKinds = { GYM: "Gym", STORE: "Online store" } as const;
export type BusinessKind = keyof typeof businessKinds;

export const staffRoles = {
  MANAGER: "Everything in this organization, except settings and salaries",
  RECEPTIONIST: "Clients, check-ins, payments, training and tickets",
  ACCOUNTANT: "Payments, receipts, unpaid balances and reports",
  TRAINER: "Their own clients, sessions, classes and attendance",
  STAFF: "Their own attendance, tasks, messages and tickets. No clients and no money",
} as const;
/** Usual jobs in a gym, with the role that fits. Any other job title can be typed. */
export const gymJobs: { title: string; role: keyof typeof staffRoles }[] = [
  { title: "Gym manager", role: "MANAGER" },
  { title: "Front desk", role: "RECEPTIONIST" },
  { title: "Membership sales", role: "RECEPTIONIST" },
  { title: "Accountant", role: "ACCOUNTANT" },
  { title: "Personal trainer", role: "TRAINER" },
  { title: "Class instructor", role: "TRAINER" },
  { title: "Nutritionist", role: "TRAINER" },
  { title: "Cleaner", role: "STAFF" },
  { title: "Maintenance technician", role: "STAFF" },
  { title: "Security guard", role: "STAFF" },
  { title: "Lifeguard", role: "STAFF" },
  { title: "Locker room attendant", role: "STAFF" },
];

/** The same roles in a store. There are no trainers. */
export const storeRoleLabels = { RECEPTIONIST: "Sales", STAFF: "Store staff" } as const;
export const storeRoles = {
  MANAGER: "Everything in this organization, except settings and salaries",
  RECEPTIONIST: "Products, stock, sales and tickets",
  ACCOUNTANT: "Sees products, stock and sales, without changing them",
  STAFF: "Their own attendance, tasks, messages and tickets. Sees products, but no sales",
} as const;
export const storeJobs: { title: string; role: keyof typeof storeRoles }[] = [
  { title: "Store manager", role: "MANAGER" },
  { title: "Online sales", role: "RECEPTIONIST" },
  { title: "Customer service", role: "RECEPTIONIST" },
  { title: "Accountant", role: "ACCOUNTANT" },
  { title: "Stock keeper", role: "RECEPTIONIST" },
  { title: "Packer", role: "STAFF" },
  { title: "Delivery driver", role: "STAFF" },
  { title: "Photographer", role: "STAFF" },
];

/** How somebody asked about a membership. */
export const inquirySources = ["Walk-in", "Phone call", "WhatsApp", "Instagram", "Facebook", "Website", "Friend or member", "Other"] as const;

export const moduleList = [
  { key: "payments", label: "Payments", description: "Record payments, print receipts and see who owes money." },
  { key: "checkins", label: "Check-ins", description: "Record visits at the front desk." },
  { key: "attendance", label: "Staff attendance", description: "Staff clock in and out at your locations." },
  { key: "classes", label: "Classes", description: "Class timetable that clients can book themselves." },
  { key: "training", label: "Personal training", description: "Trainers, workout plans and sessions for each client." },
  { key: "staff", label: "Staff", description: "Staff and trainers, with ID, visa and certificate expiry dates." },
  { key: "announcements", label: "Announcements", description: "News that clients see in their portal.", storeDescription: "News for the whole team." },
  { key: "tickets", label: "Tickets", description: "Questions and complaints from clients, and internal issues, with replies and files.", storeDescription: "Questions and problems inside the team, with replies and files." },
  { key: "tasks", label: "Task boards", description: "Boards with cards for the team, with checklists, comments and files." },
  { key: "chat", label: "Team messages", description: "Private and group chats between the owner and staff." },
  { key: "reports", label: "Reports", description: "Income, visits and busy hours." },
  { key: "assistant", label: "AI assistant", description: "Answers questions, writes the daily summary and prepares work for your approval. Names, phone numbers and emails from your records are hidden from the AI service." },
] as const;
/** "clients" and "products" are what a gym and a store are about, so they can't be switched off. */
export type ModuleKey = (typeof moduleList)[number]["key"] | "clients" | "products";
const gymOnly: ModuleKey[] = ["payments", "checkins", "classes", "training", "reports"];
/** The modules an organization of this kind can switch on and off. */
export const modulesFor = (kind: BusinessKind) => moduleList.filter((m) => kind === "GYM" || !gymOnly.includes(m.key));

/** Only switched-off modules are stored, so new modules are on by default. */
export const enabledModules = (disabled: string[], kind: BusinessKind): ModuleKey[] =>
  [kind === "STORE" ? "products" : "clients", ...modulesFor(kind).map((m) => m.key).filter((key) => !disabled.includes(key))];

export const countries = {
  AE: { label: "United Arab Emirates (AED)", currency: "AED", timezone: "Asia/Dubai", vatPercent: 5 },
  PK: { label: "Pakistan (PKR)", currency: "PKR", timezone: "Asia/Karachi", vatPercent: 0 },
} as const;
export type Country = keyof typeof countries;

export const paymentMethods = { CASH: "Cash", CARD: "Card", BANK_TRANSFER: "Bank transfer", ONLINE: "Online" } as const;

/** What a client signs up for: a length, with the price saved under "Subscriptions". Other lengths can be typed. */
export const subscriptionTerms = [
  { months: 1, name: "Monthly" },
  { months: 3, name: "3 months" },
  { months: 6, name: "6 months" },
  { months: 12, name: "1 year" },
] as const;
export const termName = (months: number): string => subscriptionTerms.find((term) => term.months === months)?.name ?? `${months} months`;
/** Notices start this many days before a membership ends. */
export const NOTICE_DAYS = 7;

export const ticketCategories = ["General", "Membership", "Payment", "Training", "Equipment", "Cleaning", "Complaint"] as const;
export const storeTicketCategories = ["General", "Product", "Stock", "Order", "Delivery", "Return", "Payment", "Complaint"] as const;
/** Suggestions; any other type can be typed. */
export const productTypes = ["T-shirts", "Shirts", "Polo shirts", "Jeans", "Trousers", "Shorts", "Hoodies", "Jackets", "Dresses", "Kids", "Sportswear", "Shoes", "Accessories"];
export const stockKinds = { SOLD: "Sold", RECEIVED: "Received", RETURNED: "Returned by a customer", DAMAGED: "Damaged or lost", COUNTED: "Counted" } as const;
export type StockKind = keyof typeof stockKinds;

export const priorities = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" } as const;
export type Priority = keyof typeof priorities;
