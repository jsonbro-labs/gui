import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// `pnpm dev` needs `cargo run --bin jsonbro-web -- --port 7878` beside it. Open the address
// of this server with the `?key=…` that one prints.
const server = "http://127.0.0.1:7878";

/** What `src/server.rs` sends with the UI, as far as a page can say it of itself: nothing is
 * loaded from elsewhere, and nothing is sent there. */
const POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'";
const DESCRIPTION = "Format, picture and compare JSON in the browser, even when it is broken. Your documents stay on your computer.";

/** What only the page of a web server needs in its head. */
const head: Plugin = {
  name: "jsonbro-page-head",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" },
    { tag: "meta", attrs: { name: "description", content: DESCRIPTION }, injectTo: "head" },
    { tag: "meta", attrs: { property: "og:title", content: "JSONBro" }, injectTo: "head" },
    { tag: "meta", attrs: { property: "og:description", content: DESCRIPTION }, injectTo: "head" },
  ],
};

// With `--mode page` the engine runs in the page, instead of a program that the page asks.
// The result is files for any web server, at any address (`pnpm build:page`).
export default defineConfig(({ mode, command }) => {
  const page = mode === "page";
  const engine = { find: /^\.\.?\/api$/, replacement: fileURLToPath(new URL("src/page/api.ts", import.meta.url)) };
  return {
    plugins: [react(), ...(page && command === "build" ? [head] : [])],
    base: page ? "./" : "/",
    resolve: { alias: page ? [engine] : [] },
    worker: { format: "es" },
    // The oldest WebKit of a macOS that Tauri supports here, and of WebKitGTK 4.1.
    build: { target: ["safari15", "chrome105"], outDir: page ? "dist-page" : "dist", emptyOutDir: true },
    server: { proxy: { "/api": { target: server, changeOrigin: true, headers: { origin: server } } } },
  };
});
