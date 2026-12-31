// Bundles server/** twice: into one Vercel function, api/portal.js, and into the always-running server for Railway.
import { build } from "esbuild";

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  packages: "external",
  logLevel: "warning",
};
await Promise.all([
  build({ ...shared, entryPoints: ["server/node-adapter.ts"], outfile: "api/portal.js" }),
  build({ ...shared, entryPoints: ["server/main.ts"], outfile: "dist-server/main.js" }),
]);
console.log("Built api/portal.js and dist-server/main.js");
