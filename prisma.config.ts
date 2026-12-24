import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: ".env.local", override: false, quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: {
    // Migrations need a direct connection; Supabase's transaction pooler can't run them.
    url: process.env["DIRECT_URL"] || process.env["DATABASE_URL"],
  },
});
