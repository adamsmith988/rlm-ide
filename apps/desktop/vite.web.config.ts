import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Browser-only preview of the Electron renderer (mock IPC). Not a production web app. */
export default defineConfig({
  root: resolve(__dirname, "src/renderer"),
  plugins: [
    {
      name: "prefer-web-index",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === "/" || req.url?.startsWith("/index.html")) req.url = "/index.web.html";
          next();
        });
      },
    },
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@rlm/contracts": resolve(__dirname, "../../packages/contracts/src/index.ts"),
      "@rlm/core": resolve(__dirname, "../../packages/core/src/index.ts"),
      "@rlm/adapters": resolve(__dirname, "../../packages/adapters/src/index.ts"),
      "@rlm/inference": resolve(__dirname, "../../packages/inference/src/index.ts"),
      "@rlm/team": resolve(__dirname, "../../packages/team/src/index.ts"),
      "@rlm/hub": resolve(__dirname, "../../packages/hub/src/index.ts"),
      // Broken pnpm junctions after partial install — fall back to the web-preview node_modules.
      "@fontsource/inter": resolve(__dirname, "../../../.tmp-vite-web/node_modules/@fontsource/inter"),
      "@fontsource/jetbrains-mono": resolve(__dirname, "../../../.tmp-vite-web/node_modules/@fontsource/jetbrains-mono"),
      "@fontsource/playfair-display": resolve(__dirname, "../../../.tmp-vite-web/node_modules/@fontsource/playfair-display"),
      "@fontsource/vazirmatn": resolve(__dirname, "node_modules/@fontsource/vazirmatn"),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
  },
});
