import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // In development the API runs on port 8000. In production, set VITE_API_BASE_URL.
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
