import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const worker = "http://127.0.0.1:8787";

/** Paths the Worker still owns. The Vite server proxies them so a sign-in cookie is on this origin. */
const workerPaths = [
  "/api",
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/forgot-password",
  "/reset-password",
  "/invite",
  "/check-email",
  "/consent",
  "/error",
  "/profile",
  "/apps",
  "/security",
  "/security/not-me",
  "/privacy",
  "/access",
  "/admin",
  "/assets",
  "/brand",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
];

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) },
  },
  build: {
    outDir: "../dist/client",
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    proxy: Object.fromEntries(workerPaths.map((path) => [path, worker])),
  },
});
