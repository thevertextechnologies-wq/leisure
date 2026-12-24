// Bundles server/** into one Vercel function, api/portal.js.
import { build } from "esbuild";

await build({
  entryPoints: ["server/node-adapter.ts"],
  outfile: "api/portal.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  packages: "external",
  logLevel: "warning",
});
console.log("Built api/portal.js");
