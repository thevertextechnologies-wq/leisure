# Fitness Journey CRM

One owner, several organizations, one portal. The owner switches organizations with the tabs at the top;
each has its own clients, team, places, money and settings. The first one is a gym in Dubai.

## Who sees what

| Role | Reaches |
| --- | --- |
| Owner | Everything, in every organization: settings, places, modules, activity log |
| Manager | The whole organization except its settings; may correct attendance and manage staff |
| Receptionist | Clients, memberships, payments, check-ins, tickets, team tools |
| Accountant | Payments, receipts, unpaid balances and reports; not the clients' profiles |
| Trainer | Their own clients' training, classes, tasks, team messages |
| Gym staff | Own attendance, tasks, messages and tickets; no clients and no money |
| Client | Own profile, membership, receipts, training, pictures, class bookings, tickets |

Modules: check-ins, training, classes, payments, task boards, team messages, tickets, announcements,
attendance with location, staff, reports and the AI assistant. The owner can turn each one off in Settings.

An organization is a gym or an online store (`Company.kind`, `modulesFor` in `shared/config.ts`). A store has products with type, SKU,
quantity and picture, and a history of sales, deliveries, returns and counts (`server/modules/products.ts`), instead of clients,
subscriptions, check-ins, classes, training, payments and reports.

- **Attendance**: the team has shifts and clocks in and out; clients only check in. Both work only within the radius of a
  location (Settings, 75 m or about 100 steps by default).
- **Subscriptions** are lengths (monthly, 3 months, 6 months, 1 year or any other), each with a usual price. The expiry follows
  from the start date and can be changed. A renewal continues the day after the current membership.
- **Payments** are only recorded, there is no payment gateway. Money and credit pay the oldest membership first; the rest is
  credit for the next renewal (`server/modules/accounts.ts`). The receipt voucher keeps the client's plan, trainer and training of that day.
- **Notices**: 7, 3 and 1 days before a membership ends, and after it, the front desk and the client see it under the bell.
  They are brought up to date when a bell looks for news, so no scheduled job is needed. No email or SMS is sent; the
  WhatsApp button opens a ready message.
- **App tour** opens at the first sign-in, and again from the profile menu.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill it in (skip if .env.local exists)
npm run db:local             # PostgreSQL on port 54329; keep this terminal open
npm run db:deploy            # create or update the tables
npm run db:seed              # create the owner and first organization
npm run dev                  # http://localhost:5180
```

For the local database, `DATABASE_URL` and `DIRECT_URL` are both
`postgresql://leisure:leisure@127.0.0.1:54329/leisure`.

## Structure

| Path | What it is |
| --- | --- |
| `prisma/schema.prisma` | Database. Every business table has `companyId`. |
| `server/routes.ts` | All endpoints and who may call them |
| `server/router.ts` | Origin, sign-in, role, module and organization checks |
| `server/modules/` | One file per module |
| `shared/config.ts` | Roles, modules, countries: used by server and portal |
| `src/portal/` | The React portal |

Rules for new code:

- Every query in `server/modules` filters on `session.companyId`.
- Changes go through `api()` in `src/portal/api.ts`. It sends an `idempotency-key`, and `server/idempotency.ts`
  makes sure a repeated request is saved once. Routes that return secrets are marked `secret: true` and not stored.
- Texts on screen go through `t("...")`.

## Tests

`npm test` (needs `npm run db:local`). Each file has its own database.

| File | Covers |
| --- | --- |
| `security.test.ts` | Every endpoint: sign-in, other websites, roles, other organizations, odd input; sessions, two-step sign-in, files |
| `api.test.ts`, `team.test.ts` | Clients, payments, classes, attendance, boards, chat, tickets, training |
| `assistant.test.ts` | AI: names hidden, role limits, nothing saved without approval; idempotency |
| `portal.test.ts` | Translations are complete; lost connections and double clicks |
| `units.test.ts` | Dates, VAT, passwords, limits |

A new endpoint is covered by `security.test.ts` by itself.

## Languages

English, Arabic, Urdu and Hindi, chosen per device. Translations are in `src/portal/languages/`: `texts` for the
portal and `messages` for what the server sends. `npm test` names every text that is missing.

## AI assistant

Uses OpenRouter (`server/ai.ts`). It looks things up with the rights of the person asking and can only propose
changes; a person approves each one. Clients' names are replaced by codes, and emails and phone numbers are
removed, before anything is sent. The free plan allows 50 requests a day; one question uses 2 or more.

## Files

Photos, logos and documents are stored in Cloudinary (`server/storage.ts`); the database keeps only
the reference. Documents are private and open through links that expire after 5 minutes.

## Deploy (Vercel + Neon)

Set the variables of `.env.example` (without the `SEED_` ones), with `APP_URL` as the exact public address.
For a release: run `npm run db:deploy` against the production database, then `npm run build`, commit
`api/portal.js` and push.

Lost owner password or authenticator: set `SEED_OWNER_PASSWORD` in `.env.local`, then `npm run owner:password`.
