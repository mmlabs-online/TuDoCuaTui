import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";

import { devTokenProxy } from "./dev/devTokenProxy";
import { SHELL_NAVIGATIONS } from "./src/shared/appPaths";

// Bound to loopback only: the dev proxy adds a real token, so the dev server must not be reachable from the LAN.
const host = "127.0.0.1";
const port = Number(process.env.TUDO_DEV_PORT || 8443);

// Vite config — https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    devTokenProxy(),
    // App shell only (F-1001): no API or data caching (R1, D44).
    VitePWA({
      injectRegister: false, // src/lib/appUpdate.ts registers it
      manifest: false, // public/manifest.webmanifest
      workbox: {
        globPatterns: ["index.html", "assets/**/*.{js,css}"],
        navigateFallbackAllowlist: SHELL_NAVIGATIONS,
        inlineWorkboxRuntime: true,
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: { host, port, strictPort: true },
  // `pnpm preview` never proxies: no token injection outside `pnpm dev`.
  // Its own port, so a preview service worker never takes over the dev origin.
  preview: { host, port: port + 1, proxy: {} },
});
