import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { config } from "dotenv";
import { defineConfig, type Plugin } from "vite";

/** Serves /api/v1/* from server/ during `npm run dev`, like the Vercel function does in production. */
function apiDevServer(): Plugin {
  return {
    name: "api-dev",
    configureServer(server) {
      config({ path: ".env.local", override: false, quiet: true });
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/v1/")) return next();
        try {
          const mod = await server.ssrLoadModule("/server/node-adapter.ts");
          await mod.default(req, res);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  // Fixed port: APP_URL must match the browser's origin.
  server: { port: 5180, strictPort: true, watch: { ignored: ["**/.localdb/**"] } },
  plugins: [apiDevServer(), react(), tailwindcss()],
});
