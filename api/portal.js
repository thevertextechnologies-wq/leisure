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
  id           String   @id @default(cuid())
  name         String
  industry     String?
  phone        String?
  address      String?
  currency     String   @default("PKR")
  timezone     String   @default("Asia/Karachi")
  logoUrl      String?
  logoPublicId String?
  createdAt    DateTime @default(now())

  memberships   OrganizationMember[]
  clients       Client[]
  plans         MembershipPlan[]
  subscriptions Subscription[]
  files         ClientFile[]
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
  photoUrl         String?
  photoPublicId    String?
  status           ClientStatus @default(ACTIVE)
  joinedOn         DateTime     @db.Date
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  subscriptions Subscription[]
  files         ClientFile[]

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

/// A document kept for a client (ID copy, signed form). The file itself is private in Cloudinary.
model ClientFile {
  id        String   @id @default(cuid())
  companyId String
  company   Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)
  clientId  String
  client    Client   @relation(fields: [clientId, companyId], references: [id, companyId], onDelete: Cascade)
  name      String
  publicId  String   @unique
  bytes     Int
  createdAt DateTime @default(now())

  @@index([clientId, createdAt])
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
config.runtimeDataModel = JSON.parse('{"models":{"Company":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"name","kind":"scalar","type":"String"},{"name":"industry","kind":"scalar","type":"String"},{"name":"phone","kind":"scalar","type":"String"},{"name":"address","kind":"scalar","type":"String"},{"name":"currency","kind":"scalar","type":"String"},{"name":"timezone","kind":"scalar","type":"String"},{"name":"logoUrl","kind":"scalar","type":"String"},{"name":"logoPublicId","kind":"scalar","type":"String"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"memberships","kind":"object","type":"OrganizationMember","relationName":"CompanyToOrganizationMember"},{"name":"clients","kind":"object","type":"Client","relationName":"ClientToCompany"},{"name":"plans","kind":"object","type":"MembershipPlan","relationName":"CompanyToMembershipPlan"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"CompanyToSubscription"},{"name":"files","kind":"object","type":"ClientFile","relationName":"ClientFileToCompany"},{"name":"auditLogs","kind":"object","type":"AuditLog","relationName":"AuditLogToCompany"}],"dbName":null,"schema":null},"User":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"name","kind":"scalar","type":"String"},{"name":"email","kind":"scalar","type":"String"},{"name":"passwordHash","kind":"scalar","type":"String"},{"name":"mustChangePassword","kind":"scalar","type":"Boolean"},{"name":"lastLoginAt","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"memberships","kind":"object","type":"OrganizationMember","relationName":"OrganizationMemberToUser"},{"name":"sessions","kind":"object","type":"AuthSession","relationName":"AuthSessionToUser"},{"name":"clients","kind":"object","type":"Client","relationName":"ClientToUser"},{"name":"auditLogs","kind":"object","type":"AuditLog","relationName":"AuditLogToUser"}],"dbName":null,"schema":null},"OrganizationMember":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"OrganizationMemberToUser"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToOrganizationMember"},{"name":"role","kind":"enum","type":"Role"},{"name":"isActive","kind":"scalar","type":"Boolean"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"sessions","kind":"object","type":"AuthSession","relationName":"AuthSessionToOrganizationMember"}],"dbName":null,"schema":null},"AuthSession":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"AuthSessionToUser"},{"name":"activeMembershipId","kind":"scalar","type":"String"},{"name":"activeMembership","kind":"object","type":"OrganizationMember","relationName":"AuthSessionToOrganizationMember"},{"name":"expiresAt","kind":"scalar","type":"DateTime"},{"name":"revokedAt","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"Client":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"ClientToCompany"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"ClientToUser"},{"name":"name","kind":"scalar","type":"String"},{"name":"email","kind":"scalar","type":"String"},{"name":"phone","kind":"scalar","type":"String"},{"name":"gender","kind":"scalar","type":"String"},{"name":"dateOfBirth","kind":"scalar","type":"DateTime"},{"name":"address","kind":"scalar","type":"String"},{"name":"emergencyContact","kind":"scalar","type":"String"},{"name":"notes","kind":"scalar","type":"String"},{"name":"photoUrl","kind":"scalar","type":"String"},{"name":"photoPublicId","kind":"scalar","type":"String"},{"name":"status","kind":"enum","type":"ClientStatus"},{"name":"joinedOn","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"updatedAt","kind":"scalar","type":"DateTime"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"ClientToSubscription"},{"name":"files","kind":"object","type":"ClientFile","relationName":"ClientToClientFile"}],"dbName":null,"schema":null},"MembershipPlan":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToMembershipPlan"},{"name":"name","kind":"scalar","type":"String"},{"name":"description","kind":"scalar","type":"String"},{"name":"price","kind":"scalar","type":"Int"},{"name":"durationMonths","kind":"scalar","type":"Int"},{"name":"isActive","kind":"scalar","type":"Boolean"},{"name":"createdAt","kind":"scalar","type":"DateTime"},{"name":"subscriptions","kind":"object","type":"Subscription","relationName":"MembershipPlanToSubscription"}],"dbName":null,"schema":null},"Subscription":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"CompanyToSubscription"},{"name":"clientId","kind":"scalar","type":"String"},{"name":"client","kind":"object","type":"Client","relationName":"ClientToSubscription"},{"name":"planId","kind":"scalar","type":"String"},{"name":"plan","kind":"object","type":"MembershipPlan","relationName":"MembershipPlanToSubscription"},{"name":"planName","kind":"scalar","type":"String"},{"name":"price","kind":"scalar","type":"Int"},{"name":"startDate","kind":"scalar","type":"DateTime"},{"name":"endDate","kind":"scalar","type":"DateTime"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"ClientFile":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"ClientFileToCompany"},{"name":"clientId","kind":"scalar","type":"String"},{"name":"client","kind":"object","type":"Client","relationName":"ClientToClientFile"},{"name":"name","kind":"scalar","type":"String"},{"name":"publicId","kind":"scalar","type":"String"},{"name":"bytes","kind":"scalar","type":"Int"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"AuditLog":{"fields":[{"name":"id","kind":"scalar","type":"String"},{"name":"companyId","kind":"scalar","type":"String"},{"name":"company","kind":"object","type":"Company","relationName":"AuditLogToCompany"},{"name":"userId","kind":"scalar","type":"String"},{"name":"user","kind":"object","type":"User","relationName":"AuditLogToUser"},{"name":"action","kind":"scalar","type":"String"},{"name":"entityId","kind":"scalar","type":"String"},{"name":"detail","kind":"scalar","type":"String"},{"name":"createdAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null},"RateLimitBucket":{"fields":[{"name":"key","kind":"scalar","type":"String"},{"name":"count","kind":"scalar","type":"Int"},{"name":"resetAt","kind":"scalar","type":"DateTime"}],"dbName":null,"schema":null}},"enums":{},"types":{}}');
config.parameterizationSchema = {
  strings: JSON.parse('["where","orderBy","cursor","memberships","user","activeMembership","sessions","company","client","subscriptions","_count","plan","files","clients","auditLogs","plans","Company.findUnique","Company.findUniqueOrThrow","Company.findFirst","Company.findFirstOrThrow","Company.findMany","data","Company.createOne","Company.createMany","Company.createManyAndReturn","Company.updateOne","Company.updateMany","Company.updateManyAndReturn","create","update","Company.upsertOne","Company.deleteOne","Company.deleteMany","having","_min","_max","Company.groupBy","Company.aggregate","User.findUnique","User.findUniqueOrThrow","User.findFirst","User.findFirstOrThrow","User.findMany","User.createOne","User.createMany","User.createManyAndReturn","User.updateOne","User.updateMany","User.updateManyAndReturn","User.upsertOne","User.deleteOne","User.deleteMany","User.groupBy","User.aggregate","OrganizationMember.findUnique","OrganizationMember.findUniqueOrThrow","OrganizationMember.findFirst","OrganizationMember.findFirstOrThrow","OrganizationMember.findMany","OrganizationMember.createOne","OrganizationMember.createMany","OrganizationMember.createManyAndReturn","OrganizationMember.updateOne","OrganizationMember.updateMany","OrganizationMember.updateManyAndReturn","OrganizationMember.upsertOne","OrganizationMember.deleteOne","OrganizationMember.deleteMany","OrganizationMember.groupBy","OrganizationMember.aggregate","AuthSession.findUnique","AuthSession.findUniqueOrThrow","AuthSession.findFirst","AuthSession.findFirstOrThrow","AuthSession.findMany","AuthSession.createOne","AuthSession.createMany","AuthSession.createManyAndReturn","AuthSession.updateOne","AuthSession.updateMany","AuthSession.updateManyAndReturn","AuthSession.upsertOne","AuthSession.deleteOne","AuthSession.deleteMany","AuthSession.groupBy","AuthSession.aggregate","Client.findUnique","Client.findUniqueOrThrow","Client.findFirst","Client.findFirstOrThrow","Client.findMany","Client.createOne","Client.createMany","Client.createManyAndReturn","Client.updateOne","Client.updateMany","Client.updateManyAndReturn","Client.upsertOne","Client.deleteOne","Client.deleteMany","Client.groupBy","Client.aggregate","MembershipPlan.findUnique","MembershipPlan.findUniqueOrThrow","MembershipPlan.findFirst","MembershipPlan.findFirstOrThrow","MembershipPlan.findMany","MembershipPlan.createOne","MembershipPlan.createMany","MembershipPlan.createManyAndReturn","MembershipPlan.updateOne","MembershipPlan.updateMany","MembershipPlan.updateManyAndReturn","MembershipPlan.upsertOne","MembershipPlan.deleteOne","MembershipPlan.deleteMany","_avg","_sum","MembershipPlan.groupBy","MembershipPlan.aggregate","Subscription.findUnique","Subscription.findUniqueOrThrow","Subscription.findFirst","Subscription.findFirstOrThrow","Subscription.findMany","Subscription.createOne","Subscription.createMany","Subscription.createManyAndReturn","Subscription.updateOne","Subscription.updateMany","Subscription.updateManyAndReturn","Subscription.upsertOne","Subscription.deleteOne","Subscription.deleteMany","Subscription.groupBy","Subscription.aggregate","ClientFile.findUnique","ClientFile.findUniqueOrThrow","ClientFile.findFirst","ClientFile.findFirstOrThrow","ClientFile.findMany","ClientFile.createOne","ClientFile.createMany","ClientFile.createManyAndReturn","ClientFile.updateOne","ClientFile.updateMany","ClientFile.updateManyAndReturn","ClientFile.upsertOne","ClientFile.deleteOne","ClientFile.deleteMany","ClientFile.groupBy","ClientFile.aggregate","AuditLog.findUnique","AuditLog.findUniqueOrThrow","AuditLog.findFirst","AuditLog.findFirstOrThrow","AuditLog.findMany","AuditLog.createOne","AuditLog.createMany","AuditLog.createManyAndReturn","AuditLog.updateOne","AuditLog.updateMany","AuditLog.updateManyAndReturn","AuditLog.upsertOne","AuditLog.deleteOne","AuditLog.deleteMany","AuditLog.groupBy","AuditLog.aggregate","RateLimitBucket.findUnique","RateLimitBucket.findUniqueOrThrow","RateLimitBucket.findFirst","RateLimitBucket.findFirstOrThrow","RateLimitBucket.findMany","RateLimitBucket.createOne","RateLimitBucket.createMany","RateLimitBucket.createManyAndReturn","RateLimitBucket.updateOne","RateLimitBucket.updateMany","RateLimitBucket.updateManyAndReturn","RateLimitBucket.upsertOne","RateLimitBucket.deleteOne","RateLimitBucket.deleteMany","RateLimitBucket.groupBy","RateLimitBucket.aggregate","AND","OR","NOT","key","count","resetAt","equals","in","notIn","lt","lte","gt","gte","not","contains","startsWith","endsWith","id","companyId","userId","action","entityId","detail","createdAt","clientId","name","publicId","bytes","planId","planName","price","startDate","endDate","description","durationMonths","isActive","email","phone","gender","dateOfBirth","address","emergencyContact","notes","photoUrl","photoPublicId","ClientStatus","status","joinedOn","updatedAt","activeMembershipId","expiresAt","revokedAt","Role","role","passwordHash","mustChangePassword","lastLoginAt","every","some","none","industry","currency","timezone","logoUrl","logoPublicId","companyId_name","id_companyId","userId_companyId","is","isNot","connectOrCreate","upsert","createMany","set","disconnect","delete","connect","updateMany","deleteMany","increment","decrement","multiply","divide"]'),
  graph: "wQVeoAETAwAAygIAIAkAANICACAMAADTAgAgDQAAzAIAIA4AAM0CACAPAADRAgAguAEAAM8CADC5AQAAOQAQugEAAM8CADDJAQEAAAABzwFAAK4CACHRAQEArAIAId0BAQDQAgAh4AEBANACACH0AQEA0AIAIfUBAQCsAgAh9gEBAKwCACH3AQEA0AIAIfgBAQDQAgAhAQAAAAEAIAwEAADjAgAgBgAAywIAIAcAANcCACC4AQAA5gIAMLkBAAADABC6AQAA5gIAMMkBAQCsAgAhygEBAKwCACHLAQEArAIAIc8BQACuAgAh2wEgAMgCACHtAQAA5wLtASIDBAAA6gQAIAYAAJsEACAHAADpBAAgDQQAAOMCACAGAADLAgAgBwAA1wIAILgBAADmAgAwuQEAAAMAELoBAADmAgAwyQEBAAAAAcoBAQCsAgAhywEBAKwCACHPAUAArgIAIdsBIADIAgAh7QEAAOcC7QEi-wEAAOUCACADAAAAAwAgAQAABAAwAgAABQAgAwAAAAMAIAEAAAQAMAIAAAUAIAsEAADjAgAgBQAA5AIAILgBAADiAgAwuQEAAAgAELoBAADiAgAwyQEBAKwCACHLAQEArAIAIc8BQACuAgAh6QEBANACACHqAUAArgIAIesBQADJAgAhBAQAAOoEACAFAADtBAAg6QEAAPACACDrAQAA8AIAIAsEAADjAgAgBQAA5AIAILgBAADiAgAwuQEAAAgAELoBAADiAgAwyQEBAAAAAcsBAQCsAgAhzwFAAK4CACHpAQEA0AIAIeoBQACuAgAh6wFAAMkCACEDAAAACAAgAQAACQAwAgAACgAgAQAAAAMAIBgEAADZAgAgBwAA1wIAIAkAANICACAMAADTAgAguAEAAOACADC5AQAADQAQugEAAOACADDJAQEArAIAIcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIQ4EAADqBAAgBwAA6QQAIAkAAOcEACAMAADoBAAgywEAAPACACDcAQAA8AIAIN0BAADwAgAg3gEAAPACACDfAQAA8AIAIOABAADwAgAg4QEAAPACACDiAQAA8AIAIOMBAADwAgAg5AEAAPACACAaBAAA2QIAIAcAANcCACAJAADSAgAgDAAA0wIAILgBAADgAgAwuQEAAA0AELoBAADgAgAwyQEBAAAAAcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIfoBAADfAgAg-wEAAN4CACADAAAADQAgAQAADgAwAgAADwAgDgMAAMoCACAGAADLAgAgDQAAzAIAIA4AAM0CACC4AQAAxwIAMLkBAAARABC6AQAAxwIAMMkBAQCsAgAhzwFAAK4CACHRAQEArAIAIdwBAQCsAgAh7gEBAKwCACHvASAAyAIAIfABQADJAgAhAQAAABEAIA8HAADXAgAgCAAA2wIAIAsAAN0CACC4AQAA3AIAMLkBAAATABC6AQAA3AIAMMkBAQCsAgAhygEBAKwCACHPAUAArgIAIdABAQCsAgAh1AEBAKwCACHVAQEArAIAIdYBAgCtAgAh1wFAAK4CACHYAUAArgIAIQMHAADpBAAgCAAA6wQAIAsAAOwEACAPBwAA1wIAIAgAANsCACALAADdAgAguAEAANwCADC5AQAAEwAQugEAANwCADDJAQEAAAABygEBAKwCACHPAUAArgIAIdABAQCsAgAh1AEBAKwCACHVAQEArAIAIdYBAgCtAgAh1wFAAK4CACHYAUAArgIAIQMAAAATACABAAAUADACAAAVACADAAAAEwAgAQAAFAAwAgAAFQAgAQAAABMAIAwHAADXAgAgCAAA2wIAILgBAADaAgAwuQEAABkAELoBAADaAgAwyQEBAKwCACHKAQEArAIAIc8BQACuAgAh0AEBAKwCACHRAQEArAIAIdIBAQCsAgAh0wECAK0CACECBwAA6QQAIAgAAOsEACAMBwAA1wIAIAgAANsCACC4AQAA2gIAMLkBAAAZABC6AQAA2gIAMMkBAQAAAAHKAQEArAIAIc8BQACuAgAh0AEBAKwCACHRAQEArAIAIdIBAQAAAAHTAQIArQIAIQMAAAAZACABAAAaADACAAAbACABAAAAEwAgAQAAABkAIAwEAADZAgAgBwAA1wIAILgBAADYAgAwuQEAAB8AELoBAADYAgAwyQEBAKwCACHKAQEArAIAIcsBAQDQAgAhzAEBAKwCACHNAQEArAIAIc4BAQDQAgAhzwFAAK4CACEEBAAA6gQAIAcAAOkEACDLAQAA8AIAIM4BAADwAgAgDAQAANkCACAHAADXAgAguAEAANgCADC5AQAAHwAQugEAANgCADDJAQEAAAABygEBAKwCACHLAQEA0AIAIcwBAQCsAgAhzQEBAKwCACHOAQEA0AIAIc8BQACuAgAhAwAAAB8AIAEAACAAMAIAACEAIAEAAAARACABAAAAAwAgAQAAAAgAIAEAAAANACABAAAAHwAgAwAAAAgAIAEAAAkAMAIAAAoAIAEAAAAIACADAAAADQAgAQAADgAwAgAADwAgDQcAANcCACAJAADSAgAguAEAANYCADC5AQAAKwAQugEAANYCADDJAQEArAIAIcoBAQCsAgAhzwFAAK4CACHRAQEArAIAIdYBAgCtAgAh2QEBANACACHaAQIArQIAIdsBIADIAgAhAwcAAOkEACAJAADnBAAg2QEAAPACACAPBwAA1wIAIAkAANICACC4AQAA1gIAMLkBAAArABC6AQAA1gIAMMkBAQAAAAHKAQEArAIAIc8BQACuAgAh0QEBAKwCACHWAQIArQIAIdkBAQDQAgAh2gECAK0CACHbASAAyAIAIfkBAADUAgAg-gEAANUCACADAAAAKwAgAQAALAAwAgAALQAgAwAAABMAIAEAABQAMAIAABUAIAMAAAAZACABAAAaADACAAAbACADAAAAHwAgAQAAIAAwAgAAIQAgAQAAAAMAIAEAAAANACABAAAAKwAgAQAAABMAIAEAAAAZACABAAAAHwAgAQAAAAEAIBMDAADKAgAgCQAA0gIAIAwAANMCACANAADMAgAgDgAAzQIAIA8AANECACC4AQAAzwIAMLkBAAA5ABC6AQAAzwIAMMkBAQCsAgAhzwFAAK4CACHRAQEArAIAId0BAQDQAgAh4AEBANACACH0AQEA0AIAIfUBAQCsAgAh9gEBAKwCACH3AQEA0AIAIfgBAQDQAgAhCwMAAJoEACAJAADnBAAgDAAA6AQAIA0AAJwEACAOAACdBAAgDwAA5gQAIN0BAADwAgAg4AEAAPACACD0AQAA8AIAIPcBAADwAgAg-AEAAPACACADAAAAOQAgAQAAOgAwAgAAAQAgAwAAADkAIAEAADoAMAIAAAEAIAMAAAA5ACABAAA6ADACAAABACAQAwAA4AQAIAkAAOMEACAMAADkBAAgDQAA4QQAIA4AAOUEACAPAADiBAAgyQEBAAAAAc8BQAAAAAHRAQEAAAAB3QEBAAAAAeABAQAAAAH0AQEAAAAB9QEBAAAAAfYBAQAAAAH3AQEAAAAB-AEBAAAAAQEVAAA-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_AQAwIQAAwAEAIAMAAAArACABAAAsADACAAAtACABAAAAFQAgAQAAABUAIAMAAAATACABAAAUADACAAAVACADAAAAEwAgAQAAFAAwAgAAFQAgAwAAABMAIAEAABQAMAIAABUAIAwHAACKAwAgCAAAiwMAIAsAAIwDACDJAQEAAAABygEBAAAAAc8BQAAAAAHQAQEAAAAB1AEBAAAAAdUBAQAAAAHWAQIAAAAB1wFAAAAAAdgBQAAAAAEBFQAAyAEAIAnJAQEAAAABygEBAAAAAc8BQAAAAAHQAQEAAAAB1AEBAAAAAdUBAQAAAAHWAQIAAAAB1wFAAAAAAdgBQAAAAAEBFQAAygEAMAEVAADKAQAwDAcAAIcDACAIAACIAwAgCwAAiQMAIMkBAQDtAgAhygEBAO0CACHPAUAA7wIAIdABAQDtAgAh1AEBAO0CACHVAQEA7QIAIdYBAgDuAgAh1wFAAO8CACHYAUAA7wIAIQIAAAAVACAVAADNAQAgCckBAQDtAgAhygEBAO0CACHPAUAA7wIAIdABAQDtAgAh1AEBAO0CACHVAQEA7QIAIdYBAgDuAgAh1wFAAO8CACHYAUAA7wIAIQIAAAATACAVAADPAQAgAgAAABMAIBUAAM8BACADAAAAFQAgHAAAyAEAIB0AAM0BACABAAAAFQAgAQAAABMAIAUKAACCAwAgIgAAhQMAICMAAIQDACB0AACDAwAgdQAAhgMAIAy4AQAAtQIAMLkBAADWAQAQugEAALUCADDJAQEAoQIAIcoBAQChAgAhzwFAAKMCACHQAQEAoQIAIdQBAQChAgAh1QEBAKECACHWAQIAogIAIdcBQACjAgAh2AFAAKMCACEDAAAAEwAgAQAA1QEAMCEAANYBACADAAAAEwAgAQAAFAAwAgAAFQAgAQAAABsAIAEAAAAbACADAAAAGQAgAQAAGgAwAgAAGwAgAwAAABkAIAEAABoAMAIAABsAIAMAAAAZACABAAAaADACAAAbACAJBwAAgAMAIAgAAIEDACDJAQEAAAABygEBAAAAAc8BQAAAAAHQAQEAAAAB0QEBAAAAAdIBAQAAAAHTAQIAAAABARUAAN4BACAHyQEBAAAAAcoBAQAAAAHPAUAAAAAB0AEBAAAAAdEBAQAAAAHSAQEAAAAB0wECAAAAAQEVAADgAQAwARUAAOABADAJBwAA_gIAIAgAAP8CACDJAQEA7QIAIcoBAQDtAgAhzwFAAO8CACHQAQEA7QIAIdEBAQDtAgAh0gEBAO0CACHTAQIA7gIAIQIAAAAbACAVAADjAQAgB8kBAQDtAgAhygEBAO0CACHPAUAA7wIAIdABAQDtAgAh0QEBAO0CACHSAQEA7QIAIdMBAgDuAgAhAgAAABkAIBUAAOUBACACAAAAGQAgFQAA5QEAIAMAAAAbACAcAADeAQAgHQAA4wEAIAEAAAAbACABAAAAGQAgBQoAAPkCACAiAAD8AgAgIwAA-wIAIHQAAPoCACB1AAD9AgAgCrgBAAC0AgAwuQEAAOwBABC6AQAAtAIAMMkBAQChAgAhygEBAKECACHPAUAAowIAIdABAQChAgAh0QEBAKECACHSAQEAoQIAIdMBAgCiAgAhAwAAABkAIAEAAOsBADAhAADsAQAgAwAAABkAIAEAABoAMAIAABsAIAEAAAAhACABAAAAIQAgAwAAAB8AIAEAACAAMAIAACEAIAMAAAAfACABAAAgADACAAAhACADAAAAHwAgAQAAIAAwAgAAIQAgCQQAAPgCACAHAAD3AgAgyQEBAAAAAcoBAQAAAAHLAQEAAAABzAEBAAAAAc0BAQAAAAHOAQEAAAABzwFAAAAAAQEVAAD0AQAgB8kBAQAAAAHKAQEAAAABywEBAAAAAcwBAQAAAAHNAQEAAAABzgEBAAAAAc8BQAAAAAEBFQAA9gEAMAEVAAD2AQAwAQAAABEAIAkEAAD2AgAgBwAA9QIAIMkBAQDtAgAhygEBAO0CACHLAQEA9AIAIcwBAQDtAgAhzQEBAO0CACHOAQEA9AIAIc8BQADvAgAhAgAAACEAIBUAAPoBACAHyQEBAO0CACHKAQEA7QIAIcsBAQD0AgAhzAEBAO0CACHNAQEA7QIAIc4BAQD0AgAhzwFAAO8CACECAAAAHwAgFQAA_AEAIAIAAAAfACAVAAD8AQAgAQAAABEAIAMAAAAhACAcAAD0AQAgHQAA-gEAIAEAAAAhACABAAAAHwAgBQoAAPECACAiAADzAgAgIwAA8gIAIMsBAADwAgAgzgEAAPACACAKuAEAAK8CADC5AQAAhAIAELoBAACvAgAwyQEBAKECACHKAQEAoQIAIcsBAQCwAgAhzAEBAKECACHNAQEAoQIAIc4BAQCwAgAhzwFAAKMCACEDAAAAHwAgAQAAgwIAMCEAAIQCACADAAAAHwAgAQAAIAAwAgAAIQAgBrgBAACrAgAwuQEAAIoCABC6AQAAqwIAMLsBAQAAAAG8AQIArQIAIb0BQACuAgAhAQAAAIcCACABAAAAhwIAIAa4AQAAqwIAMLkBAACKAgAQugEAAKsCADC7AQEArAIAIbwBAgCtAgAhvQFAAK4CACEAAwAAAIoCACABAACLAgAwAgAAhwIAIAMAAACKAgAgAQAAiwIAMAIAAIcCACADAAAAigIAIAEAAIsCADACAACHAgAgA7sBAQAAAAG8AQIAAAABvQFAAAAAAQEVAACPAgAgA7sBAQAAAAG8AQIAAAABvQFAAAAAAQEVAACRAgAwARUAAJECADADuwEBAO0CACG8AQIA7gIAIb0BQADvAgAhAgAAAIcCACAVAACUAgAgA7sBAQDtAgAhvAECAO4CACG9AUAA7wIAIQIAAACKAgAgFQAAlgIAIAIAAACKAgAgFQAAlgIAIAMAAACHAgAgHAAAjwIAIB0AAJQCACABAAAAhwIAIAEAAACKAgAgBQoAAOgCACAiAADrAgAgIwAA6gIAIHQAAOkCACB1AADsAgAgBrgBAACgAgAwuQEAAJ0CABC6AQAAoAIAMLsBAQChAgAhvAECAKICACG9AUAAowIAIQMAAACKAgAgAQAAnAIAMCEAAJ0CACADAAAAigIAIAEAAIsCADACAACHAgAgBrgBAACgAgAwuQEAAJ0CABC6AQAAoAIAMLsBAQChAgAhvAECAKICACG9AUAAowIAIQ4KAAClAgAgIgAAqgIAICMAAKoCACC-AQEAAAABvwEBAAAABMABAQAAAATBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBAKkCACHGAQEAAAABxwEBAAAAAcgBAQAAAAENCgAApQIAICIAAKUCACAjAAClAgAgdAAAqAIAIHUAAKUCACC-AQIAAAABvwECAAAABMABAgAAAATBAQIAAAABwgECAAAAAcMBAgAAAAHEAQIAAAABxQECAKcCACELCgAApQIAICIAAKYCACAjAACmAgAgvgFAAAAAAb8BQAAAAATAAUAAAAAEwQFAAAAAAcIBQAAAAAHDAUAAAAABxAFAAAAAAcUBQACkAgAhCwoAAKUCACAiAACmAgAgIwAApgIAIL4BQAAAAAG_AUAAAAAEwAFAAAAABMEBQAAAAAHCAUAAAAABwwFAAAAAAcQBQAAAAAHFAUAApAIAIQi-AQIAAAABvwECAAAABMABAgAAAATBAQIAAAABwgECAAAAAcMBAgAAAAHEAQIAAAABxQECAKUCACEIvgFAAAAAAb8BQAAAAATAAUAAAAAEwQFAAAAAAcIBQAAAAAHDAUAAAAABxAFAAAAAAcUBQACmAgAhDQoAAKUCACAiAAClAgAgIwAApQIAIHQAAKgCACB1AAClAgAgvgECAAAAAb8BAgAAAATAAQIAAAAEwQECAAAAAcIBAgAAAAHDAQIAAAABxAECAAAAAcUBAgCnAgAhCL4BCAAAAAG_AQgAAAAEwAEIAAAABMEBCAAAAAHCAQgAAAABwwEIAAAAAcQBCAAAAAHFAQgAqAIAIQ4KAAClAgAgIgAAqgIAICMAAKoCACC-AQEAAAABvwEBAAAABMABAQAAAATBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBAKkCACHGAQEAAAABxwEBAAAAAcgBAQAAAAELvgEBAAAAAb8BAQAAAATAAQEAAAAEwQEBAAAAAcIBAQAAAAHDAQEAAAABxAEBAAAAAcUBAQCqAgAhxgEBAAAAAccBAQAAAAHIAQEAAAABBrgBAACrAgAwuQEAAIoCABC6AQAAqwIAMLsBAQCsAgAhvAECAK0CACG9AUAArgIAIQu-AQEAAAABvwEBAAAABMABAQAAAATBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBAKoCACHGAQEAAAABxwEBAAAAAcgBAQAAAAEIvgECAAAAAb8BAgAAAATAAQIAAAAEwQECAAAAAcIBAgAAAAHDAQIAAAABxAECAAAAAcUBAgClAgAhCL4BQAAAAAG_AUAAAAAEwAFAAAAABMEBQAAAAAHCAUAAAAABwwFAAAAAAcQBQAAAAAHFAUAApgIAIQq4AQAArwIAMLkBAACEAgAQugEAAK8CADDJAQEAoQIAIcoBAQChAgAhywEBALACACHMAQEAoQIAIc0BAQChAgAhzgEBALACACHPAUAAowIAIQ4KAACyAgAgIgAAswIAICMAALMCACC-AQEAAAABvwEBAAAABcABAQAAAAXBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBALECACHGAQEAAAABxwEBAAAAAcgBAQAAAAEOCgAAsgIAICIAALMCACAjAACzAgAgvgEBAAAAAb8BAQAAAAXAAQEAAAAFwQEBAAAAAcIBAQAAAAHDAQEAAAABxAEBAAAAAcUBAQCxAgAhxgEBAAAAAccBAQAAAAHIAQEAAAABCL4BAgAAAAG_AQIAAAAFwAECAAAABcEBAgAAAAHCAQIAAAABwwECAAAAAcQBAgAAAAHFAQIAsgIAIQu-AQEAAAABvwEBAAAABcABAQAAAAXBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBALMCACHGAQEAAAABxwEBAAAAAcgBAQAAAAEKuAEAALQCADC5AQAA7AEAELoBAAC0AgAwyQEBAKECACHKAQEAoQIAIc8BQACjAgAh0AEBAKECACHRAQEAoQIAIdIBAQChAgAh0wECAKICACEMuAEAALUCADC5AQAA1gEAELoBAAC1AgAwyQEBAKECACHKAQEAoQIAIc8BQACjAgAh0AEBAKECACHUAQEAoQIAIdUBAQChAgAh1gECAKICACHXAUAAowIAIdgBQACjAgAhC7gBAAC2AgAwuQEAAMABABC6AQAAtgIAMMkBAQChAgAhygEBAKECACHPAUAAowIAIdEBAQChAgAh1gECAKICACHZAQEAsAIAIdoBAgCiAgAh2wEgALcCACEFCgAApQIAICIAALkCACAjAAC5AgAgvgEgAAAAAcUBIAC4AgAhBQoAAKUCACAiAAC5AgAgIwAAuQIAIL4BIAAAAAHFASAAuAIAIQK-ASAAAAABxQEgALkCACEUuAEAALoCADC5AQAAqgEAELoBAAC6AgAwyQEBAKECACHKAQEAoQIAIcsBAQCwAgAhzwFAAKMCACHRAQEAoQIAIdwBAQCwAgAh3QEBALACACHeAQEAsAIAId8BQAC7AgAh4AEBALACACHhAQEAsAIAIeIBAQCwAgAh4wEBALACACHkAQEAsAIAIeYBAAC8AuYBIucBQACjAgAh6AFAAKMCACELCgAAsgIAICIAAMACACAjAADAAgAgvgFAAAAAAb8BQAAAAAXAAUAAAAAFwQFAAAAAAcIBQAAAAAHDAUAAAAABxAFAAAAAAcUBQAC_AgAhBwoAAKUCACAiAAC-AgAgIwAAvgIAIL4BAAAA5gECvwEAAADmAQjAAQAAAOYBCMUBAAC9AuYBIgcKAAClAgAgIgAAvgIAICMAAL4CACC-AQAAAOYBAr8BAAAA5gEIwAEAAADmAQjFAQAAvQLmASIEvgEAAADmAQK_AQAAAOYBCMABAAAA5gEIxQEAAL4C5gEiCwoAALICACAiAADAAgAgIwAAwAIAIL4BQAAAAAG_AUAAAAAFwAFAAAAABcEBQAAAAAHCAUAAAAABwwFAAAAAAcQBQAAAAAHFAUAAvwIAIQi-AUAAAAABvwFAAAAABcABQAAAAAXBAUAAAAABwgFAAAAAAcMBQAAAAAHEAUAAAAABxQFAAMACACEJuAEAAMECADC5AQAAkgEAELoBAADBAgAwyQEBAKECACHLAQEAoQIAIc8BQACjAgAh6QEBALACACHqAUAAowIAIesBQAC7AgAhCbgBAADCAgAwuQEAAHoAELoBAADCAgAwyQEBAKECACHKAQEAoQIAIcsBAQChAgAhzwFAAKMCACHbASAAtwIAIe0BAADDAu0BIgcKAAClAgAgIgAAxQIAICMAAMUCACC-AQAAAO0BAr8BAAAA7QEIwAEAAADtAQjFAQAAxALtASIHCgAApQIAICIAAMUCACAjAADFAgAgvgEAAADtAQK_AQAAAO0BCMABAAAA7QEIxQEAAMQC7QEiBL4BAAAA7QECvwEAAADtAQjAAQAAAO0BCMUBAADFAu0BIgq4AQAAxgIAMLkBAABkABC6AQAAxgIAMMkBAQChAgAhzwFAAKMCACHRAQEAoQIAIdwBAQChAgAh7gEBAKECACHvASAAtwIAIfABQAC7AgAhDgMAAMoCACAGAADLAgAgDQAAzAIAIA4AAM0CACC4AQAAxwIAMLkBAAARABC6AQAAxwIAMMkBAQCsAgAhzwFAAK4CACHRAQEArAIAIdwBAQCsAgAh7gEBAKwCACHvASAAyAIAIfABQADJAgAhAr4BIAAAAAHFASAAuQIAIQi-AUAAAAABvwFAAAAABcABQAAAAAXBAUAAAAABwgFAAAAAAcMBQAAAAAHEAUAAAAABxQFAAMACACED8QEAAAMAIPIBAAADACDzAQAAAwAgA_EBAAAIACDyAQAACAAg8wEAAAgAIAPxAQAADQAg8gEAAA0AIPMBAAANACAD8QEAAB8AIPIBAAAfACDzAQAAHwAgDbgBAADOAgAwuQEAAEwAELoBAADOAgAwyQEBAKECACHPAUAAowIAIdEBAQChAgAh3QEBALACACHgAQEAsAIAIfQBAQCwAgAh9QEBAKECACH2AQEAoQIAIfcBAQCwAgAh-AEBALACACETAwAAygIAIAkAANICACAMAADTAgAgDQAAzAIAIA4AAM0CACAPAADRAgAguAEAAM8CADC5AQAAOQAQugEAAM8CADDJAQEArAIAIc8BQACuAgAh0QEBAKwCACHdAQEA0AIAIeABAQDQAgAh9AEBANACACH1AQEArAIAIfYBAQCsAgAh9wEBANACACH4AQEA0AIAIQu-AQEAAAABvwEBAAAABcABAQAAAAXBAQEAAAABwgEBAAAAAcMBAQAAAAHEAQEAAAABxQEBALMCACHGAQEAAAABxwEBAAAAAcgBAQAAAAED8QEAACsAIPIBAAArACDzAQAAKwAgA_EBAAATACDyAQAAEwAg8wEAABMAIAPxAQAAGQAg8gEAABkAIPMBAAAZACACygEBAAAAAdEBAQAAAAECyQEBAAAAAcoBAQAAAAENBwAA1wIAIAkAANICACC4AQAA1gIAMLkBAAArABC6AQAA1gIAMMkBAQCsAgAhygEBAKwCACHPAUAArgIAIdEBAQCsAgAh1gECAK0CACHZAQEA0AIAIdoBAgCtAgAh2wEgAMgCACEVAwAAygIAIAkAANICACAMAADTAgAgDQAAzAIAIA4AAM0CACAPAADRAgAguAEAAM8CADC5AQAAOQAQugEAAM8CADDJAQEArAIAIc8BQACuAgAh0QEBAKwCACHdAQEA0AIAIeABAQDQAgAh9AEBANACACH1AQEArAIAIfYBAQCsAgAh9wEBANACACH4AQEA0AIAIfwBAAA5ACD9AQAAOQAgDAQAANkCACAHAADXAgAguAEAANgCADC5AQAAHwAQugEAANgCADDJAQEArAIAIcoBAQCsAgAhywEBANACACHMAQEArAIAIc0BAQCsAgAhzgEBANACACHPAUAArgIAIRADAADKAgAgBgAAywIAIA0AAMwCACAOAADNAgAguAEAAMcCADC5AQAAEQAQugEAAMcCADDJAQEArAIAIc8BQACuAgAh0QEBAKwCACHcAQEArAIAIe4BAQCsAgAh7wEgAMgCACHwAUAAyQIAIfwBAAARACD9AQAAEQAgDAcAANcCACAIAADbAgAguAEAANoCADC5AQAAGQAQugEAANoCADDJAQEArAIAIcoBAQCsAgAhzwFAAK4CACHQAQEArAIAIdEBAQCsAgAh0gEBAKwCACHTAQIArQIAIRoEAADZAgAgBwAA1wIAIAkAANICACAMAADTAgAguAEAAOACADC5AQAADQAQugEAAOACADDJAQEArAIAIcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIfwBAAANACD9AQAADQAgDwcAANcCACAIAADbAgAgCwAA3QIAILgBAADcAgAwuQEAABMAELoBAADcAgAwyQEBAKwCACHKAQEArAIAIc8BQACuAgAh0AEBAKwCACHUAQEArAIAIdUBAQCsAgAh1gECAK0CACHXAUAArgIAIdgBQACuAgAhDwcAANcCACAJAADSAgAguAEAANYCADC5AQAAKwAQugEAANYCADDJAQEArAIAIcoBAQCsAgAhzwFAAK4CACHRAQEArAIAIdYBAgCtAgAh2QEBANACACHaAQIArQIAIdsBIADIAgAh_AEAACsAIP0BAAArACACygEBAAAAAcsBAQAAAAECyQEBAAAAAcoBAQAAAAEYBAAA2QIAIAcAANcCACAJAADSAgAgDAAA0wIAILgBAADgAgAwuQEAAA0AELoBAADgAgAwyQEBAKwCACHKAQEArAIAIcsBAQDQAgAhzwFAAK4CACHRAQEArAIAIdwBAQDQAgAh3QEBANACACHeAQEA0AIAId8BQADJAgAh4AEBANACACHhAQEA0AIAIeIBAQDQAgAh4wEBANACACHkAQEA0AIAIeYBAADhAuYBIucBQACuAgAh6AFAAK4CACEEvgEAAADmAQK_AQAAAOYBCMABAAAA5gEIxQEAAL4C5gEiCwQAAOMCACAFAADkAgAguAEAAOICADC5AQAACAAQugEAAOICADDJAQEArAIAIcsBAQCsAgAhzwFAAK4CACHpAQEA0AIAIeoBQACuAgAh6wFAAMkCACEQAwAAygIAIAYAAMsCACANAADMAgAgDgAAzQIAILgBAADHAgAwuQEAABEAELoBAADHAgAwyQEBAKwCACHPAUAArgIAIdEBAQCsAgAh3AEBAKwCACHuAQEArAIAIe8BIADIAgAh8AFAAMkCACH8AQAAEQAg_QEAABEAIA4EAADjAgAgBgAAywIAIAcAANcCACC4AQAA5gIAMLkBAAADABC6AQAA5gIAMMkBAQCsAgAhygEBAKwCACHLAQEArAIAIc8BQACuAgAh2wEgAMgCACHtAQAA5wLtASL8AQAAAwAg_QEAAAMAIALKAQEAAAABywEBAAAAAQwEAADjAgAgBgAAywIAIAcAANcCACC4AQAA5gIAMLkBAAADABC6AQAA5gIAMMkBAQCsAgAhygEBAKwCACHLAQEArAIAIc8BQACuAgAh2wEgAMgCACHtAQAA5wLtASIEvgEAAADtAQK_AQAAAO0BCMABAAAA7QEIxQEAAMUC7QEiAAAAAAABgQIBAAAAAQWBAgIAAAABhwICAAAAAYgCAgAAAAGJAgIAAAABigICAAAAAQGBAkAAAAABAAAAAAGBAgEAAAABBRwAALoFACAdAADABQAg_gEAALsFACD_AQAAvwUAIIQCAAABACAHHAAAuAUAIB0AAL0FACD-AQAAuQUAIP8BAAC8BQAgggIAABEAIIMCAAARACCEAgAATwAgAxwAALoFACD-AQAAuwUAIIQCAAABACADHAAAuAUAIP4BAAC5BQAghAIAAE8AIAAAAAAABRwAALAFACAdAAC2BQAg_gEAALEFACD_AQAAtQUAIIQCAAABACAFHAAArgUAIB0AALMFACD-AQAArwUAIP8BAACyBQAghAIAAA8AIAMcAACwBQAg_gEAALEFACCEAgAAAQAgAxwAAK4FACD-AQAArwUAIIQCAAAPACAAAAAAAAUcAACjBQAgHQAArAUAIP4BAACkBQAg_wEAAKsFACCEAgAAAQAgBRwAAKEFACAdAACpBQAg_gEAAKIFACD_AQAAqAUAIIQCAAAPACAFHAAAnwUAIB0AAKYFACD-AQAAoAUAIP8BAAClBQAghAIAAC0AIAMcAACjBQAg_gEAAKQFACCEAgAAAQAgAxwAAKEFACD-AQAAogUAIIQCAAAPACADHAAAnwUAIP4BAACgBQAghAIAAC0AIAAAAAAAAYECIAAAAAEFHAAAmQUAIB0AAJ0FACD-AQAAmgUAIP8BAACcBQAghAIAAAEAIAscAACVAwAwHQAAmgMAMP4BAACWAwAw_wEAAJcDADCAAgAAmAMAIIECAACZAwAwggIAAJkDADCDAgAAmQMAMIQCAACZAwAwhQIAAJsDADCGAgAAnAMAMAkHAACKAwAgCAAAiwMAIMkBAQAAAAHPAUAAAAAB0AEBAAAAAdUBAQAAAAHWAQIAAAAB1wFAAAAAAdgBQAAAAAECAAAAFQAgHAAAoAMAIAMAAAAVACAcAACgAwAgHQAAnwMAIAEVAACbBQAwDwcAANcCACAIAADbAgAgCwAA3QIAILgBAADcAgAwuQEAABMAELoBAADcAgAwyQEBAAAAAcoBAQCsAgAhzwFAAK4CACHQAQEArAIAIdQBAQCsAgAh1QEBAKwCACHWAQIArQIAIdcBQACuAgAh2AFAAK4CACECAAAAFQAgFQAAnwMAIAIAAACdAwAgFQAAngMAIAy4AQAAnAMAMLkBAACdAwAQugEAAJwDADDJAQEArAIAIcoBAQCsAgAhzwFAAK4CACHQAQEArAIAIdQBAQCsAgAh1QEBAKwCACHWAQIArQIAIdcBQACuAgAh2AFAAK4CACEMuAEAAJwDADC5AQAAnQMAELoBAACcAwAwyQEBAKwCACHKAQEArAIAIc8BQACuAgAh0AEBAKwCACHUAQEArAIAIdUBAQCsAgAh1gECAK0CACHXAUAArgIAIdgBQACuAgAhB8kBAQDtAgAhzwFAAO8CACHQAQEA7QIAIdUBAQDtAgAh1gECAO4CACHXAUAA7wIAIdgBQADvAgAhCQcAAIcDACAIAACIAwAgyQEBAO0CACHPAUAA7wIAIdABAQDtAgAh1QEBAO0CACHWAQIA7gIAIdcBQADvAgAh2AFAAO8CACEJBwAAigMAIAgAAIsDACDJAQEAAAABzwFAAAAAAdABAQAAAAHVAQEAAAAB1gECAAAAAdcBQAAAAAHYAUAAAAABAxwAAJkFACD-AQAAmgUAIIQCAAABACAEHAAAlQMAMP4BAACWAwAwgAIAAJgDACCEAgAAmQMAMAAAAAGBAkAAAAABAYECAAAA5gECBRwAAI8FACAdAACXBQAg_gEAAJAFACD_AQAAlgUAIIQCAAABACAHHAAAjQUAIB0AAJQFACD-AQAAjgUAIP8BAACTBQAgggIAABEAIIMCAAARACCEAgAATwAgCxwAALgDADAdAAC8AwAw_gEAALkDADD_AQAAugMAMIACAAC7AwAggQIAAJkDADCCAgAAmQMAMIMCAACZAwAwhAIAAJkDADCFAgAAvQMAMIYCAACcAwAwCxwAAKwDADAdAACxAwAw_gEAAK0DADD_AQAArgMAMIACAACvAwAggQIAALADADCCAgAAsAMAMIMCAACwAwAwhAIAALADADCFAgAAsgMAMIYCAACzAwAwBgcAAIADACDJAQEAAAABzwFAAAAAAdEBAQAAAAHSAQEAAAAB0wECAAAAAQIAAAAbACAcAAC3AwAgAwAAABsAIBwAALcDACAdAAC2AwAgARUAAJIFADAMBwAA1wIAIAgAANsCACC4AQAA2gIAMLkBAAAZABC6AQAA2gIAMMkBAQAAAAHKAQEArAIAIc8BQACuAgAh0AEBAKwCACHRAQEArAIAIdIBAQAAAAHTAQIArQIAIQIAAAAbACAVAAC2AwAgAgAAALQDACAVAAC1AwAgCrgBAACzAwAwuQEAALQDABC6AQAAswMAMMkBAQCsAgAhygEBAKwCACHPAUAArgIAIdABAQCsAgAh0QEBAKwCACHSAQEArAIAIdMBAgCtAgAhCrgBAACzAwAwuQEAALQDABC6AQAAswMAMMkBAQCsAgAhygEBAKwCACHPAUAArgIAIdABAQCsAgAh0QEBAKwCACHSAQEArAIAIdMBAgCtAgAhBckBAQDtAgAhzwFAAO8CACHRAQEA7QIAIdIBAQDtAgAh0wECAO4CACEGBwAA_gIAIMkBAQDtAgAhzwFAAO8CACHRAQEA7QIAIdIBAQDtAgAh0wECAO4CACEGBwAAgAMAIMkBAQAAAAHPAUAAAAAB0QEBAAAAAdIBAQAAAAHTAQIAAAABCQcAAIoDACALAACMAwAgyQEBAAAAAc8BQAAAAAHUAQEAAAAB1QEBAAAAAdYBAgAAAAHXAUAAAAAB2AFAAAAAAQIAAAAVACAcAADAAwAgAwAAABUAIBwAAMADACAdAAC_AwAgARUAAJEFADACAAAAFQAgFQAAvwMAIAIAAACdAwAgFQAAvgMAIAfJAQEA7QIAIc8BQADvAgAh1AEBAO0CACHVAQEA7QIAIdYBAgDuAgAh1wFAAO8CACHYAUAA7wIAIQkHAACHAwAgCwAAiQMAIMkBAQDtAgAhzwFAAO8CACHUAQEA7QIAIdUBAQDtAgAh1gECAO4CACHXAUAA7wIAIdgBQADvAgAhCQcAAIoDACALAACMAwAgyQEBAAAAAc8BQAAAAAHUAQEAAAAB1QEBAAAAAdYBAgAAAAHXAUAAAAAB2AFAAAAAAQMcAACPBQAg_gEAAJAFACCEAgAAAQAgAxwAAI0FACD-AQAAjgUAIIQCAABPACAEHAAAuAMAMP4BAAC5AwAwgAIAALsDACCEAgAAmQMAMAQcAACsAwAw_gEAAK0DADCAAgAArwMAIIQCAACwAwAwAAAABRwAAIUFACAdAACLBQAg_gEAAIYFACD_AQAAigUAIIQCAABPACAHHAAAgwUAIB0AAIgFACD-AQAAhAUAIP8BAACHBQAgggIAAAMAIIMCAAADACCEAgAABQAgAxwAAIUFACD-AQAAhgUAIIQCAABPACADHAAAgwUAIP4BAACEBQAghAIAAAUAIAAAAAGBAgAAAO0BAgUcAAD6BAAgHQAAgQUAIP4BAAD7BAAg_wEAAIAFACCEAgAATwAgBRwAAPgEACAdAAD-BAAg_gEAAPkEACD_AQAA_QQAIIQCAAABACALHAAA0wMAMB0AANgDADD-AQAA1AMAMP8BAADVAwAwgAIAANYDACCBAgAA1wMAMIICAADXAwAwgwIAANcDADCEAgAA1wMAMIUCAADZAwAwhgIAANoDADAGBAAAygMAIMkBAQAAAAHLAQEAAAABzwFAAAAAAeoBQAAAAAHrAUAAAAABAgAAAAoAIBwAAN4DACADAAAACgAgHAAA3gMAIB0AAN0DACABFQAA_AQAMAsEAADjAgAgBQAA5AIAILgBAADiAgAwuQEAAAgAELoBAADiAgAwyQEBAAAAAcsBAQCsAgAhzwFAAK4CACHpAQEA0AIAIeoBQACuAgAh6wFAAMkCACECAAAACgAgFQAA3QMAIAIAAADbAwAgFQAA3AMAIAm4AQAA2gMAMLkBAADbAwAQugEAANoDADDJAQEArAIAIcsBAQCsAgAhzwFAAK4CACHpAQEA0AIAIeoBQACuAgAh6wFAAMkCACEJuAEAANoDADC5AQAA2wMAELoBAADaAwAwyQEBAKwCACHLAQEArAIAIc8BQACuAgAh6QEBANACACHqAUAArgIAIesBQADJAgAhBckBAQDtAgAhywEBAO0CACHPAUAA7wIAIeoBQADvAgAh6wFAAKYDACEGBAAAyAMAIMkBAQDtAgAhywEBAO0CACHPAUAA7wIAIeoBQADvAgAh6wFAAKYDACEGBAAAygMAIMkBAQAAAAHLAQEAAAABzwFAAAAAAeoBQAAAAAHrAUAAAAABAxwAAPoEACD-AQAA-wQAIIQCAABPACADHAAA-AQAIP4BAAD5BAAghAIAAAEAIAQcAADTAwAw_gEAANQDADCAAgAA1gMAIIQCAADXAwAwAAAACxwAAIoEADAdAACPBAAw_gEAAIsEADD_AQAAjAQAMIACAACNBAAggQIAAI4EADCCAgAAjgQAMIMCAACOBAAwhAIAAI4EADCFAgAAkAQAMIYCAACRBAAwCxwAAIEEADAdAACFBAAw_gEAAIIEADD_AQAAgwQAMIACAACEBAAggQIAANcDADCCAgAA1wMAMIMCAADXAwAwhAIAANcDADCFAgAAhgQAMIYCAADaAwAwCxwAAPUDADAdAAD6AwAw_gEAAPYDADD_AQAA9wMAMIACAAD4AwAggQIAAPkDADCCAgAA-QMAMIMCAAD5AwAwhAIAAPkDADCFAgAA-wMAMIYCAAD8AwAwCxwAAOkDADAdAADuAwAw_gEAAOoDADD_AQAA6wMAMIACAADsAwAggQIAAO0DADCCAgAA7QMAMIMCAADtAwAwhAIAAO0DADCFAgAA7wMAMIYCAADwAwAwBwcAAPcCACDJAQEAAAABygEBAAAAAcwBAQAAAAHNAQEAAAABzgEBAAAAAc8BQAAAAAECAAAAIQAgHAAA9AMAIAMAAAAhACAcAAD0AwAgHQAA8wMAIAEVAAD3BAAwDAQAANkCACAHAADXAgAguAEAANgCADC5AQAAHwAQugEAANgCADDJAQEAAAABygEBAKwCACHLAQEA0AIAIcwBAQCsAgAhzQEBAKwCACHOAQEA0AIAIc8BQACuAgAhAgAAACEAIBUAAPMDACACAAAA8QMAIBUAAPIDACAKuAEAAPADADC5AQAA8QMAELoBAADwAwAwyQEBAKwCACHKAQEArAIAIcsBAQDQAgAhzAEBAKwCACHNAQEArAIAIc4BAQDQAgAhzwFAAK4CACEKuAEAAPADADC5AQAA8QMAELoBAADwAwAwyQEBAKwCACHKAQEArAIAIcsBAQDQAgAhzAEBAKwCACHNAQEArAIAIc4BAQDQAgAhzwFAAK4CACEGyQEBAO0CACHKAQEA7QIAIcwBAQDtAgAhzQEBAO0CACHOAQEA9AIAIc8BQADvAgAhBwcAAPUCACDJAQEA7QIAIcoBAQDtAgAhzAEBAO0CACHNAQEA7QIAIc4BAQD0AgAhzwFAAO8CACEHBwAA9wIAIMkBAQAAAAHKAQEAAAABzAEBAAAAAc0BAQAAAAHOAQEAAAABzwFAAAAAARMHAADBAwAgCQAAwwMAIAwAAMQDACDJAQEAAAABygEBAAAAAc8BQAAAAAHRAQEAAAAB3AEBAAAAAd0BAQAAAAHeAQEAAAAB3wFAAAAAAeABAQAAAAHhAQEAAAAB4gEBAAAAAeMBAQAAAAHkAQEAAAAB5gEAAADmAQLnAUAAAAAB6AFAAAAAAQIAAAAPACAcAACABAAgAwAAAA8AIBwAAIAEACAdAAD_AwAgARUAAPYEADAaBAAA2QIAIAcAANcCACAJAADSAgAgDAAA0wIAILgBAADgAgAwuQEAAA0AELoBAADgAgAwyQEBAAAAAcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIfoBAADfAgAg-wEAAN4CACACAAAADwAgFQAA_wMAIAIAAAD9AwAgFQAA_gMAIBS4AQAA_AMAMLkBAAD9AwAQugEAAPwDADDJAQEArAIAIcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIRS4AQAA_AMAMLkBAAD9AwAQugEAAPwDADDJAQEArAIAIcoBAQCsAgAhywEBANACACHPAUAArgIAIdEBAQCsAgAh3AEBANACACHdAQEA0AIAId4BAQDQAgAh3wFAAMkCACHgAQEA0AIAIeEBAQDQAgAh4gEBANACACHjAQEA0AIAIeQBAQDQAgAh5gEAAOEC5gEi5wFAAK4CACHoAUAArgIAIRDJAQEA7QIAIcoBAQDtAgAhzwFAAO8CACHRAQEA7QIAIdwBAQD0AgAh3QEBAPQCACHeAQEA9AIAId8BQACmAwAh4AEBAPQCACHhAQEA9AIAIeIBAQD0AgAh4wEBAPQCACHkAQEA9AIAIeYBAACnA-YBIucBQADvAgAh6AFAAO8CACETBwAAqAMAIAkAAKoDACAMAACrAwAgyQEBAO0CACHKAQEA7QIAIc8BQADvAgAh0QEBAO0CACHcAQEA9AIAId0BAQD0AgAh3gEBAPQCACHfAUAApgMAIeABAQD0AgAh4QEBAPQCACHiAQEA9AIAIeMBAQD0AgAh5AEBAPQCACHmAQAApwPmASLnAUAA7wIAIegBQADvAgAhEwcAAMEDACAJAADDAwAgDAAAxAMAIMkBAQAAAAHKAQEAAAABzwFAAAAAAdEBAQAAAAHcAQEAAAAB3QEBAAAAAd4BAQAAAAHfAUAAAAAB4AEBAAAAAeEBAQAAAAHiAQEAAAAB4wEBAAAAAeQBAQAAAAHmAQAAAOYBAucBQAAAAAHoAUAAAAABBgUAAMsDACDJAQEAAAABzwFAAAAAAekBAQAAAAHqAUAAAAAB6wFAAAAAAQIAAAAKACAcAACJBAAgAwAAAAoAIBwAAIkEACAdAACIBAAgARUAAPUEADACAAAACgAgFQAAiAQAIAIAAADbAwAgFQAAhwQAIAXJAQEA7QIAIc8BQADvAgAh6QEBAPQCACHqAUAA7wIAIesBQACmAwAhBgUAAMkDACDJAQEA7QIAIc8BQADvAgAh6QEBAPQCACHqAUAA7wIAIesBQACmAwAhBgUAAMsDACDJAQEAAAABzwFAAAAAAekBAQAAAAHqAUAAAAAB6wFAAAAAAQcGAADhAwAgBwAA4AMAIMkBAQAAAAHKAQEAAAABzwFAAAAAAdsBIAAAAAHtAQAAAO0BAgIAAAAFACAcAACVBAAgAwAAAAUAIBwAAJUEACAdAACUBAAgARUAAPQEADANBAAA4wIAIAYAAMsCACAHAADXAgAguAEAAOYCADC5AQAAAwAQugEAAOYCADDJAQEAAAABygEBAKwCACHLAQEArAIAIc8BQACuAgAh2wEgAMgCACHtAQAA5wLtASL7AQAA5QIAIAIAAAAFACAVAACUBAAgAgAAAJIEACAVAACTBAAgCbgBAACRBAAwuQEAAJIEABC6AQAAkQQAMMkBAQCsAgAhygEBAKwCACHLAQEArAIAIc8BQACuAgAh2wEgAMgCACHtAQAA5wLtASIJuAEAAJEEADC5AQAAkgQAELoBAACRBAAwyQEBAKwCACHKAQEArAIAIcsBAQCsAgAhzwFAAK4CACHbASAAyAIAIe0BAADnAu0BIgXJAQEA7QIAIcoBAQDtAgAhzwFAAO8CACHbASAAkgMAIe0BAADPA-0BIgcGAADSAwAgBwAA0QMAIMkBAQDtAgAhygEBAO0CACHPAUAA7wIAIdsBIACSAwAh7QEAAM8D7QEiBwYAAOEDACAHAADgAwAgyQEBAAAAAcoBAQAAAAHPAUAAAAAB2wEgAAAAAe0BAAAA7QECBBwAAIoEADD-AQAAiwQAMIACAACNBAAghAIAAI4EADAEHAAAgQQAMP4BAACCBAAwgAIAAIQEACCEAgAA1wMAMAQcAAD1AwAw_gEAAPYDADCAAgAA-AMAIIQCAAD5AwAwBBwAAOkDADD-AQAA6gMAMIACAADsAwAghAIAAO0DADAAAAAAAAAACxwAANcEADAdAADbBAAw_gEAANgEADD_AQAA2QQAMIACAADaBAAggQIAAI4EADCCAgAAjgQAMIMCAACOBAAwhAIAAI4EADCFAgAA3AQAMIYCAACRBAAwCxwAAM4EADAdAADSBAAw_gEAAM8EADD_AQAA0AQAMIACAADRBAAggQIAAPkDADCCAgAA-QMAMIMCAAD5AwAwhAIAAPkDADCFAgAA0wQAMIYCAAD8AwAwCxwAAMIEADAdAADHBAAw_gEAAMMEADD_AQAAxAQAMIACAADFBAAggQIAAMYEADCCAgAAxgQAMIMCAADGBAAwhAIAAMYEADCFAgAAyAQAMIYCAADJBAAwCxwAALkEADAdAAC9BAAw_gEAALoEADD_AQAAuwQAMIACAAC8BAAggQIAAJkDADCCAgAAmQMAMIMCAACZAwAwhAIAAJkDADCFAgAAvgQAMIYCAACcAwAwCxwAALAEADAdAAC0BAAw_gEAALEEADD_AQAAsgQAMIACAACzBAAggQIAALADADCCAgAAsAMAMIMCAACwAwAwhAIAALADADCFAgAAtQQAMIYCAACzAwAwCxwAAKcEADAdAACrBAAw_gEAAKgEADD_AQAAqQQAMIACAACqBAAggQIAAO0DADCCAgAA7QMAMIMCAADtAwAwhAIAAO0DADCFAgAArAQAMIYCAADwAwAwBwQAAPgCACDJAQEAAAABywEBAAAAAcwBAQAAAAHNAQEAAAABzgEBAAAAAc8BQAAAAAECAAAAIQAgHAAArwQAIAMAAAAhACAcAACvBAAgHQAArgQAIAEVAADzBAAwAgAAACEAIBUAAK4EACACAAAA8QMAIBUAAK0EACAGyQEBAO0CACHLAQEA9AIAIcwBAQDtAgAhzQEBAO0CACHOAQEA9AIAIc8BQADvAgAhBwQAAPYCACDJAQEA7QIAIcsBAQD0AgAhzAEBAO0CACHNAQEA7QIAIc4BAQD0AgAhzwFAAO8CACEHBAAA-AIAIMkBAQAAAAHLAQEAAAABzAEBAAAAAc0BAQAAAAHOAQEAAAABzwFAAAAAAQcIAACBAwAgyQEBAAAAAc8BQAAAAAHQAQEAAAAB0QEBAAAAAdIBAQAAAAHTAQIAAAABAgAAABsAIBwAALgEACADAAAAGwAgHAAAuAQAIB0AALcEACABFQAA8gQAMAIAAAAbACAVAAC3BAAgAgAAALQDACAVAAC2BAAgBskBAQDtAgAhzwFAAO8CACHQAQEA7QIAIdEBAQDtAgAh0gEBAO0CACHTAQIA7gIAIQcIAAD_AgAgyQEBAO0CACHPAUAA7wIAIdABAQDtAgAh0QEBAO0CACHSAQEA7QIAIdMBAgDuAgAhBwgAAIEDACDJAQEAAAABzwFAAAAAAdABAQAAAAHRAQEAAAAB0gEBAAAAAdMBAgAAAAEKCAAAiwMAIAsAAIwDACDJAQEAAAABzwFAAAAAAdABAQAAAAHUAQEAAAAB1QEBAAAAAdYBAgAAAAHXAUAAAAAB2AFAAAAAAQIAAAAVACAcAADBBAAgAwAAABUAIBwAAMEEACAdAADABAAgARUAAPEEADACAAAAFQAgFQAAwAQAIAIAAACdAwAgFQAAvwQAIAjJAQEA7QIAIc8BQADvAgAh0AEBAO0CACHUAQEA7QIAIdUBAQDtAgAh1gECAO4CACHXAUAA7wIAIdgBQADvAgAhCggAAIgDACALAACJAwAgyQEBAO0CACHPAUAA7wIAIdABAQDtAgAh1AEBAO0CACHVAQEA7QIAIdYBAgDuAgAh1wFAAO8CACHYAUAA7wIAIQoIAACLAwAgCwAAjAMAIMkBAQAAAAHPAUAAAAAB0AEBAAAAAdQBAQAAAAHVAQEAAAAB1gECAAAAAdcBQAAAAAHYAUAAAAABCAkAAKIDACDJAQEAAAABzwFAAAAAAdEBAQAAAAHWAQIAAAAB2QEBAAAAAdoBAgAAAAHbASAAAAABAgAAAC0AIBwAAM0EACADAAAALQAgHAAAzQQAIB0AAMwEACABFQAA8AQAMA8HAADXAgAgCQAA0gIAILgBAADWAgAwuQEAACsAELoBAADWAgAwyQEBAAAAAcoBAQCsAgAhzwFAAK4CACHRAQEArAIAIdYBAgCtAgAh2QEBANACACHaAQIArQIAIdsBIADIAgAh-QEAANQCACD6AQAA1QIAIAIAAAAtACAVAADMBAAgAgAAAMoEACAVAADLBAAgC7gBAADJBAAwuQEAAMoEABC6AQAAyQQAMMkBAQCsAgAhygEBAKwCACHPAUAArgIAIdEBAQCsAgAh1gECAK0CACHZAQEA0AIAIdoBAgCtAgAh2wEgAMgCACELuAEAAMkEADC5AQAAygQAELoBAADJBAAwyQEBAKwCACHKAQEArAIAIc8BQACuAgAh0QEBAKwCACHWAQIArQIAIdkBAQDQAgAh2gECAK0CACHbASAAyAIAIQfJAQEA7QIAIc8BQADvAgAh0QEBAO0CACHWAQIA7gIAIdkBAQD0AgAh2gECAO4CACHbASAAkgMAIQgJAACUAwAgyQEBAO0CACHPAUAA7wIAIdEBAQDtAgAh1gECAO4CACHZAQEA9AIAIdoBAgDuAgAh2wEgAJIDACEICQAAogMAIMkBAQAAAAHPAUAAAAAB0QEBAAAAAdYBAgAAAAHZAQEAAAAB2gECAAAAAdsBIAAAAAETBAAAwgMAIAkAAMMDACAMAADEAwAgyQEBAAAAAcsBAQAAAAHPAUAAAAAB0QEBAAAAAdwBAQAAAAHdAQEAAAAB3gEBAAAAAd8BQAAAAAHgAQEAAAAB4QEBAAAAAeIBAQAAAAHjAQEAAAAB5AEBAAAAAeYBAAAA5gEC5wFAAAAAAegBQAAAAAECAAAADwAgHAAA1gQAIAMAAAAPACAcAADWBAAgHQAA1QQAIAEVAADvBAAwAgAAAA8AIBUAANUEACACAAAA_QMAIBUAANQEACAQyQEBAO0CACHLAQEA9AIAIc8BQADvAgAh0QEBAO0CACHcAQEA9AIAId0BAQD0AgAh3gEBAPQCACHfAUAApgMAIeABAQD0AgAh4QEBAPQCACHiAQEA9AIAIeMBAQD0AgAh5AEBAPQCACHmAQAApwPmASLnAUAA7wIAIegBQADvAgAhEwQAAKkDACAJAACqAwAgDAAAqwMAIMkBAQDtAgAhywEBAPQCACHPAUAA7wIAIdEBAQDtAgAh3AEBAPQCACHdAQEA9AIAId4BAQD0AgAh3wFAAKYDACHgAQEA9AIAIeEBAQD0AgAh4gEBAPQCACHjAQEA9AIAIeQBAQD0AgAh5gEAAKcD5gEi5wFAAO8CACHoAUAA7wIAIRMEAADCAwAgCQAAwwMAIAwAAMQDACDJAQEAAAABywEBAAAAAc8BQAAAAAHRAQEAAAAB3AEBAAAAAd0BAQAAAAHeAQEAAAAB3wFAAAAAAeABAQAAAAHhAQEAAAAB4gEBAAAAAeMBAQAAAAHkAQEAAAAB5gEAAADmAQLnAUAAAAAB6AFAAAAAAQcEAADfAwAgBgAA4QMAIMkBAQAAAAHLAQEAAAABzwFAAAAAAdsBIAAAAAHtAQAAAO0BAgIAAAAFACAcAADfBAAgAwAAAAUAIBwAAN8EACAdAADeBAAgARUAAO4EADACAAAABQAgFQAA3gQAIAIAAACSBAAgFQAA3QQAIAXJAQEA7QIAIcsBAQDtAgAhzwFAAO8CACHbASAAkgMAIe0BAADPA-0BIgcEAADQAwAgBgAA0gMAIMkBAQDtAgAhywEBAO0CACHPAUAA7wIAIdsBIACSAwAh7QEAAM8D7QEiBwQAAN8DACAGAADhAwAgyQEBAAAAAcsBAQAAAAHPAUAAAAAB2wEgAAAAAe0BAAAA7QECBBwAANcEADD-AQAA2AQAMIACAADaBAAghAIAAI4EADAEHAAAzgQAMP4BAADPBAAwgAIAANEEACCEAgAA-QMAMAQcAADCBAAw_gEAAMMEADCAAgAAxQQAIIQCAADGBAAwBBwAALkEADD-AQAAugQAMIACAAC8BAAghAIAAJkDADAEHAAAsAQAMP4BAACxBAAwgAIAALMEACCEAgAAsAMAMAQcAACnBAAw_gEAAKgEADCAAgAAqgQAIIQCAADtAwAwAAAACwMAAJoEACAJAADnBAAgDAAA6AQAIA0AAJwEACAOAACdBAAgDwAA5gQAIN0BAADwAgAg4AEAAPACACD0AQAA8AIAIPcBAADwAgAg-AEAAPACACAFAwAAmgQAIAYAAJsEACANAACcBAAgDgAAnQQAIPABAADwAgAgDgQAAOoEACAHAADpBAAgCQAA5wQAIAwAAOgEACDLAQAA8AIAINwBAADwAgAg3QEAAPACACDeAQAA8AIAIN8BAADwAgAg4AEAAPACACDhAQAA8AIAIOIBAADwAgAg4wEAAPACACDkAQAA8AIAIAMHAADpBAAgCQAA5wQAINkBAADwAgAgAwQAAOoEACAGAACbBAAgBwAA6QQAIAXJAQEAAAABywEBAAAAAc8BQAAAAAHbASAAAAAB7QEAAADtAQIQyQEBAAAAAcsBAQAAAAHPAUAAAAAB0QEBAAAAAdwBAQAAAAHdAQEAAAAB3gEBAAAAAd8BQAAAAAHgAQEAAAAB4QEBAAAAAeIBAQAAAAHjAQEAAAAB5AEBAAAAAeYBAAAA5gEC5wFAAAAAAegBQAAAAAEHyQEBAAAAAc8BQAAAAAHRAQEAAAAB1gECAAAAAdkBAQAAAAHaAQIAAAAB2wEgAAAAAQjJAQEAAAABzwFAAAAAAdABAQAAAAHUAQEAAAAB1QEBAAAAAdYBAgAAAAHXAUAAAAAB2AFAAAAAAQbJAQEAAAABzwFAAAAAAdABAQAAAAHRAQEAAAAB0gEBAAAAAdMBAgAAAAEGyQEBAAAAAcsBAQAAAAHMAQEAAAABzQEBAAAAAc4BAQAAAAHPAUAAAAABBckBAQAAAAHKAQEAAAABzwFAAAAAAdsBIAAAAAHtAQAAAO0BAgXJAQEAAAABzwFAAAAAAekBAQAAAAHqAUAAAAAB6wFAAAAAARDJAQEAAAABygEBAAAAAc8BQAAAAAHRAQEAAAAB3AEBAAAAAd0BAQAAAAHeAQEAAAAB3wFAAAAAAeABAQAAAAHhAQEAAAAB4gEBAAAAAeMBAQAAAAHkAQEAAAAB5gEAAADmAQLnAUAAAAAB6AFAAAAAAQbJAQEAAAABygEBAAAAAcwBAQAAAAHNAQEAAAABzgEBAAAAAc8BQAAAAAEPCQAA4wQAIAwAAOQEACANAADhBAAgDgAA5QQAIA8AAOIEACDJAQEAAAABzwFAAAAAAdEBAQAAAAHdAQEAAAAB4AEBAAAAAfQBAQAAAAH1AQEAAAAB9gEBAAAAAfcBAQAAAAH4AQEAAAABAgAAAAEAIBwAAPgEACAKBgAAlwQAIA0AAJgEACAOAACZBAAgyQEBAAAAAc8BQAAAAAHRAQEAAAAB3AEBAAAAAe4BAQAAAAHvASAAAAAB8AFAAAAAAQIAAABPACAcAAD6BAAgBckBAQAAAAHLAQEAAAABzwFAAAAAAeoBQAAAAAHrAUAAAAABAwAAADkAIBwAAPgEACAdAAD_BAAgEQAAADkAIAkAAKQEACAMAAClBAAgDQAAogQAIA4AAKYEACAPAACjBAAgFQAA_wQAIMkBAQDtAgAhzwFAAO8CACHRAQEA7QIAId0BAQD0AgAh4AEBAPQCACH0AQEA9AIAIfUBAQDtAgAh9gEBAO0CACH3AQEA9AIAIfgBAQD0AgAhDwkAAKQEACAMAAClBAAgDQAAogQAIA4AAKYEACAPAACjBAAgyQEBAO0CACHPAUAA7wIAIdEBAQDtAgAh3QEBAPQCACHgAQEA9AIAIfQBAQD0AgAh9QEBAO0CACH2AQEA7QIAIfcBAQD0AgAh-AEBAPQCACEDAAAAEQAgHAAA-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-YBIucBQADvAgAh6AFAAO8CACEUBAAAqQMAIAcAAKgDACAMAACrAwAgyQEBAO0CACHKAQEA7QIAIcsBAQD0AgAhzwFAAO8CACHRAQEA7QIAIdwBAQD0AgAh3QEBAPQCACHeAQEA9AIAId8BQACmAwAh4AEBAPQCACHhAQEA9AIAIeIBAQD0AgAh4wEBAPQCACHkAQEA9AIAIeYBAACnA-YBIucBQADvAgAh6AFAAO8CACEDAAAAOQAgHAAAowUAIB0AAK0FACARAAAAOQAgAwAAoQQAIAwAAKUEACANAACiBAAgDgAApgQAIA8AAKMEACAVAACtBQAgyQEBAO0CACHPAUAA7wIAIdEBAQDtAgAh3QEBAPQCACHgAQEA9AIAIfQBAQD0AgAh9QEBAO0CACH2AQEA7QIAIfcBAQD0AgAh-AEBAPQCACEPAwAAoQQAIAwAAKUEACANAACiBAAgDgAApgQAIA8AAKMEACDJAQEA7QIAIc8BQADvAgAh0QEBAO0CACHdAQEA9AIAIeABAQD0AgAh9AEBAPQCACH1AQEA7QIAIfYBAQDtAgAh9wEBAPQCACH4AQEA9AIAIRQEAADCAwAgBwAAwQMAIAkAAMMDACDJAQEAAAABygEBAAAAAcsBAQAAAAHPAUAAAAAB0QEBAAAAAdwBAQAAAAHdAQEAAAAB3gEBAAAAAd8BQAAAAAHgAQEAAAAB4QEBAAAAAeIBAQAAAAHjAQEAAAAB5AEBAAAAAeYBAAAA5gEC5wFAAAAAAegBQAAAAAECAAAADwAgHAAArgUAIA8DAADgBAAgCQAA4wQAIA0AAOEEACAOAADlBAAgDwAA4gQAIMkBAQAAAAHPAUAAAAAB0QEBAAAAAd0BAQAAAAHgAQEAAAAB9AEBAAAAAfUBAQAAAAH2AQEAAAAB9wEBAAAAAfgBAQAAAAECAAAAAQAgHAAAsAUAIAMAAAANACAcAACuBQAgHQAAtAUAIBYAAAANACAEAACpAwAgBwAAqAMAIAkAAKoDACAVAAC0BQAgyQEBAO0CACHKAQEA7QIAIcsBAQD0AgAhzwFAAO8CACHRAQEA7QIAIdwBAQD0AgAh3QEBAPQCACHeAQEA9AIAId8BQACmAwAh4AEBAPQCACHhAQEA9AIAIeIBAQD0AgAh4wEBAPQCACHkAQEA9AIAIeYBAACnA-YBIucBQADvAgAh6AFAAO8CACEUBAAAqQMAIAcAAKgDACAJAACqAwAgyQEBAO0CACHKAQEA7QIAIcsBAQD0AgAhzwFAAO8CACHRAQEA7QIAIdwBAQD0AgAh3QEBAPQCACHeAQEA9AIAId8BQACmAwAh4AEBAPQCACHhAQEA9AIAIeIBAQD0AgAh4wEBAPQCACHkAQEA9AIAIeYBAACnA-YBIucBQADvAgAh6AFAAO8CACEDAAAAOQAgHAAAsAUAIB0AALcFACARAAAAOQAgAwAAoQQAIAkAAKQEACANAACiBAAgDgAApgQAIA8AAKMEACAVAAC3BQAgyQEBAO0CACHPAUAA7wIAIdEBAQDtAgAh3QEBAPQCACHgAQEA9AIAIfQBAQD0AgAh9QEBAO0CACH2AQEA7QIAIfcBAQD0AgAh-AEBAPQCACEPAwAAoQQAIAkAAKQEACANAACiBAAgDgAApgQAIA8AAKMEACDJAQEA7QIAIc8BQADvAgAh0QEBAO0CACHdAQEA9AIAIeABAQD0AgAh9AEBAPQCACH1AQEA7QIAIfYBAQDtAgAh9wEBAPQCACH4AQEA9AIAIQoDAACWBAAgBgAAlwQAIA0AAJgEACDJAQEAAAABzwFAAAAAAdEBAQAAAAHcAQEAAAAB7gEBAAAAAe8BIAAAAAHwAUAAAAABAgAAAE8AIBwAALgFACAPAwAA4AQAIAkAAOMEACAMAADkBAAgDQAA4QQAIA8AAOIEACDJAQEAAAABzwFAAAAAAdEBAQAAAAHdAQEAAAAB4AEBAAAAAfQBAQAAAAH1AQEAAAAB9gEBAAAAAfcBAQAAAAH4AQEAAAABAgAAAAEAIBwAALoFACADAAAAEQAgHAAAuAUAIB0AAL4FACAMAAAAEQAgAwAA5QMAIAYAAOYDACANAADnAwAgFQAAvgUAIMkBAQDtAgAhzwFAAO8CACHRAQEA7QIAIdwBAQDtAgAh7gEBAO0CACHvASAAkgMAIfABQACmAwAhCgMAAOUDACAGAADmAwAgDQAA5wMAIMkBAQDtAgAhzwFAAO8CACHRAQEA7QIAIdwBAQDtAgAh7gEBAO0CACHvASAAkgMAIfABQACmAwAhAwAAADkAIBwAALoFACAdAADBBQAgEQAAADkAIAMAAKEEACAJAACkBAAgDAAApQQAIA0AAKIEACAPAACjBAAgFQAAwQUAIMkBAQDtAgAhzwFAAO8CACHRAQEA7QIAId0BAQD0AgAh4AEBAPQCACH0AQEA9AIAIfUBAQDtAgAh9gEBAO0CACH3AQEA9AIAIfgBAQD0AgAhDwMAAKEEACAJAACkBAAgDAAApQQAIA0AAKIEACAPAACjBAAgyQEBAO0CACHPAUAA7wIAIdEBAQDtAgAh3QEBAPQCACHgAQEA9AIAIfQBAQD0AgAh9QEBAO0CACH2AQEA7QIAIfcBAQD0AgAh-AEBAPQCACEHAwYCCS8GCgAODDAJDSoFDjELDy4HBAQAAwYoBAcAAQoADQUDBwIGCwQKAAwNEAUOIgsCBAADBQwCBQQSAwcAAQkWBgoACgwcCQMHAAEIAAULAAcDBwABCRcGCgAIAQkYAAIHAAEIAAUCCR0ADB4AAgQjAwcAAQQDJAAGJQANJgAOJwABBikABgMyAAk1AAw2AA0zAA43AA80AAAAAAMKABMiABQjABUAAAADCgATIgAUIwAVAAADCgAaIgAbIwAcAAAAAwoAGiIAGyMAHAIEAAMHAAECBAADBwABAwoAISIAIiMAIwAAAAMKACEiACIjACMCBAADBYcBAgIEAAMFjQECAwoAKCIAKSMAKgAAAAMKACgiACkjACoCBJ8BAwcAAQIEpQEDBwABAwoALyIAMCMAMQAAAAMKAC8iADAjADEBBwABAQcAAQUKADYiADkjADp0ADd1ADgAAAAAAAUKADYiADkjADp0ADd1ADgDBwABCAAFCwAHAwcAAQgABQsABwUKAD8iAEIjAEN0AEB1AEEAAAAAAAUKAD8iAEIjAEN0AEB1AEECBwABCAAFAgcAAQgABQUKAEgiAEsjAEx0AEl1AEoAAAAAAAUKAEgiAEsjAEx0AEl1AEoCBPkBAwcAAQIE_wEDBwABAwoAUSIAUiMAUwAAAAMKAFEiAFIjAFMAAAAFCgBZIgBcIwBddABadQBbAAAAAAAFCgBZIgBcIwBddABadQBbEAIBETgBEjsBEzwBFD0BFj8BF0EPGEIQGUQBGkYPG0cRHkgBH0kBIEoPJE0SJU4WJlADJ1EDKFMDKVQDKlUDK1cDLFkPLVoXLlwDL14PMF8YMWADMmEDM2IPNGUZNWYdNmcCN2gCOGkCOWoCOmsCO20CPG8PPXAePnICP3QPQHUfQXYCQncCQ3gPRHsgRXwkRn0ER34ESH8ESYABBEqBAQRLgwEETIUBD02GASVOiQEET4sBD1CMASZRjgEEUo8BBFOQAQ9UkwEnVZQBK1aVAQVXlgEFWJcBBVmYAQVamQEFW5sBBVydAQ9dngEsXqEBBV-jAQ9gpAEtYaYBBWKnAQVjqAEPZKsBLmWsATJmrQEHZ64BB2ivAQdpsAEHarEBB2uzAQdstQEPbbYBM264AQdvugEPcLsBNHG8AQdyvQEHc74BD3bBATV3wgE7eMMBBnnEAQZ6xQEGe8YBBnzHAQZ9yQEGfssBD3_MATyAAc4BBoEB0AEPggHRAT2DAdIBBoQB0wEGhQHUAQ-GAdcBPocB2AFEiAHZAQmJAdoBCYoB2wEJiwHcAQmMAd0BCY0B3wEJjgHhAQ-PAeIBRZAB5AEJkQHmAQ-SAecBRpMB6AEJlAHpAQmVAeoBD5YB7QFHlwHuAU2YAe8BC5kB8AELmgHxAQubAfIBC5wB8wELnQH1AQueAfcBD58B-AFOoAH7AQuhAf0BD6IB_gFPowGAAgukAYECC6UBggIPpgGFAlCnAYYCVKgBiAJVqQGJAlWqAYwCVasBjQJVrAGOAlWtAZACVa4BkgIPrwGTAlawAZUCVbEBlwIPsgGYAlezAZkCVbQBmgJVtQGbAg-2AZ4CWLcBnwJe"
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
    logoUrl: membership.company.logoUrl,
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
  const now2 = /* @__PURE__ */ new Date();
  const resetAt = new Date(now2.getTime() + windowMs);
  const [row] = await db.$queryRaw`
    INSERT INTO "RateLimitBucket" AS b ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN b."resetAt" <= ${now2} THEN 1 ELSE b."count" + 1 END,
      "resetAt" = CASE WHEN b."resetAt" <= ${now2} THEN ${resetAt} ELSE b."resetAt" END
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
var ownAccountInput = z2.object({
  name: z2.string().trim().min(2, "Enter your name").max(120),
  email: emailSchema,
  currentPassword: z2.string().min(1, "Enter your current password").max(200)
});
async function updateOwnAccount(session, { currentPassword, ...data }) {
  const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
  if (!await checkPassword(currentPassword, user.passwordHash)) throw new ApiError(400, "Your current password is not correct");
  await db.user.update({ where: { id: user.id }, data }).catch((error) => {
    if (isUniqueViolation(error)) throw new ApiError(409, "This email is already used by another login");
    throw error;
  });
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

// server/storage.ts
import { createHash as createHash2, randomUUID } from "node:crypto";
var MAX_FILE_BYTES = 4 * 1024 * 1024;
var LINK_SECONDS = 5 * 60;
function settings() {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret2 } = process.env;
  return cloud && key && secret2 ? { cloud, key, secret: secret2 } : null;
}
var storageReady = () => settings() !== null;
function required() {
  const value = settings();
  if (!value) throw new ApiError(503, "File storage is not set up yet");
  return value;
}
var signParams = (params, secret2) => createHash2("sha1").update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&") + secret2).digest("hex");
var now = () => Math.floor(Date.now() / 1e3);
async function post(action, params, file) {
  const { cloud, key, secret: secret2 } = required();
  const signed = { ...params, timestamp: String(now()) };
  const form = new FormData();
  for (const [name, value] of Object.entries(signed)) form.set(name, value);
  form.set("api_key", key);
  form.set("signature", signParams(signed, secret2));
  if (file) form.set("file", new Blob([file]), "upload");
  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/${action}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(3e4)
  }).catch((error) => {
    console.error("[storage]", error);
    throw new ApiError(502, "Could not reach the file storage. Please try again.");
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    console.error("[storage]", res.status, data?.error?.message);
    throw new ApiError(502, "The file storage refused the request. Please try again.");
  }
  return data;
}
function detectType(bytes) {
  const head = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (head.startsWith("\xFF\xD8\xFF")) return "jpg";
  if (head.startsWith("\x89PNG\r\n\n")) return "png";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "webp";
  if (head.startsWith("%PDF-")) return "pdf";
  return null;
}
async function uploadImage(folder, bytes) {
  const type = detectType(bytes);
  if (!type || type === "pdf") throw new ApiError(400, "Choose a JPG, PNG or WebP image");
  const publicId = `leisure/${folder}/${randomUUID()}`;
  const { secure_url } = await post("image/upload", { public_id: publicId }, bytes);
  if (!secure_url) throw new ApiError(502, "The file storage refused the request. Please try again.");
  return { publicId, url: secure_url };
}
async function uploadPrivateFile(folder, bytes) {
  const type = detectType(bytes);
  if (!type) throw new ApiError(400, "Choose a PDF, JPG, PNG or WebP file");
  const publicId = `leisure/${folder}/${randomUUID()}.${type}`;
  await post("raw/upload", { public_id: publicId, type: "private" }, bytes);
  return { publicId };
}
function privateFileUrl(publicId) {
  const { cloud, key, secret: secret2 } = required();
  const params = { public_id: publicId, type: "private", timestamp: String(now()), expires_at: String(now() + LINK_SECONDS) };
  const query = new URLSearchParams({ ...params, api_key: key, signature: signParams(params, secret2) });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/raw/download?${query}`;
}
async function remove(action, params) {
  if (!storageReady()) return;
  await post(action, params).catch((error) => console.error("[storage] could not delete", params.public_id, error));
}
var removeImage = (publicId) => publicId ? remove("image/destroy", { public_id: publicId, invalidate: "true" }) : Promise.resolve();
var removePrivateFile = (publicId) => remove("raw/destroy", { public_id: publicId, type: "private" });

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
  photoUrl: client.photoUrl,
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
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include: { ...include, files: { orderBy: { createdAt: "desc" } } } });
  if (!client) throw new ApiError(404, "Client not found");
  return {
    ...summary(client, todayIn(session.timezone)),
    gender: client.gender,
    dateOfBirth: client.dateOfBirth && toDay(client.dateOfBirth),
    address: client.address,
    emergencyContact: client.emergencyContact,
    notes: client.notes,
    subscriptions: history(client),
    files: client.files.map(({ id: fileId, name, bytes, createdAt }) => ({ id: fileId, name, bytes, createdAt }))
  };
}
async function getOwnProfile(session) {
  const client = await db.client.findFirst({ where: { userId: session.userId, companyId: session.companyId }, include });
  if (!client) throw new ApiError(404, "Your profile was not found. Please contact the front desk.");
  const { name, email, phone, photoUrl, joinedOn, membership } = summary(client, todayIn(session.timezone));
  const { phone: orgPhone, address: orgAddress } = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  return { name, email, phone, photoUrl, joinedOn, membership, subscriptions: history(client), organization: { phone: orgPhone, address: orgAddress } };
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
  const deleted = await db.$transaction(async (tx) => {
    const client = await tx.client.findFirst({ where: { id, companyId: session.companyId }, include: { files: true } });
    if (!client) throw new ApiError(404, "Client not found");
    await tx.client.delete({ where: { id } });
    if (client.userId) {
      await tx.organizationMember.deleteMany({ where: { userId: client.userId, companyId: session.companyId } });
      await tx.user.deleteMany({ where: { id: client.userId, memberships: { none: {} } } });
    }
    await audit(tx, session, "client.delete", id, client.name);
    return client;
  });
  await Promise.all([removeImage(deleted.photoPublicId), ...deleted.files.map((f) => removePrivateFile(f.publicId))]);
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

// server/modules/files.ts
var MAX_FILES_PER_CLIENT = 20;
async function findClient(session, id) {
  const client = await db.client.findFirst({ where: { id, companyId: session.companyId }, include: { _count: { select: { files: true } } } });
  if (!client) throw new ApiError(404, "Client not found");
  return client;
}
async function saveOr(save, undo) {
  try {
    return await save;
  } catch (error) {
    await undo();
    throw error;
  }
}
async function setClientPhoto(session, id, bytes) {
  const client = await findClient(session, id);
  const photo = bytes && await uploadImage(`${session.companyId}/photos`, bytes);
  await saveOr(
    db.$transaction([
      db.client.update({ where: { id }, data: { photoUrl: photo?.url ?? null, photoPublicId: photo?.publicId ?? null } }),
      audit(db, session, photo ? "client.photo.set" : "client.photo.remove", id)
    ]),
    () => removeImage(photo?.publicId ?? null)
  );
  await removeImage(client.photoPublicId);
}
async function setLogo(session, bytes) {
  const company = await db.company.findUniqueOrThrow({ where: { id: session.companyId } });
  const logo = bytes && await uploadImage(`${session.companyId}/logo`, bytes);
  await saveOr(
    db.$transaction([
      db.company.update({ where: { id: company.id }, data: { logoUrl: logo?.url ?? null, logoPublicId: logo?.publicId ?? null } }),
      audit(db, session, logo ? "organization.logo.set" : "organization.logo.remove", company.id)
    ]),
    () => removeImage(logo?.publicId ?? null)
  );
  await removeImage(company.logoPublicId);
}
async function addClientFile(session, clientId, name, bytes) {
  const client = await findClient(session, clientId);
  if (client._count.files >= MAX_FILES_PER_CLIENT) throw new ApiError(409, `A client can have at most ${MAX_FILES_PER_CLIENT} files`);
  const { publicId } = await uploadPrivateFile(`${session.companyId}/files`, bytes);
  await saveOr(
    db.$transaction([
      db.clientFile.create({ data: { companyId: session.companyId, clientId, name, publicId, bytes: bytes.length } }),
      audit(db, session, "client.file.add", clientId, name)
    ]),
    () => removePrivateFile(publicId)
  );
}
async function findFile(session, clientId, id) {
  const file = await db.clientFile.findFirst({ where: { id, clientId, companyId: session.companyId } });
  if (!file) throw new ApiError(404, "File not found");
  return file;
}
async function openClientFile(session, clientId, id) {
  const file = await findFile(session, clientId, id);
  return new Response(null, { status: 302, headers: { Location: privateFileUrl(file.publicId), "Referrer-Policy": "no-referrer" } });
}
async function deleteClientFile(session, clientId, id) {
  const file = await findFile(session, clientId, id);
  await db.$transaction([db.clientFile.delete({ where: { id } }), audit(db, session, "client.file.delete", clientId, file.name)]);
  await removePrivateFile(file.publicId);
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
function fileName(req) {
  let name = "";
  try {
    name = decodeURIComponent(req.headers.get("x-file-name") ?? "");
  } catch {
  }
  return name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 150) || "File";
}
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
      return { user, organizations: await listOrganizations(session), uploads: storageReady() };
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
  {
    method: "PUT",
    pattern: "/auth/account",
    access: "owner",
    handle: async ({ session, body }) => {
      await enforceRateLimit(`password:${session.userId}`, 10, FIFTEEN_MINUTES);
      return updateOwnAccount(session, ownAccountInput.parse(await body()));
    }
  },
  // Organizations
  { method: "POST", pattern: "/organizations/switch", access: "any", handle: async ({ session, body }) => switchOrganization(session, switchInput.parse(await body()).membershipId) },
  { method: "POST", pattern: "/organizations", access: "owner", handle: async ({ session, body }) => createOrganization(session, organizationInput.parse(await body())) },
  { method: "GET", pattern: "/organizations/current", access: "owner", handle: ({ session }) => getOrganization(session) },
  { method: "PUT", pattern: "/organizations/current", access: "owner", handle: async ({ session, body }) => updateOrganization(session, organizationInput.parse(await body())) },
  { method: "PUT", pattern: "/organizations/current/logo", access: "owner", handle: async ({ session, file }) => setLogo(session, await file()) },
  { method: "DELETE", pattern: "/organizations/current/logo", access: "owner", handle: ({ session }) => setLogo(session, null) },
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
  { method: "PUT", pattern: "/clients/:id/photo", access: "owner", handle: async ({ session, params, file }) => setClientPhoto(session, params.id, await file()) },
  { method: "DELETE", pattern: "/clients/:id/photo", access: "owner", handle: ({ session, params }) => setClientPhoto(session, params.id, null) },
  { method: "POST", pattern: "/clients/:id/files", access: "owner", handle: async ({ req, session, params, file }) => addClientFile(session, params.id, fileName(req), await file()) },
  { method: "GET", pattern: "/clients/:id/files/:fileId", access: "owner", handle: ({ session, params }) => openClientFile(session, params.id, params.fileId) },
  { method: "DELETE", pattern: "/clients/:id/files/:fileId", access: "owner", handle: ({ session, params }) => deleteClientFile(session, params.id, params.fileId) },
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
async function readFile(req) {
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) throw new ApiError(400, "Choose a file");
  if (bytes.length > MAX_FILE_BYTES) throw new ApiError(413, "Files can be at most 4 MB");
  return bytes;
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
    const ctx = { req, params, body: () => readJson(req), file: () => readFile(req) };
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
    if (size > MAX_FILE_BYTES) {
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Connection", "close");
      res.end(JSON.stringify({ error: "Files can be at most 4 MB" }));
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
