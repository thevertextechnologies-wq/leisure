// A private PostgreSQL for local development; data lives in .localdb.
// Leave it running in its own terminal: npm run db:local
import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

const pg = new EmbeddedPostgres({
  databaseDir: ".localdb",
  user: "leisure",
  password: "leisure",
  port: 54329,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  onLog: () => {},
});

const firstRun = !existsSync(".localdb/PG_VERSION");
if (firstRun) await pg.initialise();
await pg.start();
if (firstRun) {
  await pg.createDatabase("leisure");
  await pg.createDatabase("leisure_test");
}
console.log("Local database ready on 127.0.0.1:54329 (Ctrl+C to stop)");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await pg.stop();
    process.exit(0);
  });
}
setInterval(() => {}, 1 << 30);
