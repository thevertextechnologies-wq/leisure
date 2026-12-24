// server/auth/session.ts
import { SignJWT, jwtVerify } from "jose";

// server/db.ts
import { PrismaPg } from "@prisma/adapter-pg";

// server/generated/prisma/client.ts
import * as path from "node:path";
import { fileURLToPath } from "node:url";

// server/generated/prisma/internal/class.ts
import * as runtime from "@prisma/client/runtime/client";
var config = {
  "previewFeatures": [],
  "clientVersion": "7.10.1",
  "engineVersion": "d1b3f377ca835d73fd50954a5e22128b9ebdd6b8",
  "activeProvider": "postgresql",
  "inlineSchema": `// Leisure CRM: one owner, several organizations.
// Every business table carries companyId, and every query must filter on it.

generator client {
  provider            = "prisma-client"
  output              = "../server/generated/prisma"
  moduleFormat        = "esm"
  runtime             = "nodejs"
  importFileExtension = "js"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  OWNER
  CLIENT
}

enum ClientStatus {
  ACTIVE
  INACTIVE
}

model Company {
  id        String   @id @default(cuid())
  name      String
  industry  String?
  phone     String?
  address   String?
  currency  String   @default("PKR")
  timezone  String   @default("Asia/Karachi")
  createdAt DateTime @default(now())

  memberships   OrganizationMember[]
  clients       Client[]
  plans         MembershipPlan[]
  subscriptions Subscription[]
  auditLogs     AuditLog[]
}

/// A sign-in account. What it may do in each organization is on OrganizationMember.
model User {
  id                 String    @id @default(cuid())
  name               String
  email              String    @unique
  passwordHash       String
  /// Set when the owner chose the password; cleared once the user picks their own.
  mustChangePassword Boolean   @default(false)
  lastLoginAt        DateTime?
  createdAt          DateTime  @default(now())

  memberships OrganizationMember[]
  sessions    AuthSession[]
  clients     Client[]
  auditLogs   AuditLog[]
}

model OrganizationMember {
  id        String   @id @default(cuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  companyId String
  company   Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)
  role      Role
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())

  sessions AuthSession[]

  @@unique([userId, companyId])
  @@index([companyId, role])
}

/// Database-backed sessions, so logout and password changes really revoke access.
model AuthSession {
  id                 String              @id @default(cuid())
  userId             String
  user               User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  /// The organization this session is currently working in.
  activeMembershipId String?
  activeMembership   OrganizationMember? @relation(fields: [activeMembershipId], references: [id], onDelete: SetNull)
  expiresAt          DateTime
  revokedAt          DateTime?
  createdAt          DateTime            @default(now())

  @@index([userId, revokedAt])
  @@index([activeMembershipId])
}

model Client {
  id               String       @id @default(cuid())
  companyId        String
  company          Company      @relation(fields: [companyId], references: [id], onDelete: Cascade)
  /// The client's login, if one was created.
  userId           String?
  user             User?        @relation(fields: [userId], references: [id], onDelete: SetNull)
  name             String
  email            String?
  phone            String?
  gender           String?
  dateOfBirth      DateTime?    @db.Date
  address          String?
  emergencyContact String?
  /// Private to the owner; never sent to the client.
  notes            String?
  status           ClientStatus @default(ACTIVE)
  joinedOn         DateTime     @db.Date
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  subscriptions Subscription[]

  @@unique([userId, companyId])
  @@unique([id, companyId])
  @@index([companyId, status])
}

model MembershipPlan {
  id             String   @id @default(cuid())
  companyId      String
  company        Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)
  name           String
  description    String?
  price          Int // whole units of Company.currency
  durationMonths Int
  isActive       Boolean  @default(true)
  createdAt      DateTime @default(now())

  subscriptions Subscription[]

  @@unique([companyId, name])
  @@unique([id, companyId])
}

/// One period a client signed up for. Renewing adds a row, so history is kept.
/// Plan name and price are copied: editing a plan must not rewrite the past.
model Subscription {
  id        String         @id @default(cuid())
  companyId String
  company   Company        @relation(fields: [companyId], references: [id], onDelete: Cascade)
  clientId  String
  // The composite keys make the database itself refuse cross-organization links.
  client    Client         @relation(fields: [clientId, companyId], references: [id, companyId], onDelete: Cascade)
  planId    String
  plan      MembershipPlan @relation(fields: [planId, companyId], references: [id, companyId], onDelete: Restrict)
  planName  String
  price     Int
  startDate DateTime       @db.Date
  endDate   DateTime       @db.Date // last valid day
  createdAt DateTime       @default(now())

  @@index([clientId, endDate])
  @@index([companyId, endDate])
}

model AuditLog {
  id        String   @id @default(cuid())
  companyId String
  company   Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)
  userId    String?
  user      User?    @relation(fields: [userId], references: [id], onDelete: SetNull)
  action    String // e.g. client.create
  entityId  String
  detail    String?
  createdAt DateTime @default(now())

  @@index([companyId, createdAt])
}

model RateLimitBucket {
  key     String   @id
  count   Int      @default(0)
  resetAt DateTime

  @@index([resetAt])
}
`,
  "runtimeDataModel": {
    "models": {},
    "enums": {},
    "types": {}
  },
  "parameterizationSchema": {
    "strings": [],
    "graph": ""
  }
};
config.runtimeDataModel = JSON.parse('{"models":{"Company":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"name","kind":"scalar","type":"String"},{"name":"industry","kind":"scalar","type":"String"},{"name":"phone","kind":"scalar","type":"String"},{"name":"address","kind":"scalar","type":"String"},{"name":"currency","kind":"scalar","type":"String"},{"name":"timezone","kind":"scalar","type":"String"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"memberships","kind":"object","type":"OrganizationMember","relationName":"CompanyToOrganizationMember"},{"name":"clients","kind":"object","type":"Client","relationName":"ClientToCompany"},{"name":"plans","kind":"object","type":"MembershipPlan","relationName":"CompanyToMembershipPlan"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"CompanyToSubscription"},{"name":"auditLogs","kind":"object","type":"AuditLog","relationName":"AuditLogToCompany"}],"dbName":null,"schema":null},"User":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"name","kind":"scalar","type":"String"},{"name":"email","kind":"scalar","type":"String"},{"name":"passwordHash","kind":"scalar","type":"String"},{"name":"mustChangePassword","kind":"scalar","type":"Boolean"},{"name":"lastLoginAt","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"memberships","kind":"object","type":"OrganizationMember","relationName":"OrganizationMemberToUser"},{"name":"sessions","kind":"object","type":"AuthSession","relationName":"AuthSessionToUser"},{"name":"clients","kind":"object","type":"Client","relationName":"ClientToUser"},{"name":"auditLogs","kind":"object","type":"AuditLog","relationName":"AuditLogToUser"}],"dbName":null,"schema":null},"OrganizationMember":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"OrganizationMemberToUser"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToOrganizationMember"},{"name":"role","kind":"enum","type":"Role"},{"name":"isActive","kind":"scalar","type":"Boolean"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"sessions","kind":"object","type":"AuthSession","relationName":"AuthSessionToOrganizationMember"}],"dbName":null,"schema":null},"AuthSession":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"AuthSessionToUser"},{"name":"activeMembershipId","kind":"scalar","type":"String"},{"name":"activeMembership","kind":"object","type":"OrganizationMember","relationName":"AuthSessionToOrganizationMember"},{"name":"expiresAt","kind":"scalar","type":"DateTime"},{"name":"revokedAt","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"Client":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"ClientToCompany"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"ClientToUser"},{"name":"name","kind":"scalar","type":"String"},{"name":"email","kind":"scalar","type":"String"},{"name":"phone","kind":"scalar","type":"String"},{"name":"gender","kind":"scalar","type":"String"},{"name":"dateOfBirth","kind":"scalar","type":"DateTime"},{"name":"address","kind":"scalar","type":"String"},{"name":"emergencyContact","kind":"scalar","type":"String"},{"name":"notes","kind":"scalar","type":"String"},{"name":"status","kind":"enum","type":"ClientStatus"},{"name":"joinedOn","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"updatedAt","kind":"scalar","type":"DateTime"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"ClientToSubscription"}],"dbName":null,"schema":null},"MembershipPlan":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToMembershipPlan"},{"name":"name","kind":"scalar","type":"String"},{"name":"description","kind":"scalar","type":"String"},{"name":"price","kind":"scalar","type":"Int"},{"name":"durationMonths","kind":"scalar","type":"Int"},{"name":"isActive","kind":"scalar","type":"Boolean"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"MembershipPlanToSubscription"}],"dbName":null,"schema":null},"Subscription":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToSubscription"},{"name":"clientId","kind":"scalar","type":"String"},{"name":"client","kind":"object","type":"Client","relationName":"ClientToSubscription"},{"name":"planId","kind":"scalar","type":"String"},{"name":"plan","kind":"object","type":"MembershipPlan","relationName":"MembershipPlanToSubscription"},{"name":"planName","kind":"scalar","type":"String"},{"name":"price","kind":"scalar","type":"Int"},{"name":"startDate","kind":"scalar","type":"DateTime"},{"name":"endDate","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"AuditLog":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"AuditLogToCompany"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"AuditLogToUser"},{"name":"action","kind":"scalar","type":"String"},{"name":"entityId","kind":"scalar","type":"String"},{"name":"detail","kind":"scalar","type":"String"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"RateLimitBucket":{"fields":[{"name":"key","kind":"scalar","type":"String"},{"name":"count","kind":"scalar","type":"Int"},{"name":"resetAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null}},"enums":{},"types":{}}');
config.parameterizationSchema = {
  strings: JSON.parse('["where","orderBy","cursor","memberships","user","activeMembership","sessions","company","client","subscriptions","_count","plan","clients","auditLogs","plans","Company.findUnique","Company.findUniqueOrThrow","Company.findFirst","Company.findFirstOrThrow","Company.findMany","data","Company.createOne","Company.createMany","Company.createManyAndReturn","Company.updateOne","Company.updateMany","Company.updateManyAndReturn","create","update","Company.upsertOne","Company.deleteOne","Company.deleteMany","having","_min","_max","Company.groupBy","Company.aggregate","User.findUnique","User.findUniqueOrThrow","User.findFirst","User.findFirstOrThrow","User.findMany","User.createOne","User.createMany","User.createManyAndReturn","User.updateOne","User.updateMany","User.updateManyAndReturn","User.upsertOne","User.deleteOne","User.deleteMany","User.groupBy","User.aggregate","OrganizationMember.findUnique","OrganizationMember.findUniqueOrThrow","OrganizationMember.findFirst","OrganizationMember.findFirstOrThrow","OrganizationMember.findMany","OrganizationMember.createOne","OrganizationMember.createMany","OrganizationMember.createManyAndReturn","OrganizationMember.updateOne","OrganizationMember.updateMany","OrganizationMember.updateManyAndReturn","OrganizationMember.upsertOne","OrganizationMember.deleteOne","OrganizationMember.deleteMany","OrganizationMember.groupBy","OrganizationMember.aggregate","AuthSession.findUnique","AuthSession.findUniqueOrThrow","AuthSession.findFirst","AuthSession.findFirstOrThrow","AuthSession.findMany","AuthSession.createOne","AuthSession.createMany","AuthSession.createManyAndReturn","AuthSession.updateOne","AuthSession.updateMany","AuthSession.updateManyAndReturn","AuthSession.upsertOne","AuthSession.deleteOne","AuthSession.deleteMany","AuthSession.groupBy","AuthSession.aggregate","Client.findUnique","Client.findUniqueOrThrow","Client.findFirst","Client.findFirstOrThrow","Client.findMany","Client.createOne","Client.createMany","Client.createManyAndReturn","Client.updateOne","Client.updateMany","Client.updateManyAndReturn","Client.upsertOne","Client.deleteOne","Client.deleteMany","Client.groupBy","Client.aggregate","MembershipPlan.findUnique","MembershipPlan.findUniqueOrThrow","MembershipPlan.findFirst","MembershipPlan.findFirstOrThrow","MembershipPlan.findMany","MembershipPlan.createOne","MembershipPlan.createMany","MembershipPlan.createManyAndReturn","MembershipPlan.updateOne","MembershipPlan.updateMany","MembershipPlan.updateManyAndReturn","MembershipPlan.upsertOne","MembershipPlan.deleteOne","MembershipPlan.deleteMany","_avg","_sum","MembershipPlan.groupBy","MembershipPlan.aggregate","Subscription.findUnique","Subscription.findUniqueOrThrow","Subscription.findFirst","Subscription.findFirstOrThrow","Subscription.findMany","Subscription.createOne","Subscription.createMany","Subscription.createManyAndReturn","Subscription.updateOne","Subscription.updateMany","Subscription.updateManyAndReturn","Subscription.upsertOne","Subscription.deleteOne","Subscription.deleteMany","Subscription.groupBy","Subscription.aggregate","AuditLog.findUnique","AuditLog.findUniqueOrThrow","AuditLog.findFirst","AuditLog.findFirstOrThrow","AuditLog.findMany","AuditLog.createOne","AuditLog.createMany","AuditLog.createManyAndReturn","AuditLog.updateOne","AuditLog.updateMany","AuditLog.updateManyAndReturn","AuditLog.upsertOne","AuditLog.deleteOne","AuditLog.deleteMany","AuditLog.groupBy","AuditLog.aggregate","RateLimitBucket.findUnique","RateLimitBucket.findUniqueOrThrow","RateLimitBucket.findFirst","RateLimitBucket.findFirstOrThrow","RateLimitBucket.findMany","RateLimitBucket.createOne","RateLimitBucket.createMany","RateLimitBucket.createManyAndReturn","RateLimitBucket.updateOne","RateLimitBucket.updateMany","RateLimitBucket.updateManyAndReturn","RateLimitBucket.upsertOne","RateLimitBucket.deleteOne","RateLimitBucket.deleteMany","RateLimitBucket.groupBy","RateLimitBucket.aggregate","AND","OR","NOT","key","count","resetAt","equals","in","notIn","lt","lte","gt","gte","not","contains","startsWith","endsWith","id","companyId","userId","action","entityId","detail","createdAt","clientId","planId","planName","price","startDate","endDate","name","description","durationMonths","isActive","email","phone","gender","dateOfBirth","address","emergencyContact","notes","ClientStatus","status","joinedOn","updatedAt","activeMembershipId","expiresAt","revokedAt","Role","role","passwordHash","mustChangePassword","lastLoginAt","every","some","none","industry","currency","timezone","companyId_name","id_companyId","userId_companyId","is","isNot","connectOrCreate","upsert","createMany","set","disconnect","delete","connect","updateMany","deleteMany","increment","decrement","multiply","divide"]'),
  graph: "8gRUkAEQAwAArAIAIAkAALQCACAMAACuAgAgDQAArwIAIA4AALMCACCnAQAAsQIAMKgBAAAyABCpAQAAsQIAMLgBAQAAAAG-AUAAkQIAIcUBAQCPAgAhygEBALICACHNAQEAsgIAId8BAQCyAgAh4AEBAI8CACHhAQEAjwIAIQEAAAABACAMBAAAwwIAIAYAAK0CACAHAAC4AgAgpwEAAMYCADCoAQAAAwAQqQEAAMYCADC4AQEAjwIAIbkBAQCPAgAhugEBAI8CACG-AUAAkQIAIcgBIACqAgAh2AEAAMcC2AEiAwQAAKcEACAGAADkAwAgBwAApgQAIA0EAADDAgAgBgAArQIAIAcAALgCACCnAQAAxgIAMKgBAAADABCpAQAAxgIAMLgBAQAAAAG5AQEAjwIAIboBAQCPAgAhvgFAAJECACHIASAAqgIAIdgBAADHAtgBIuQBAADFAgAgAwAAAAMAIAEAAAQAMAIAAAUAIAMAAAADACABAAAEADACAAAFACALBAAAwwIAIAUAAMQCACCnAQAAwgIAMKgBAAAIABCpAQAAwgIAMLgBAQCPAgAhugEBAI8CACG-AUAAkQIAIdQBAQCyAgAh1QFAAJECACHWAUAAqwIAIQQEAACnBAAgBQAAqgQAINQBAADQAgAg1gEAANACACALBAAAwwIAIAUAAMQCACCnAQAAwgIAMKgBAAAIABCpAQAAwgIAMLgBAQAAAAG6AQEAjwIAIb4BQACRAgAh1AEBALICACHVAUAAkQIAIdYBQACrAgAhAwAAAAgAIAEAAAkAMAIAAAoAIAEAAAADACAVBAAAugIAIAcAALgCACAJAAC0AgAgpwEAAMACADCoAQAADQAQqQEAAMACADC4AQEAjwIAIbkBAQCPAgAhugEBALICACG-AUAAkQIAIcUBAQCPAgAhyQEBALICACHKAQEAsgIAIcsBAQCyAgAhzAFAAKsCACHNAQEAsgIAIc4BAQCyAgAhzwEBALICACHRAQAAwQLRASLSAUAAkQIAIdMBQACRAgAhCwQAAKcEACAHAACmBAAgCQAApQQAILoBAADQAgAgyQEAANACACDKAQAA0AIAIMsBAADQAgAgzAEAANACACDNAQAA0AIAIM4BAADQAgAgzwEAANACACAXBAAAugIAIAcAALgCACAJAAC0AgAgpwEAAMACADCoAQAADQAQqQEAAMACADC4AQEAAAABuQEBAI8CACG6AQEAsgIAIb4BQACRAgAhxQEBAI8CACHJAQEAsgIAIcoBAQCyAgAhywEBALICACHMAUAAqwIAIc0BAQCyAgAhzgEBALICACHPAQEAsgIAIdEBAADBAtEBItIBQACRAgAh0wFAAJECACHjAQAAvwIAIOQBAAC-AgAgAwAAAA0AIAEAAA4AMAIAAA8AIA4DAACsAgAgBgAArQIAIAwAAK4CACANAACvAgAgpwEAAKkCADCoAQAAEQAQqQEAAKkCADC4AQEAjwIAIb4BQACRAgAhxQEBAI8CACHJAQEAjwIAIdkBAQCPAgAh2gEgAKoCACHbAUAAqwIAIQEAAAARACAPBwAAuAIAIAgAALwCACALAAC9AgAgpwEAALsCADCoAQAAEwAQqQEAALsCADC4AQEAjwIAIbkBAQCPAgAhvgFAAJECACG_AQEAjwIAIcABAQCPAgAhwQEBAI8CACHCAQIAkAIAIcMBQACRAgAhxAFAAJECACEDBwAApgQAIAgAAKgEACALAACpBAAgDwcAALgCACAIAAC8AgAgCwAAvQIAIKcBAAC7AgAwqAEAABMAEKkBAAC7AgAwuAEBAAAAAbkBAQCPAgAhvgFAAJECACG_AQEAjwIAIcABAQCPAgAhwQEBAI8CACHCAQIAkAIAIcMBQACRAgAhxAFAAJECACEDAAAAEwAgAQAAFAAwAgAAFQAgAwAAABMAIAEAABQAMAIAABUAIAEAAAATACABAAAAEwAgDAQAALoCACAHAAC4AgAgpwEAALkCADCoAQAAGgAQqQEAALkCADC4AQEAjwIAIbkBAQCPAgAhugEBALICACG7AQEAjwIAIbwBAQCPAgAhvQEBALICACG-AUAAkQIAIQQEAACnBAAgBwAApgQAILoBAADQAgAgvQEAANACACAMBAAAugIAIAcAALgCACCnAQAAuQIAMKgBAAAaABCpAQAAuQIAMLgBAQAAAAG5AQEAjwIAIboBAQCyAgAhuwEBAI8CACG8AQEAjwIAIb0BAQCyAgAhvgFAAJECACEDAAAAGgAgAQAAGwAwAgAAHAAgAQAAABEAIAEAAAADACABAAAACAAgAQAAAA0AIAEAAAAaACADAAAACAAgAQAACQAwAgAACgAgAQAAAAgAIAMAAAANACABAAAOADACAAAPACANBwAAuAIAIAkAALQCACCnAQAAtwIAMKgBAAAmABCpAQAAtwIAMLgBAQCPAgAhuQEBAI8CACG-AUAAkQIAIcIBAgCQAgAhxQEBAI8CACHGAQEAsgIAIccBAgCQAgAhyAEgAKoCACEDBwAApgQAIAkAAKUEACDGAQAA0AIAIA8HAAC4AgAgCQAAtAIAIKcBAAC3AgAwqAEAACYAEKkBAAC3AgAwuAEBAAAAAbkBAQCPAgAhvgFAAJECACHCAQIAkAIAIcUBAQCPAgAhxgEBALICACHHAQIAkAIAIcgBIACqAgAh4gEAALUCACDjAQAAtgIAIAMAAAAmACABAAAnADACAAAoACADAAAAEwAgAQAAFAAwAgAAFQAgAwAAABoAIAEAABsAMAIAABwAIAEAAAADACABAAAADQAgAQAAACYAIAEAAAATACABAAAAGgAgAQAAAAEAIBADAACsAgAgCQAAtAIAIAwAAK4CACANAACvAgAgDgAAswIAIKcBAACxAgAwqAEAADIAEKkBAACxAgAwuAEBAI8CACG-AUAAkQIAIcUBAQCPAgAhygEBALICACHNAQEAsgIAId8BAQCyAgAh4AEBAI8CACHhAQEAjwIAIQgDAADjAwAgCQAApQQAIAwAAOUDACANAADmAwAgDgAApAQAIMoBAADQAgAgzQEAANACACDfAQAA0AIAIAMAAAAyACABAAAzADACAAABACADAAAAMgAgAQAAMwAwAgAAAQAgAwAAADIAIAEAADMAMAIAAAEAIA0DAACfBAAgCQAAogQAIAwAAKAEACANAACjBAAgDgAAoQQAILgBAQAAAAG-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-4AQEAAAABuQEBAAAAAboBAQAAAAG-AUAAAAABxQEBAAAAAckBAQAAAAHKAQEAAAABywEBAAAAAcwBQAAAAAHNAQEAAAABzgEBAAAAAc8BAQAAAAHRAQAAANEBAtIBQAAAAAHTAUAAAAABARQAAJUBADABFAAAlQEAMAEAAAARACASBAAAgAMAIAcAAP8CACAJAACBAwAguAEBAM0CACG5AQEAzQIAIboBAQDUAgAhvgFAAM8CACHFAQEAzQIAIckBAQDUAgAhygEBANQCACHLAQEA1AIAIcwBQAD9AgAhzQEBANQCACHOAQEA1AIAIc8BAQDUAgAh0QEAAP4C0QEi0gFAAM8CACHTAUAAzwIAIQIAAAAPACAUAACZAQAgD7gBAQDNAgAhuQEBAM0CACG6AQEA1AIAIb4BQADPAgAhxQEBAM0CACHJAQEA1AIAIcoBAQDUAgAhywEBANQCACHMAUAA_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_AQEAjwIAIcABAQCPAgAhwQEBAI8CACHCAQIAkAIAIcMBQACRAgAhxAFAAJECACECAAAAFQAgFAAA9gIAIAIAAAD0AgAgFAAA9QIAIAynAQAA8wIAMKgBAAD0AgAQqQEAAPMCADC4AQEAjwIAIbkBAQCPAgAhvgFAAJECACG_AQEAjwIAIcABAQCPAgAhwQEBAI8CACHCAQIAkAIAIcMBQACRAgAhxAFAAJECACEMpwEAAPMCADCoAQAA9AIAEKkBAADzAgAwuAEBAI8CACG5AQEAjwIAIb4BQACRAgAhvwEBAI8CACHAAQEAjwIAIcEBAQCPAgAhwgECAJACACHDAUAAkQIAIcQBQACRAgAhB7gBAQDNAgAhvgFAAM8CACG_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-AwAwHAAAwwMAMOcBAAC_AwAw6AEAAMADADDpAQAAwQMAIOoBAADCAwAw6wEAAMIDADDsAQAAwgMAMO0BAADCAwAw7gEAAMQDADDvAQAAxQMAMAsbAACyAwAwHAAAtwMAMOcBAACzAwAw6AEAALQDADDpAQAAtQMAIOoBAAC2AwAw6wEAALYDADDsAQAAtgMAMO0BAAC2AwAw7gEAALgDADDvAQAAuQMAMAcHAADXAgAguAEBAAAAAbkBAQAAAAG7AQEAAAABvAEBAAAAAb0BAQAAAAG-AUAAAAABAgAAABwAIBsAAL0DACADAAAAHAAgGwAAvQMAIBwAALwDACABFAAAswQAMAwEAAC6AgAgBwAAuAIAIKcBAAC5AgAwqAEAABoAEKkBAAC5AgAwuAEBAAAAAbkBAQCPAgAhugEBALICACG7AQEAjwIAIbwBAQCPAgAhvQEBALICACG-AUAAkQIAIQIAAAAcACAUAAC8AwAgAgAAALoDACAUAAC7AwAgCqcBAAC5AwAwqAEAALoDABCpAQAAuQMAMLgBAQCPAgAhuQEBAI8CACG6AQEAsgIAIbsBAQCPAgAhvAEBAI8CACG9AQEAsgIAIb4BQACRAgAhCqcBAAC5AwAwqAEAALoDABCpAQAAuQMAMLgBAQCPAgAhuQEBAI8CACG6AQEAsgIAIbsBAQCPAgAhvAEBAI8CACG9AQEAsgIAIb4BQACRAgAhBrgBAQDNAgAhuQEBAM0CACG7AQEAzQIAIbwBAQDNAgAhvQEBANQCACG-AUAAzwIAIQcHAADVAgAguAEBAM0CACG5AQEAzQIAIbsBAQDNAgAhvAEBAM0CACG9AQEA1AIAIb4BQADPAgAhBwcAANcCACC4AQEAAAABuQEBAAAAAbsBAQAAAAG8AQEAAAABvQEBAAAAAb4BQAAAAAEQBwAAiwMAIAkAAI0DACC4AQEAAAABuQEBAAAAAb4BQAAAAAHFAQEAAAAByQEBAAAAAcoBAQAAAAHLAQEAAAABzAFAAAAAAc0BAQAAAAHOAQEAAAABzwEBAAAAAdEBAAAA0QEC0gFAAAAAAdMBQAAAAAECAAAADwAgGwAAyQMAIAMAAAAPACAbAADJAwAgHAAAyAMAIAEUAACyBAAwFwQAALoCACAHAAC4AgAgCQAAtAIAIKcBAADAAgAwqAEAAA0AEKkBAADAAgAwuAEBAAAAAbkBAQCPAgAhugEBALICACG-AUAAkQIAIcUBAQCPAgAhyQEBALICACHKAQEAsgIAIcsBAQCyAgAhzAFAAKsCACHNAQEAsgIAIc4BAQCyAgAhzwEBALICACHRAQAAwQLRASLSAUAAkQIAIdMBQACRAgAh4wEAAL8CACDkAQAAvgIAIAIAAAAPACAUAADIAwAgAgAAAMYDACAUAADHAwAgEqcBAADFAwAwqAEAAMYDABCpAQAAxQMAMLgBAQCPAgAhuQEBAI8CACG6AQEAsgIAIb4BQACRAgAhxQEBAI8CACHJAQEAsgIAIcoBAQCyAgAhywEBALICACHMAUAAqwIAIc0BAQCyAgAhzgEBALICACHPAQEAsgIAIdEBAADBAtEBItIBQACRAgAh0wFAAJECACESpwEAAMUDADCoAQAAxgMAEKkBAADFAwAwuAEBAI8CACG5AQEAjwIAIboBAQCyAgAhvgFAAJECACHFAQEAjwIAIckBAQCyAgAhygEBALICACHLAQEAsgIAIcwBQACrAgAhzQEBALICACHOAQEAsgIAIc8BAQCyAgAh0QEAAMEC0QEi0gFAAJECACHTAUAAkQIAIQ64AQEAzQIAIbkBAQDNAgAhvgFAAM8CACHFAQEAzQIAIckBAQDUAgAhygEBANQCACHLAQEA1AIAIcwBQAD9AgAhzQEBANQCACHOAQEA1AIAIc8BAQDUAgAh0QEAAP4C0QEi0gFAAM8CACHTAUAAzwIAIRAHAAD_AgAgCQAAgQMAILgBAQDNAgAhuQEBAM0CACG-AUAAzwIAIcUBAQDNAgAhyQEBANQCACHKAQEA1AIAIcsBAQDUAgAhzAFAAP0CACHNAQEA1AIAIc4BAQDUAgAhzwEBANQCACHRAQAA_gLRASLSAUAAzwIAIdMBQADPAgAhEAcAAIsDACAJAACNAwAguAEBAAAAAbkBAQAAAAG-AUAAAAABxQEBAAAAAckBAQAAAAHKAQEAAAABywEBAAAAAcwBQAAAAAHNAQEAAAABzgEBAAAAAc8BAQAAAAHRAQAAANEBAtIBQAAAAAHTAUAAAAABBgUAAJQDACC4AQEAAAABvgFAAAAAAdQBAQAAAAHVAUAAAAAB1gFAAAAAAQIAAAAKACAbAADSAwAgAwAAAAoAIBsAANIDACAcAADRAwAgARQAALEEADACAAAACgAgFAAA0QMAIAIAAACkAwAgFAAA0AMAIAW4AQEAzQIAIb4BQADPAgAh1AEBANQCACHVAUAAzwIAIdYBQAD9AgAhBgUAAJIDACC4AQEAzQIAIb4BQADPAgAh1AEBANQCACHVAUAAzwIAIdYBQAD9AgAhBgUAAJQDACC4AQEAAAABvgFAAAAAAdQBAQAAAAHVAUAAAAAB1gFAAAAAAQcGAACqAwAgBwAAqQMAILgBAQAAAAG5AQEAAAABvgFAAAAAAcgBIAAAAAHYAQAAANgBAgIAAAAFACAbAADeAwAgAwAAAAUAIBsAAN4DACAcAADdAwAgARQAALAEADANBAAAwwIAIAYAAK0CACAHAAC4AgAgpwEAAMYCADCoAQAAAwAQqQEAAMYCADC4AQEAAAABuQEBAI8CACG6AQEAjwIAIb4BQACRAgAhyAEgAKoCACHYAQAAxwLYASLkAQAAxQIAIAIAAAAFACAUAADdAwAgAgAAANsDACAUAADcAwAgCacBAADaAwAwqAEAANsDABCpAQAA2gMAMLgBAQCPAgAhuQEBAI8CACG6AQEAjwIAIb4BQACRAgAhyAEgAKoCACHYAQAAxwLYASIJpwEAANoDADCoAQAA2wMAEKkBAADaAwAwuAEBAI8CACG5AQEAjwIAIboBAQCPAgAhvgFAAJECACHIASAAqgIAIdgBAADHAtgBIgW4AQEAzQIAIbkBAQDNAgAhvgFAAM8CACHIASAA6QIAIdgBAACYA9gBIgcGAACbAwAgBwAAmgMAILgBAQDNAgAhuQEBAM0CACG-AUAAzwIAIcgBIADpAgAh2AEAAJgD2AEiBwYAAKoDACAHAACpAwAguAEBAAAAAbkBAQAAAAG-AUAAAAAByAEgAAAAAdgBAAAA2AECBBsAANMDADDnAQAA1AMAMOkBAADWAwAg7QEAANcDADAEGwAAygMAMOcBAADLAwAw6QEAAM0DACDtAQAAoAMAMAQbAAC-AwAw5wEAAL8DADDpAQAAwQMAIO0BAADCAwAwBBsAALIDADDnAQAAswMAMOkBAAC1AwAg7QEAALYDADAAAAAAAAAACxsAAJYEADAcAACaBAAw5wEAAJcEADDoAQAAmAQAMOkBAACZBAAg6gEAANcDADDrAQAA1wMAMOwBAADXAwAw7QEAANcDADDuAQAAmwQAMO8BAADaAwAwCxsAAI0EADAcAACRBAAw5wEAAI4EADDoAQAAjwQAMOkBAACQBAAg6gEAAMIDADDrAQAAwgMAMOwBAADCAwAw7QEAAMIDADDuAQAAkgQAMO8BAADFAwAwCxsAAIEEADAcAACGBAAw5wEAAIIEADDoAQAAgwQAMOkBAACEBAAg6gEAAIUEADDrAQAAhQQAMOwBAACFBAAw7QEAAIUEADDuAQAAhwQAMO8BAACIBAAwCxsAAPgDADAcAAD8AwAw5wEAAPkDADDoAQAA-gMAMOkBAAD7AwAg6gEAAPACADDrAQAA8AIAMOwBAADwAgAw7QEAAPACADDuAQAA_QMAMO8BAADzAgAwCxsAAO8DADAcAADzAwAw5wEAAPADADDoAQAA8QMAMOkBAADyAwAg6gEAALYDADDrAQAAtgMAMOwBAAC2AwAw7QEAALYDADDuAQAA9AMAMO8BAAC5AwAwBwQAANgCACC4AQEAAAABugEBAAAAAbsBAQAAAAG8AQEAAAABvQEBAAAAAb4BQAAAAAECAAAAHAAgGwAA9wMAIAMAAAAcACAbAAD3AwAgHAAA9gMAIAEUAACvBAAwAgAAABwAIBQAAPYDACACAAAAugMAIBQAAPUDACAGuAEBAM0CACG6AQEA1AIAIbsBAQDNAgAhvAEBAM0CACG9AQEA1AIAIb4BQADPAgAhBwQAANYCACC4AQEAzQIAIboBAQDUAgAhuwEBAM0CACG8AQEAzQIAIb0BAQDUAgAhvgFAAM8CACEHBAAA2AIAILgBAQAAAAG6AQEAAAABuwEBAAAAAbwBAQAAAAG9AQEAAAABvgFAAAAAAQoIAADiAgAgCwAA4wIAILgBAQAAAAG-AUAAAAABvwEBAAAAAcABAQAAAAHBAQEAAAABwgECAAAAAcMBQAAAAAHEAUAAAAABAgAAABUAIBsAAIAEACADAAAAFQAgGwAAgAQAIBwAAP8DACABFAAArgQAMAIAAAAVACAUAAD_AwAgAgAAAPQCACAUAAD-AwAgCLgBAQDNAgAhvgFAAM8CACG_AQEAzQIAIcABAQDNAgAhwQEBAM0CACHCAQIAzgIAIcMBQADPAgAhxAFAAM8CACEKCAAA3wIAIAsAAOACACC4AQEAzQIAIb4BQADPAgAhvwEBAM0CACHAAQEAzQIAIcEBAQDNAgAhwgECAM4CACHDAUAAzwIAIcQBQADPAgAhCggAAOICACALAADjAgAguAEBAAAAAb4BQAAAAAG_AQEAAAABwAEBAAAAAcEBAQAAAAHCAQIAAAABwwFAAAAAAcQBQAAAAAEICQAA-QIAILgBAQAAAAG-AUAAAAABwgECAAAAAcUBAQAAAAHGAQEAAAABxwECAAAAAcgBIAAAAAECAAAAKAAgGwAAjAQAIAMAAAAoACAbAACMBAAgHAAAiwQAIAEUAACtBAAwDwcAALgCACAJAAC0AgAgpwEAALcCADCoAQAAJgAQqQEAALcCADC4AQEAAAABuQEBAI8CACG-AUAAkQIAIcIBAgCQAgAhxQEBAI8CACHGAQEAsgIAIccBAgCQAgAhyAEgAKoCACHiAQAAtQIAIOMBAAC2AgAgAgAAACgAIBQAAIsEACACAAAAiQQAIBQAAIoEACALpwEAAIgEADCoAQAAiQQAEKkBAACIBAAwuAEBAI8CACG5AQEAjwIAIb4BQACRAgAhwgECAJACACHFAQEAjwIAIcYBAQCyAgAhxwECAJACACHIASAAqgIAIQunAQAAiAQAMKgBAACJBAAQqQEAAIgEADC4AQEAjwIAIbkBAQCPAgAhvgFAAJECACHCAQIAkAIAIcUBAQCPAgAhxgEBALICACHHAQIAkAIAIcgBIACqAgAhB7gBAQDNAgAhvgFAAM8CACHCAQIAzgIAIcUBAQDNAgAhxgEBANQCACHHAQIAzgIAIcgBIADpAgAhCAkAAOsCACC4AQEAzQIAIb4BQADPAgAhwgECAM4CACHFAQEAzQIAIcYBAQDUAgAhxwECAM4CACHIASAA6QIAIQgJAAD5AgAguAEBAAAAAb4BQAAAAAHCAQIAAAABxQEBAAAAAcYBAQAAAAHHAQIAAAAByAEgAAAAARAEAACMAwAgCQAAjQMAILgBAQAAAAG6AQEAAAABvgFAAAAAAcUBAQAAAAHJAQEAAAABygEBAAAAAcsBAQAAAAHMAUAAAAABzQEBAAAAAc4BAQAAAAHPAQEAAAAB0QEAAADRAQLSAUAAAAAB0wFAAAAAAQIAAAAPACAbAACVBAAgAwAAAA8AIBsAAJUEACAcAACUBAAgARQAAKwEADACAAAADwAgFAAAlAQAIAIAAADGAwAgFAAAkwQAIA64AQEAzQIAIboBAQDUAgAhvgFAAM8CACHFAQEAzQIAIckBAQDUAgAhygEBANQCACHLAQEA1AIAIcwBQAD9AgAhzQEBANQCACHOAQEA1AIAIc8BAQDUAgAh0QEAAP4C0QEi0gFAAM8CACHTAUAAzwIAIRAEAACAAwAgCQAAgQMAILgBAQDNAgAhugEBANQCACG-AUAAzwIAIcUBAQDNAgAhyQEBANQCACHKAQEA1AIAIcsBAQDUAgAhzAFAAP0CACHNAQEA1AIAIc4BAQDUAgAhzwEBANQCACHRAQAA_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_QIAIQoGAACvAwAgDAAAsAMAIA0AALEDACC4AQEAzQIAIb4BQADPAgAhxQEBAM0CACHJAQEAzQIAIdkBAQDNAgAh2gEgAOkCACHbAUAA_QIAIQgEAACoAwAgBwAAqQMAILgBAQAAAAG5AQEAAAABugEBAAAAAb4BQAAAAAHIASAAAAAB2AEAAADYAQICAAAABQAgGwAAvwQAIAoDAADfAwAgDAAA4QMAIA0AAOIDACC4AQEAAAABvgFAAAAAAcUBAQAAAAHJAQEAAAAB2QEBAAAAAdoBIAAAAAHbAUAAAAABAgAAAEgAIBsAAMEEACADAAAAAwAgGwAAvwQAIBwAAMUEACAKAAAAAwAgBAAAmQMAIAcAAJoDACAUAADFBAAguAEBAM0CACG5AQEAzQIAIboBAQDNAgAhvgFAAM8CACHIASAA6QIAIdgBAACYA9gBIggEAACZAwAgBwAAmgMAILgBAQDNAgAhuQEBAM0CACG6AQEAzQIAIb4BQADPAgAhyAEgAOkCACHYAQAAmAPYASIDAAAAEQAgGwAAwQQAIBwAAMgEACAMAAAAEQAgAwAArgMAIAwAALADACANAACxAwAgFAAAyAQAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIckBAQDNAgAh2QEBAM0CACHaASAA6QIAIdsBQAD9AgAhCgMAAK4DACAMAACwAwAgDQAAsQMAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIckBAQDNAgAh2QEBAM0CACHaASAA6QIAIdsBQAD9AgAhCgMAAN8DACAGAADgAwAgDQAA4gMAILgBAQAAAAG-AUAAAAABxQEBAAAAAckBAQAAAAHZAQEAAAAB2gEgAAAAAdsBQAAAAAECAAAASAAgGwAAyQQAIAwDAACfBAAgCQAAogQAIA0AAKMEACAOAAChBAAguAEBAAAAAb4BQAAAAAHFAQEAAAABygEBAAAAAc0BAQAAAAHfAQEAAAAB4AEBAAAAAeEBAQAAAAECAAAAAQAgGwAAywQAIAe4AQEAAAABvgFAAAAAAcABAQAAAAHBAQEAAAABwgECAAAAAcMBQAAAAAHEAUAAAAABAwAAABEAIBsAAMkEACAcAADQBAAgDAAAABEAIAMAAK4DACAGAACvAwAgDQAAsQMAIBQAANAEACC4AQEAzQIAIb4BQADPAgAhxQEBAM0CACHJAQEAzQIAIdkBAQDNAgAh2gEgAOkCACHbAUAA_QIAIQoDAACuAwAgBgAArwMAIA0AALEDACC4AQEAzQIAIb4BQADPAgAhxQEBAM0CACHJAQEAzQIAIdkBAQDNAgAh2gEgAOkCACHbAUAA_QIAIQMAAAAyACAbAADLBAAgHAAA0wQAIA4AAAAyACADAADqAwAgCQAA7QMAIA0AAO4DACAOAADsAwAgFAAA0wQAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIcoBAQDUAgAhzQEBANQCACHfAQEA1AIAIeABAQDNAgAh4QEBAM0CACEMAwAA6gMAIAkAAO0DACANAADuAwAgDgAA7AMAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIcoBAQDUAgAhzQEBANQCACHfAQEA1AIAIeABAQDNAgAh4QEBAM0CACEMAwAAnwQAIAkAAKIEACAMAACgBAAgDQAAowQAILgBAQAAAAG-AUAAAAABxQEBAAAAAcoBAQAAAAHNAQEAAAAB3wEBAAAAAeABAQAAAAHhAQEAAAABAgAAAAEAIBsAANQEACAHuAEBAAAAAb4BQAAAAAG_AQEAAAABwQEBAAAAAcIBAgAAAAHDAUAAAAABxAFAAAAAAQMAAAAyACAbAADUBAAgHAAA2QQAIA4AAAAyACADAADqAwAgCQAA7QMAIAwAAOsDACANAADuAwAgFAAA2QQAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIcoBAQDUAgAhzQEBANQCACHfAQEA1AIAIeABAQDNAgAh4QEBAM0CACEMAwAA6gMAIAkAAO0DACAMAADrAwAgDQAA7gMAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIcoBAQDUAgAhzQEBANQCACHfAQEA1AIAIeABAQDNAgAh4QEBAM0CACEJBwAA-AIAILgBAQAAAAG5AQEAAAABvgFAAAAAAcIBAgAAAAHFAQEAAAABxgEBAAAAAccBAgAAAAHIASAAAAABAgAAACgAIBsAANoEACARBAAAjAMAIAcAAIsDACC4AQEAAAABuQEBAAAAAboBAQAAAAG-AUAAAAABxQEBAAAAAckBAQAAAAHKAQEAAAABywEBAAAAAcwBQAAAAAHNAQEAAAABzgEBAAAAAc8BAQAAAAHRAQAAANEBAtIBQAAAAAHTAUAAAAABAgAAAA8AIBsAANwEACAMAwAAnwQAIAwAAKAEACANAACjBAAgDgAAoQQAILgBAQAAAAG-AUAAAAABxQEBAAAAAcoBAQAAAAHNAQEAAAAB3wEBAAAAAeABAQAAAAHhAQEAAAABAgAAAAEAIBsAAN4EACADAAAAJgAgGwAA2gQAIBwAAOIEACALAAAAJgAgBwAA6gIAIBQAAOIEACC4AQEAzQIAIbkBAQDNAgAhvgFAAM8CACHCAQIAzgIAIcUBAQDNAgAhxgEBANQCACHHAQIAzgIAIcgBIADpAgAhCQcAAOoCACC4AQEAzQIAIbkBAQDNAgAhvgFAAM8CACHCAQIAzgIAIcUBAQDNAgAhxgEBANQCACHHAQIAzgIAIcgBIADpAgAhAwAAAA0AIBsAANwEACAcAADlBAAgEwAAAA0AIAQAAIADACAHAAD_AgAgFAAA5QQAILgBAQDNAgAhuQEBAM0CACG6AQEA1AIAIb4BQADPAgAhxQEBAM0CACHJAQEA1AIAIcoBAQDUAgAhywEBANQCACHMAUAA_QIAIc0BAQDUAgAhzgEBANQCACHPAQEA1AIAIdEBAAD-AtEBItIBQADPAgAh0wFAAM8CACERBAAAgAMAIAcAAP8CACC4AQEAzQIAIbkBAQDNAgAhugEBANQCACG-AUAAzwIAIcUBAQDNAgAhyQEBANQCACHKAQEA1AIAIcsBAQDUAgAhzAFAAP0CACHNAQEA1AIAIc4BAQDUAgAhzwEBANQCACHRAQAA_gLRASLSAUAAzwIAIdMBQADPAgAhAwAAADIAIBsAAN4EACAcAADoBAAgDgAAADIAIAMAAOoDACAMAADrAwAgDQAA7gMAIA4AAOwDACAUAADoBAAguAEBAM0CACG-AUAAzwIAIcUBAQDNAgAhygEBANQCACHNAQEA1AIAId8BAQDUAgAh4AEBAM0CACHhAQEAzQIAIQwDAADqAwAgDAAA6wMAIA0AAO4DACAOAADsAwAguAEBAM0CACG-AUAAzwIAIcUBAQDNAgAhygEBANQCACHNAQEA1AIAId8BAQDUAgAh4AEBAM0CACHhAQEAzQIAIQoDAADfAwAgBgAA4AMAIAwAAOEDACC4AQEAAAABvgFAAAAAAcUBAQAAAAHJAQEAAAAB2QEBAAAAAdoBIAAAAAHbAUAAAAABAgAAAEgAIBsAAOkEACAMAwAAnwQAIAkAAKIEACAMAACgBAAgDgAAoQQAILgBAQAAAAG-AUAAAAABxQEBAAAAAcoBAQAAAAHNAQEAAAAB3wEBAAAAAeABAQAAAAHhAQEAAAABAgAAAAEAIBsAAOsEACADAAAAEQAgGwAA6QQAIBwAAO8EACAMAAAAEQAgAwAArgMAIAYAAK8DACAMAACwAwAgFAAA7wQAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIckBAQDNAgAh2QEBAM0CACHaASAA6QIAIdsBQAD9AgAhCgMAAK4DACAGAACvAwAgDAAAsAMAILgBAQDNAgAhvgFAAM8CACHFAQEAzQIAIckBAQDNAgAh2QEBAM0CACHaASAA6QIAIdsBQAD9AgAhAwAAADIAIBsAAOsEACAcAADyBAAgDgAAADIAIAMAAOoDACAJAADtAwAgDAAA6wMAIA4AAOwDACAUAADyBAAguAEBAM0CACG-AUAAzwIAIcUBAQDNAgAhygEBANQCACHNAQEA1AIAId8BAQDUAgAh4AEBAM0CACHhAQEAzQIAIQwDAADqAwAgCQAA7QMAIAwAAOsDACAOAADsAwAguAEBAM0CACG-AUAAzwIAIcUBAQDNAgAhygEBANQCACHNAQEA1AIAId8BAQDUAgAh4AEBAM0CACHhAQEAzQIAIQYDBgIJKgYKAA0MJQUNKwoOKQcEBAADBiMEBwABCgAMBQMHAgYLBAoACwwQBQ0dCgIEAAMFDAIEBBIDBwABCRYGCgAJAwcAAQgABQsABwMHAAEJFwYKAAgBCRgAAQkZAAIEHgMHAAEEAx8ABiAADCEADSIAAQYkAAUDLAAJLwAMLQANMAAOLgAAAAADCgASIQATIgAUAAAAAwoAEiEAEyIAFAAAAwoAGSEAGiIAGwAAAAMKABkhABoiABsCBAADBwABAgQAAwcAAQMKACAhACEiACIAAAADCgAgIQAhIgAiAgQAAwWAAQICBAADBYYBAgMKACchACgiACkAAAADCgAnIQAoIgApAgSYAQMHAAECBJ4BAwcAAQMKAC4hAC8iADAAAAADCgAuIQAvIgAwAQcAAQEHAAEFCgA1IQA4IgA5cwA2dAA3AAAAAAAFCgA1IQA4IgA5cwA2dAA3AwcAAQgABQsABwMHAAEIAAULAAcFCgA-IQBBIgBCcwA_dABAAAAAAAAFCgA-IQBBIgBCcwA_dABAAgTcAQMHAAECBOIBAwcAAQMKAEchAEgiAEkAAAADCgBHIQBIIgBJAAAABQoATyEAUiIAU3MAUHQAUQAAAAAABQoATyEAUiIAU3MAUHQAUQ8CARAxARE0ARI1ARM2ARU4ARY6Dhc7Dxg9ARk_DhpAEB1BAR5CAR9DDiNGESRHFSVJAyZKAydMAyhNAylOAypQAytSDixTFi1VAy5XDi9YFzBZAzFaAzJbDjNeGDRfHDVgAjZhAjdiAjhjAjlkAjpmAjtoDjxpHT1rAj5tDj9uHkBvAkFwAkJxDkN0H0R1I0V2BEZ3BEd4BEh5BEl6BEp8BEt-Dkx_JE2CAQROhAEOT4UBJVCHAQRRiAEEUokBDlOMASZUjQEqVY4BBVaPAQVXkAEFWJEBBVmSAQValAEFW5YBDlyXAStdmgEFXpwBDl-dASxgnwEFYaABBWKhAQ5jpAEtZKUBMWWmAQdmpwEHZ6gBB2ipAQdpqgEHaqwBB2uuAQ5srwEybbEBB26zAQ5vtAEzcLUBB3G2AQdytwEOdboBNHa7ATp3vAEGeL0BBnm-AQZ6vwEGe8ABBnzCAQZ9xAEOfsUBO3_HAQaAAckBDoEBygE8ggHLAQaDAcwBBoQBzQEOhQHQAT2GAdEBQ4cB0gEKiAHTAQqJAdQBCooB1QEKiwHWAQqMAdgBCo0B2gEOjgHbAUSPAd4BCpAB4AEOkQHhAUWSAeMBCpMB5AEKlAHlAQ6VAegBRpYB6QFKlwHrAUuYAewBS5kB7wFLmgHwAUubAfEBS5wB8wFLnQH1AQ6eAfYBTJ8B-AFLoAH6AQ6hAfsBTaIB_AFLowH9AUukAf4BDqUBgQJOpgGCAlQ"
};
async function decodeBase64AsWasm(wasmBase64) {
  const { Buffer: Buffer2 } = await import("node:buffer");
  const wasmArray = Buffer2.from(wasmBase64, "base64");
  return new WebAssembly.Module(wasmArray);
}
config.compilerWasm = {
  getRuntime: async () => await import("@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs"),
  getQueryCompilerWasmModule: async () => {
    const { wasm } = await import("@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs");
    return await decodeBase64AsWasm(wasm);
  },
  importName: "./query_compiler_fast_bg.js"
};
function getPrismaClientClass() {
  return runtime.getPrismaClient(config);
}

