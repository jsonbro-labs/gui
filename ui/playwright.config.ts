import { defineConfig } from "@playwright/test";

// The tests drive the real server with the UI built into it: `pnpm build` and
// `cargo build --no-default-features --features web` come first.
export default defineConfig({
  testDir: "tests",
  testIgnore: "page.spec.ts",
  outputDir: "../target/playwright",
  timeout: 20_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    // The browser of the computer, so that none has to be downloaded.
    channel: process.env.CI ? undefined : "chrome",
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
    screenshot: "only-on-failure",
  },
});
