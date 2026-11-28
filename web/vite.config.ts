import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

// `npm run dev` proxies the API to the server on 8030 (`uvicorn kategna.server:app --port 8030`).
// Vite answers only localhost unless KATEGNA_DEV_HOSTS lists other names it may be reached by,
// comma-separated, e.g. a Tailscale name that proxies to it.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api": "http://127.0.0.1:8030" },
    allowedHosts: env.KATEGNA_DEV_HOSTS ? env.KATEGNA_DEV_HOSTS.split(",").map((h) => h.trim()) : [],
  },
});
