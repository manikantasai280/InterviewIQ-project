import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the site runs on :5173 and forwards /api to the FastAPI server.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { chunkSizeWarningLimit: 900 },
  test: { environment: "node" },
});
