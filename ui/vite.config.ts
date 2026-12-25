import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `pnpm dev` needs `cargo run --bin jsonbro-web -- --port 7878` beside it. Open the address
// of this server with the `?key=…` that one prints.
const server = "http://127.0.0.1:7878";

export default defineConfig({
  plugins: [react()],
  // The oldest WebKit of a macOS that Tauri supports here, and of WebKitGTK 4.1.
  build: { target: ["safari15", "chrome105"], outDir: "dist", emptyOutDir: true },
  server: { proxy: { "/api": { target: server, changeOrigin: true, headers: { origin: server } } } },
});
