/** Takes the screenshots that images/build.py puts a frame around. */
import { type App, example, test } from "./app";

const folder = process.env.PICTURES;
test.skip(!folder, "only for images/build.py");

const take = (app: App, name: string) => app.page.waitForTimeout(400).then(() => app.page.screenshot({ path: `${folder}/${name}.png` }));
const look = { mode: "dark", sidebar: false };

test.describe("one window", () => {
  // 2028 pixels wide, which is the room in the frame.
  test.use({ deviceScaleFactor: 1.69, viewport: { width: 1200, height: 750 } });

  test("format", async ({ app }) => {
    await app.start([example("needs-repair.json")], look);
    await app.formatted.getByText('"loyaltyTier"').click();
    await take(app, "format");
  });

  test("visual and graph", async ({ app, page }) => {
    await app.start([example("order.json")], look);
    await app.view("Visual");
    await app.tree.getByText("loyaltyTier").click();
    await take(app, "visual");
    await page.keyboard.press("ControlOrMeta+g");
    await page.getByRole("button", { name: "Show the text" }).click();
    await page.getByRole("button", { name: "Show the selected value" }).click();
    const fit = page.getByRole("button", { name: "Fit the whole graph" });
    await fit.click();
    // With all of it open the cards are too small to read.
    for (const name of ["totals", "shipment", "payment", "flags"]) {
      await app.graph.getByRole("button", { name: `Collapse ${name}`, exact: true }).first().click();
    }
    await app.graph.getByText("loyaltyTier").click();
    await fit.click();
    await take(app, "graph");
  });

  test("diff", async ({ app, page }) => {
    await app.start([example("order.json"), example("order-shipped.json")], look);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await take(app, "diff");
  });

  test("history", async ({ app, page }) => {
    await app.start([example("events.ndjson")], { mode: "dark" });
    await app.restart([example("needs-repair.json")]);
    await app.restart([example("order-shipped.json")]);
    await app.restart([example("order.json")]);
    await page.getByText("needs-repair.json").hover();
    await page.getByRole("button", { name: "Pin needs-repair.json" }).click();
    await app.formatted.getByText('"loyaltyTier"').click();
    await take(app, "history");
  });

  test("settings", async ({ app, page }) => {
    await app.start([example("order.json")], look);
    await page.keyboard.press("ControlOrMeta+,");
    await page.getByRole("button", { name: "Text & display" }).click();
    await take(app, "settings");
  });
});

test.describe("four themes", () => {
  test.use({ deviceScaleFactor: 1.255, viewport: { width: 800, height: 504 } });

  for (const [name, theme] of [
    ["jsonbro-light", { mode: "light" }],
    ["catppuccin-mocha", { mode: "dark", darkTheme: "catppuccin-mocha" }],
    ["gruvbox-light", { mode: "light", lightTheme: "gruvbox-light" }],
    ["solarized-dark", { mode: "dark", darkTheme: "solarized-dark" }],
  ] as const) {
    test(name, async ({ app }) => {
      await app.start([example("order.json")], { ...look, ...theme, sideText: false });
      await app.view("Visual");
      await app.tree.getByText("loyaltyTier").click();
      await take(app, `theme-${name}`);
    });
  }
});
