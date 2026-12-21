import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const srcAlias = {
  "@": fileURLToPath(new URL("../src", import.meta.url)),
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  resolve: { alias: srcAlias },
  server: {
    host: "127.0.0.1",
    port: 4317,
    strictPort: true,
  },
});