// server/generated/prisma/internal/prismaNamespace.ts
import * as runtime2 from "@prisma/client/runtime/client";
var getExtensionContext = runtime2.Extensions.getExtensionContext;
var NullTypes2 = {
  DbNull: runtime2.NullTypes.DbNull,
  JsonNull: runtime2.NullTypes.JsonNull,
  AnyNull: runtime2.NullTypes.AnyNull
};
var TransactionIsolationLevel = runtime2.makeStrictEnum({
  ReadUncommitted: "ReadUncommitted",
  ReadCommitted: "ReadCommitted",
  RepeatableRead: "RepeatableRead",
  Serializable: "Serializable"
});
var defineExtension = runtime2.Extensions.defineExtension;

// server/generated/prisma/client.ts
globalThis["__dirname"] = path.dirname(fileURLToPath(import.meta.url));
var PrismaClient = getPrismaClientClass();

// server/db.ts
var store = globalThis;
var db = store.leisureDb ??= new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL })
});

// server/auth/session.ts
var COOKIE = "leisure_session";
var MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters.");
  return new TextEncoder().encode(value);
}
var cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${process.env.APP_URL?.startsWith("https:") ? "; Secure" : ""}`;
var clearedCookie = () => cookie("", 0);
async function startSession(userId, membershipId) {
  const row = await db.authSession.create({
    data: { userId, activeMembershipId: membershipId, expiresAt: new Date(Date.now() + MAX_AGE_SECONDS * 1e3) }
  });
  const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setJti(row.id).setIssuer("leisure-crm").setExpirationTime(`${MAX_AGE_SECONDS}s`).sign(secret());
  return cookie(token, MAX_AGE_SECONDS);
}
async function getSession(req) {
  const token = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  if (!token) return null;
  const key = secret();
  const claims = await jwtVerify(token, key, { issuer: "leisure-crm", algorithms: ["HS256"] }).catch(() => null);
  if (!claims?.payload.jti) return null;
  const row = await db.authSession.findUnique({
    where: { id: claims.payload.jti },
    include: { user: true, activeMembership: { include: { company: true } } }
  });
  if (!row || row.revokedAt || row.expiresAt <= /* @__PURE__ */ new Date() || row.userId !== claims.payload.sub) return null;
  const membership = row.activeMembership;
  if (!membership || !membership.isActive || membership.userId !== row.userId) return null;
  return {
    sessionId: row.id,
    userId: row.userId,
    name: row.user.name,
    email: row.user.email,
    mustChangePassword: row.user.mustChangePassword,
    membershipId: membership.id,
    companyId: membership.companyId,
    companyName: membership.company.name,
    currency: membership.company.currency,
    timezone: membership.company.timezone,
    role: membership.role
  };
}

// server/errors.ts
import { ZodError } from "zod";
var ApiError = class extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
  status;
  code;
};
var isUniqueViolation = (error) => error?.code === "P2002";
function toErrorResponse(error) {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    return Response.json({ error: issue?.message ?? "Please check the form", field: issue?.path.join(".") }, { status: 400 });
  }
  if (error instanceof ApiError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error("[api]", error);
  return Response.json({ error: "Something went wrong" }, { status: 500 });
}

// server/auth/rate-limit.ts
import { createHash } from "node:crypto";
async function enforceRateLimit(identifier, limit, windowMs) {
  const key = createHash("sha256").update(identifier).digest("hex");
  const now = /* @__PURE__ */ new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const [row] = await db.$queryRaw`
    INSERT INTO "RateLimitBucket" AS b ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN b."resetAt" <= ${now} THEN 1 ELSE b."count" + 1 END,
      "resetAt" = CASE WHEN b."resetAt" <= ${now} THEN ${resetAt} ELSE b."resetAt" END
    RETURNING "count"`;
  if (!row || row.count > limit) throw new ApiError(429, "Too many attempts. Please try again later.");
}
function clientIp(req) {
  return req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}

// server/auth/service.ts
import { z as z2 } from "zod";

// server/auth/passwords.ts
import bcrypt from "bcryptjs";
import { z } from "zod";
var passwordSchema = z.string().min(8, "Password must be at least 8 characters").refine((v) => Buffer.byteLength(v) <= 72, "Password is too long").refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), "Password must contain a letter and a number");
var ownerPasswordSchema = passwordSchema.refine((v) => v.length >= 12, "The owner password must be at least 12 characters");
var hashPassword = (password) => bcrypt.hash(password, 12);
var dummy;
async function checkPassword(password, hash) {
  const ok = await bcrypt.compare(password, hash ?? await (dummy ??= hashPassword(crypto.randomUUID())));
  return ok && hash !== void 0;
}

// server/auth/service.ts
var emailSchema = z2.string().trim().toLowerCase().max(254).pipe(z2.email("Enter a valid email address"));
var loginInput = z2.object({ email: emailSchema, password: z2.string().min(1, "Enter your password").max(200) });
async function login(input) {
  const user = await db.user.findUnique({
    where: { email: input.email },
    include: { memberships: { where: { isActive: true }, orderBy: { createdAt: "asc" } } }
  });
  if (!await checkPassword(input.password, user?.passwordHash) || !user) {
    throw new ApiError(401, "Wrong email or password");
  }
  const membership = user.memberships[0];
  if (!membership) throw new ApiError(403, "This account is not active. Please contact the front desk.");
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: /* @__PURE__ */ new Date() } });
  return startSession(user.id, membership.id);
}
var changePasswordInput = z2.object({ currentPassword: z2.string().min(1).max(200), newPassword: z2.string() });
async function changePassword(session, input) {
  const newPassword = (session.role === "OWNER" ? ownerPasswordSchema : passwordSchema).parse(input.newPassword);
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (!await checkPassword(input.currentPassword, user.passwordHash)) {
    throw new ApiError(400, "Your current password is not correct");
  }
  if (newPassword === input.currentPassword) throw new ApiError(400, "Choose a password you haven't used here");
  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false }
    }),
    db.authSession.updateMany({
      where: { userId: user.id, revokedAt: null, id: { not: session.sessionId } },
      data: { revokedAt: /* @__PURE__ */ new Date() }
    })
  ]);
}

// server/modules/clients.ts
import { z as z4 } from "zod";

// server/modules/audit.ts
var audit = (tx, session, action, entityId, detail) => tx.auditLog.create({ data: { companyId: session.companyId, userId: session.userId, action, entityId, detail } });

// server/modules/dates.ts
import { z as z3 } from "zod";
var daySchema = z3.iso.date("Enter a valid date");
var toDate = (day) => /* @__PURE__ */ new Date(`${day}T00:00:00.000Z`);
var toDay = (date) => date.toISOString().slice(0, 10);
var todayIn = (timezone) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(/* @__PURE__ */ new Date());
function addDays(day, days) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}
function periodEnd(start, months) {
  const [y, m, d] = start.split("-").map(Number);
  const daysInTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  if (d > daysInTarget) return toDay(new Date(Date.UTC(y, m - 1 + months, daysInTarget)));
  return addDays(toDay(new Date(Date.UTC(y, m - 1 + months, d))), -1);
}

// server/modules/clients.ts
var EXPIRING_DAYS = 7;
var text = (max) => z4.string().trim().max(max).transform((v) => v || null).nullish();
var emptyToNull = (schema) => z4.preprocess((v) => v === "" ? null : v, schema.nullish());
var profileInput = z4.object({
  name: z4.string().trim().min(2, "Enter the client's name").max(120),
  email: emptyToNull(emailSchema),
  phone: text(30),
  gender: emptyToNull(z4.enum(["Male", "Female", "Other"])),
  dateOfBirth: emptyToNull(daySchema),
  address: text(300),
  emergencyContact: text(120),
  notes: text(2e3),
  joinedOn: emptyToNull(daySchema)
});
var subscriptionInput = z4.object({ planId: z4.string().min(1, "Choose a plan"), startDate: emptyToNull(daySchema) });
var createClientInput = profileInput.extend({
  /** Creates a login with this password; the client must change it at first sign-in. */
  password: passwordSchema.optional(),
  subscription: subscriptionInput.optional()
});
var updateClientInput = profileInput.extend({ status: z4.enum(["ACTIVE", "INACTIVE"]) });
var clientLoginInput = z4.object({ password: passwordSchema });
function membershipOf(subscriptions, today) {
  const periods = subscriptions.map((s) => ({ planName: s.planName, start: toDay(s.startDate), end: toDay(s.endDate) })).sort((a, b) => a.start.localeCompare(b.start));
  if (!periods.length) return { state: "NONE", planName: null, startDate: null, endDate: null };
  const index = periods.findIndex((p) => p.start <= today && today <= p.end);
  if (index >= 0) {
    let end = periods[index].end;
    for (const next of periods.slice(index + 1)) {
      if (next.start !== addDays(end, 1)) break;
      end = next.end;
    }
    const state = end < addDays(today, EXPIRING_DAYS) ? "EXPIRING" : "ACTIVE";
    return { state, planName: periods[index].planName, startDate: periods[index].start, endDate: end };
  }
  const upcoming = periods.find((p) => p.start > today);
  const shown = upcoming ?? periods[periods.length - 1];
  return { state: upcoming ? "UPCOMING" : "EXPIRED", planName: shown.planName, startDate: shown.start, endDate: shown.end };
}
var include = { subscriptions: { orderBy: { startDate: "desc" } }, user: { select: { lastLoginAt: true } } };
var summary = (client, today) => ({
  id: client.id,
  name: client.name,
  email: client.email,
  phone: client.phone,
  status: client.status,
  joinedOn: toDay(client.joinedOn),
  hasLogin: client.userId !== null,
  lastLoginAt: client.user?.lastLoginAt ?? null,
  membership: membershipOf(client.subscriptions, today)
});
var history = (client) => client.subscriptions.map((s) => ({
  id: s.id,
  planName: s.planName,
  price: s.price,
  startDate: toDay(s.startDate),
  endDate: toDay(s.endDate)
}));
async function listClients(session) {
  const clients = await db.client.findMany({ where: { companyId: session.companyId }, include, orderBy: { createdAt: "desc" } });
  const today = todayIn(session.timezone);
  return clients.map((c) => summary(c, today));
}
async function getClient(session, id) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include });
  if (!client) throw new ApiError(404, "Client not found");
  return {
    ...summary(client, todayIn(session.timezone)),
    gender: client.gender,
    dateOfBirth: client.dateOfBirth && toDay(client.dateOfBirth),
    address: client.address,
    emergencyContact: client.emergencyContact,
    notes: client.notes,
    subscriptions: history(client)
  };
}
async function getOwnProfile(session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, include });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  const { name, email, phone, joinedOn, membership } = summary(client, todayIn(session.timezone));
  const { phone: orgPhone, address: orgAddress } = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  return { name, email, phone, joinedOn, membership, subscriptions: history(client), organization: { phone: orgPhone, address: orgAddress } };
}
async function getDashboard(session) {
  const clients = await listClients(session);
  const active = clients.filter((c) => c.status === "ACTIVE");
  const inState = (...states) => active.filter((c) => states.includes(c.membership.state));
  const byEnd = (a, b) => (a.membership.endDate ?? "").localeCompare(b.membership.endDate ?? "");
  const month = todayIn(session.timezone).slice(0, 7);
  return {
    counts: {
      clients: active.length,
      running: inState("ACTIVE", "EXPIRING").length,
      expiring: inState("EXPIRING").length,
      expired: inState("EXPIRED").length,
      newThisMonth: clients.filter((c) => c.joinedOn.startsWith(month)).length
    },
    expiring: inState("EXPIRING").sort(byEnd).slice(0, 8),
    expired: inState("EXPIRED").sort(byEnd).reverse().slice(0, 8),
    recent: clients.slice(0, 6)
  };
}
async function attachLogin(tx, session, client, passwordHash) {
  if (!client.email) throw new ApiError(400, "Add an email address first: the client signs in with it");
  const existing = await tx.user.findUnique({ where: { email: client.email }, include: { memberships: true } });
  if (existing?.memberships.some((m) => m.role === "OWNER" || m.companyId === session.companyId)) {
    throw new ApiError(409, "This email is already used by another login");
  }
  const user = existing ?? await tx.user.create({ data: { name: client.name, email: client.email, passwordHash, mustChangePassword: true } });
  await tx.organizationMember.create({ data: { userId: user.id, companyId: session.companyId, role: "CLIENT" } });
  await tx.client.update({ where: { id: client.id }, data: { userId: user.id } });
  await audit(tx, session, "client.login.create", client.id, client.email);
  return existing ? "linked" : "created";
}
async function setClientLogin(session, id, password) {
  const passwordHash = await hashPassword(password);
  return db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
    if (!client.userId) return { login: await attachLogin(tx, session, client, passwordHash) };
    await tx.user.update({ where: { id: client.userId }, data: { passwordHash, mustChangePassword: true } });
    await tx.authSession.updateMany({ where: { userId: client.userId, revokedAt: null }, data: { revokedAt: /* @__PURE__ */ new Date() } });
    await audit(tx, session, "client.password.reset", client.id);
    return { login: "reset" };
  }).catch(emailTaken);
}
var emailTaken = (error) => {
  if (isUniqueViolation(error)) throw new ApiError(409, "This email is already used by another login");
  throw error;
};
async function addPeriod(tx, session, clientId, input) {
  await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;
  const plan = await tx.membershipPlan.findFirst({ where: { id: input.planId, companyId: session.companyId, isActive: true } });
  if (!plan) throw new ApiError(400, "Choose an active plan");
  const last = await tx.subscription.findFirst({ where: { clientId }, orderBy: { endDate: "desc" } });
  const today = todayIn(session.timezone);
  const afterLast = last ? addDays(toDay(last.endDate), 1) : today;
  const start = input.startDate ?? (afterLast > today ? afterLast : today);
  const end = periodEnd(start, plan.durationMonths);
  const overlap = await tx.subscription.findFirst({
    where: { clientId, startDate: { lte: toDate(end) }, endDate: { gte: toDate(start) } }
  });
  if (overlap) {
    throw new ApiError(409, `This overlaps a membership running ${toDay(overlap.startDate)} to ${toDay(overlap.endDate)}`);
  }
  await tx.subscription.create({
    data: {
      companyId: session.companyId,
      clientId,
      planId: plan.id,
      planName: plan.name,
      price: plan.price,
      startDate: toDate(start),
      endDate: toDate(end)
    }
  });
  await audit(tx, session, "client.membership.add", clientId, `${plan.name}, ${start} to ${end}`);
}
var profileData = ({ dateOfBirth, joinedOn, ...rest }) => ({
  ...rest,
  dateOfBirth: dateOfBirth ? toDate(dateOfBirth) : null,
  ...joinedOn ? { joinedOn: toDate(joinedOn) } : {}
});
async function createClient(session, input) {
  const { password, subscription, ...profile } = input;
  const passwordHash = password ? await hashPassword(password) : null;
  return db.$transaction(async (tx) => {
    const client = await tx.client.create({
      data: { joinedOn: toDate(todayIn(session.timezone)), ...profileData(profile), companyId: session.companyId }
    });
    await audit(tx, session, "client.create", client.id, client.name);
    const login2 = passwordHash ? await attachLogin(tx, session, client, passwordHash) : null;
    if (subscription) await addPeriod(tx, session, client.id, subscription);
    return { id: client.id, login: login2 };
  }).catch(emailTaken);
}
async function updateClient(session, id, input) {
  const { status, ...profile } = input;
  await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.userId && !profile.email) throw new ApiError(400, "This client signs in with their email, so it can't be empty");
    await tx.client.update({ where: { id }, data: { ...profileData(profile), status } });
    if (client.userId) {
      await tx.user.update({ where: { id: client.userId }, data: { name: profile.name, email: profile.email } });
      await tx.client.updateMany({ where: { userId: client.userId }, data: { email: profile.email } });
      await tx.organizationMember.updateMany({
        where: { userId: client.userId, companyId: session.companyId },
        data: { isActive: status === "ACTIVE" }
      });
    }
    await audit(tx, session, status === client.status ? "client.update" : `client.${status.toLowerCase()}`, id, profile.name);
  }).catch(emailTaken);
}
async function deleteClient(session, id) {
  await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    await tx.client.delete({ where: { id } });
    if (client.userId) {
      await tx.organizationMember.deleteMany({ where: { userId: client.userId, companyId: session.companyId } });
      await tx.user.deleteMany({ where: { id: client.userId, memberships: { none: {} } } });
    }
    await audit(tx, session, "client.delete", id, client.name);
  });
}
async function addSubscription(session, id, input) {
  await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId } });
    if (!client) throw new ApiError(404, "Client not found");
    if (client.status !== "ACTIVE") throw new ApiError(409, "Reactivate this client first");
    await addPeriod(tx, session, id, input);
  });
}
async function deleteSubscription(session, clientId, id) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.subscription.deleteMany({ where: { id, clientId, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Membership not found");
    await audit(tx, session, "client.membership.delete", clientId);
  });
}

// server/modules/organizations.ts
import { z as z5 } from "zod";
var optionalText = (max) => z5.string().trim().max(max).transform((v) => v || null).nullish();
var organizationInput = z5.object({
  name: z5.string().trim().min(2, "Enter the organization's name").max(100),
  industry: optionalText(60),
  phone: optionalText(30),
  address: optionalText(300)
});
async function listOrganizations(session) {
  const rows = await db.organizationMember.findMany({
    where: { userId: session.userId, isActive: true },
    include: { company: true },
    orderBy: { createdAt: "asc" }
  });
  return rows.map((m) => ({
    membershipId: m.id,
    companyId: m.companyId,
    name: m.company.name,
    industry: m.company.industry,
    isActive: m.id === session.membershipId
  }));
}
var getOrganization = (session) => db.company.findUniqueOrThrow({
  where: { id: session.companyId },
  select: { id: true, name: true, industry: true, phone: true, address: true, currency: true }
});
async function createOrganization(session, input) {
  return db.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: { ...input, memberships: { create: { userId: session.userId, role: "OWNER" } } },
      include: { memberships: true }
    });
    await tx.authSession.update({
      where: { id: session.sessionId },
      data: { activeMembershipId: company.memberships[0].id }
    });
    await audit(tx, { ...session, companyId: company.id }, "organization.create", company.id, company.name);
    return { companyId: company.id };
  });
}
async function updateOrganization(session, input) {
  await db.$transaction([
    db.company.update({ where: { id: session.companyId }, data: input }),
    audit(db, session, "organization.update", session.companyId, input.name)
  ]);
}
var switchInput = z5.object({ membershipId: z5.string().min(1).max(100) });
async function switchOrganization(session, membershipId) {
  const membership = await db.organizationMember.findFirst({
    where: { id: membershipId, userId: session.userId, isActive: true }
  });
  if (!membership) throw new ApiError(403, "You don't have access to this organization");
  await db.authSession.update({ where: { id: session.sessionId }, data: { activeMembershipId: membership.id } });
  return { companyId: membership.companyId };
}

// server/modules/plans.ts
import { z as z6 } from "zod";
var planInput = z6.object({
  name: z6.string().trim().min(2, "Enter a plan name").max(80),
  description: z6.string().trim().max(300).transform((v) => v || null).nullish(),
  price: z6.number("Enter a price").int("Use a whole number").min(0).max(1e8),
  durationMonths: z6.number("Enter the duration").int().min(1, "At least 1 month").max(60, "At most 60 months"),
  isActive: z6.boolean().default(true)
});
var nameTaken = (error) => {
  if (isUniqueViolation(error)) throw new ApiError(409, "A plan with this name already exists");
  throw error;
};
var listPlans = (session) => db.membershipPlan.findMany({
  where: { companyId: session.companyId },
  select: { id: true, name: true, description: true, price: true, durationMonths: true, isActive: true, _count: { select: { subscriptions: true } } },
  orderBy: [{ isActive: "desc" }, { durationMonths: "asc" }, { price: "asc" }]
});
async function createPlan(session, input) {
  return db.$transaction(async (tx) => {
    const plan = await tx.membershipPlan.create({ data: { ...input, companyId: session.companyId } });
    await audit(tx, session, "plan.create", plan.id, plan.name);
    return { id: plan.id };
  }).catch(nameTaken);
}
async function updatePlan(session, id, input) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.membershipPlan.updateMany({ where: { id, companyId: session.companyId }, data: input });
    if (!count) throw new ApiError(404, "Plan not found");
    await audit(tx, session, "plan.update", id, input.name);
  }).catch(nameTaken);
}
async function deletePlan(session, id) {
  await db.$transaction(async (tx) => {
    const plan = await tx.membershipPlan.findFirst({
      where: { id, companyId: session.companyId },
      include: { _count: { select: { subscriptions: true } } }
    });
    if (!plan) throw new ApiError(404, "Plan not found");
    if (plan._count.subscriptions) throw new ApiError(409, "Clients have used this plan. Turn it off instead of deleting it.");
    await tx.membershipPlan.delete({ where: { id } });
    await audit(tx, session, "plan.delete", id, plan.name);
  });
}

// server/routes.ts
var withCookie = (cookie2) => Response.json({ ok: true }, { headers: { "Set-Cookie": cookie2 } });
var FIFTEEN_MINUTES = 15 * 60 * 1e3;
var routes = [
  // Account
  {
    method: "POST",
    pattern: "/auth/login",
    access: "public",
    handle: async ({ req, body }) => {
      const input = loginInput.parse(await body());
      await enforceRateLimit(`login:ip:${clientIp(req)}`, 50, FIFTEEN_MINUTES);
      await enforceRateLimit(`login:email:${input.email}`, 10, FIFTEEN_MINUTES);
      return withCookie(await login(input));
    }
  },
  {
    method: "POST",
    pattern: "/auth/logout",
    access: "any",
    handle: async ({ session }) => {
      await db.authSession.update({ where: { id: session.sessionId }, data: { revokedAt: /* @__PURE__ */ new Date() } });
      return withCookie(clearedCookie());
    }
  },
  {
    method: "GET",
    pattern: "/auth/me",
    access: "any",
    handle: async ({ session }) => {
      const { sessionId: _s, userId: _u, membershipId: _m, ...user } = session;
      return { user, organizations: await listOrganizations(session) };
    }
  },
  {
    method: "POST",
    pattern: "/auth/change-password",
    access: "any",
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return changePassword(session, changePasswordInput.parse(await body()));
    }
  },
  // Organizations
  { method: "POST", pattern: "/organizations/switch", access: "any", handle: async ({ session, body }) => switchOrganization(session, switchInput.parse(await body()).membershipId) },
  { method: "POST", pattern: "/organizations", access: "owner", handle: async ({ session, body }) => createOrganization(session, organizationInput.parse(await body())) },
  { method: "GET", pattern: "/organizations/current", access: "owner", handle: ({ session }) => getOrganization(session) },
  { method: "PUT", pattern: "/organizations/current", access: "owner", handle: async ({ session, body }) => updateOrganization(session, organizationInput.parse(await body())) },
  // Owner: the active organization
  { method: "GET", pattern: "/dashboard", access: "owner", handle: ({ session }) => getDashboard(session) },
  { method: "GET", pattern: "/clients", access: "owner", handle: ({ session }) => listClients(session) },
  { method: "POST", pattern: "/clients", access: "owner", handle: async ({ session, body }) => createClient(session, createClientInput.parse(await body())) },
  { method: "GET", pattern: "/clients/:id", access: "owner", handle: ({ session, params }) => getClient(session, params.id) },
  { method: "PUT", pattern: "/clients/:id", access: "owner", handle: async ({ session, params, body }) => updateClient(session, params.id, updateClientInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id", access: "owner", handle: ({ session, params }) => deleteClient(session, params.id) },
  { method: "POST", pattern: "/clients/:id/login", access: "owner", handle: async ({ session, params, body }) => setClientLogin(session, params.id, clientLoginInput.parse(await body()).password) },
  { method: "POST", pattern: "/clients/:id/subscriptions", access: "owner", handle: async ({ session, params, body }) => addSubscription(session, params.id, subscriptionInput.parse(await body())) },
  { method: "DELETE", pattern: "/clients/:id/subscriptions/:subscriptionId", access: "owner", handle: ({ session, params }) => deleteSubscription(session, params.id, params.subscriptionId) },
  { method: "GET", pattern: "/plans", access: "owner", handle: ({ session }) => listPlans(session) },
  { method: "POST", pattern: "/plans", access: "owner", handle: async ({ session, body }) => createPlan(session, planInput.parse(await body())) },
  { method: "PUT", pattern: "/plans/:id", access: "owner", handle: async ({ session, params, body }) => updatePlan(session, params.id, planInput.parse(await body())) },
  { method: "DELETE", pattern: "/plans/:id", access: "owner", handle: ({ session, params }) => deletePlan(session, params.id) },
  // Client: their own record only
  { method: "GET", pattern: "/my/membership", access: "client", handle: ({ session }) => getOwnProfile(session) }
];

// server/router.ts
var PREFIX = "/api/v1";
var MAX_BODY_BYTES = 64 * 1024;
var PASSWORD_CHANGE_ALLOWED = /* @__PURE__ */ new Set(["/auth/me", "/auth/logout", "/auth/change-password"]);
var compiled = routes.map((route) => ({
  route,
  regex: new RegExp(`^${PREFIX}${route.pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`)
}));
function assertSameOrigin(req) {
  if (req.method === "GET") return;
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new Error("APP_URL must be configured.");
  if (req.headers.get("origin") !== new URL(appUrl).origin) throw new ApiError(403, "Request origin is not allowed");
}
async function readJson(req) {
  const text2 = await req.text();
  if (text2.length > MAX_BODY_BYTES) throw new ApiError(413, "That request is too large");
  try {
    return JSON.parse(text2);
  } catch {
    throw new ApiError(400, "Invalid request");
  }
}
async function dispatch(req) {
  try {
    const { pathname } = new URL(req.url);
    const matches = compiled.flatMap(({ route: route2, regex }) => {
      const hit = regex.exec(pathname);
      return hit ? [{ route: route2, params: { ...hit.groups } }] : [];
    });
    const found = matches.find((m) => m.route.method === req.method);
    if (!found) throw new ApiError(matches.length ? 405 : 404, matches.length ? "Method not allowed" : "Not found");
    assertSameOrigin(req);
    const { route, params } = found;
    const ctx = { req, params, body: () => readJson(req) };
    let result;
    if (route.access === "public") {
      result = await route.handle(ctx);
    } else {
      const session = await getSession(req);
      if (!session) throw new ApiError(401, "Please sign in");
      if (session.mustChangePassword && !PASSWORD_CHANGE_ALLOWED.has(route.pattern)) {
        throw new ApiError(403, "Please change your password to continue", "PASSWORD_CHANGE_REQUIRED");
      }
      if (route.access !== "any" && session.role !== route.access.toUpperCase()) {
        throw new ApiError(403, "You don't have permission for this");
      }
      const expected = req.headers.get("x-company-id");
      if (expected && expected !== session.companyId) {
        throw new ApiError(409, "You switched organization in another tab", "ORGANIZATION_CHANGED");
      }
      result = await route.handle({ ...ctx, session });
    }
    return result instanceof Response ? result : Response.json(result ?? { ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

// server/node-adapter.ts
async function handler(req, res) {
  const url = new URL(req.url ?? "/", "http://internal");
  const routed = url.searchParams.get("__route");
  if (routed !== null) url.pathname = `/api/${routed}`;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      res.statusCode = 413;
      res.end();
      return;
    }
    chunks.push(chunk);
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== void 0) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }
  const response = await dispatch(
    new Request(url, { method: req.method, headers, body: chunks.length ? new Uint8Array(Buffer.concat(chunks)) : void 0 })
  );
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.setHeader("Cache-Control", "no-store");
  res.end(Buffer.from(await response.arrayBuffer()));
}
var config2 = { api: { bodyParser: false } };
export {
  config2 as config,
  handler as default
};
