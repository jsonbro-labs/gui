import { defineConfig } from "@playwright/test";
import program from "./playwright.config";

// The same tests, and page.spec.ts, for the page that has the engine in it. `pnpm build:page`
// comes first. It is served in a folder, as GitHub Pages does.
const served = "http://localhost:4178/gui/";

export default defineConfig<{ served: string }>(program, {
  testIgnore: "pictures.spec.ts",
  outputDir: "../target/playwright-page",
  webServer: {
    command: "pnpm exec vite preview . --mode page --base /gui/ --port 4178 --strictPort",
    url: served,
    reuseExistingServer: false,
  },
  use: { served },
});
