# Leisure CRM

One owner, several organizations. The owner switches between them in the sidebar; each has its own
clients and membership plans. Clients get a login and see only their own membership.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill it in (skip if .env.local exists)
npm run db:local             # PostgreSQL on port 54329; keep this terminal open
npm run db:deploy            # create the tables
npm run db:seed              # create the owner and first organization
npm run dev                  # http://localhost:5180
```

For the local database, `DATABASE_URL` and `DIRECT_URL` are both
`postgresql://leisure:leisure@127.0.0.1:54329/leisure`.

`npm test` runs the API tests against a separate `leisure_test` database.

## Structure

| Path | What it is |
| --- | --- |
| `prisma/schema.prisma` | Database. Every business table has `companyId`. |
| `server/routes.ts` | All endpoints and who may call them |
| `server/router.ts` | Origin, sign-in, role and organization checks |
| `server/modules/` | Clients, plans, organizations |
| `src/portal/` | The React portal |

Every query in `server/modules` must filter on `session.companyId`.

## Files

Photos, logos and client documents are stored in Cloudinary (`server/storage.ts`); the database keeps only
the reference. Documents are private and open through links that expire after 5 minutes.

## Deploy (Vercel + Neon or Supabase)

Set `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, the three `CLOUDINARY_` values and `APP_URL` (the exact public address), run
`npm run db:deploy` and `npm run db:seed` against the production database, then deploy.
Run `npm run build` and commit `api/portal.js` after server changes.

Lost owner password: set `SEED_OWNER_PASSWORD` in `.env.local`, then `npm run owner:password`.
