import AxeBuilder from "@axe-core/playwright";
import { example, expect, test } from "./app";

test("settings apply at once and are still there after a restart", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("radio", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await settings.getByRole("button", { name: "Gruvbox Light", exact: true }).click();
  await expect(app.status).toContainText("Gruvbox Light");

  await settings.getByRole("button", { name: "Text & display" }).click();
  await settings.getByRole("spinbutton", { name: "Document text size" }).fill("18");
  await expect(app.formatted).toHaveCSS("font-size", "18px");
  await settings.getByRole("button", { name: "Increase text size" }).click();
  await expect(page.locator("body")).toHaveCSS("font-size", "14px");
  await settings.getByRole("combobox", { name: "Document font" }).selectOption({ index: 1 });
  await expect.poll(async () => (await app.settings()).codeFont).not.toBe("");

  await settings.getByRole("button", { name: "Format", exact: true }).click();
  await settings.getByRole("spinbutton", { name: "Indent" }).fill("4");
  await expect(app.formatted.getByText('"order": {')).toHaveText(/^ {4}"order"/);
  await settings.getByRole("radio", { name: "Values", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+,");
  await expect(settings).toBeHidden();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(page.getByRole("search").getByRole("combobox")).toHaveValue("values");
  await expect.poll(() => app.settings()).toMatchObject({ searchScope: "values", mode: "light", lightTheme: "gruvbox-light", codeSize: 18, indent: 4 });

  await app.restart([example("order.json")]);
  await expect(app.formatted).toHaveCSS("font-size", "18px");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.keyboard.press("ControlOrMeta+,");
  await settings.getByRole("button", { name: "Backup & reset" }).click();
  await expect(settings.getByText(/Changed settings \(\d+\)/)).toBeVisible();
  await settings.getByRole("button", { name: "Reset…" }).click();
  await settings.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(app.formatted).toHaveCSS("font-size", "13px");
});

test("settings are found by a word", async ({ app, page }) => {
  await app.start();
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await page.keyboard.type("status bar");
  await settings.getByRole("switch", { name: "Status bar" }).click();
  await expect(app.page.locator(".statusbar")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("zzz");
  await expect(settings.getByText("No setting matches “zzz”")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
});

test("a theme is made, imported and deleted", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: "New theme" }).click();
  await settings.getByRole("textbox", { name: "Theme name" }).fill("Mine");
  await settings.getByRole("textbox", { name: "Canvas hex value" }).fill("#102030");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 32, 48)");
  await page.keyboard.press("Escape");
  await expect(settings.getByRole("alertdialog")).toBeVisible();
  await settings.getByRole("button", { name: "Keep editing" }).click();
  await settings.getByRole("button", { name: "Add theme" }).click();
  await expect(app.status).toContainText("Mine");
  await settings.getByRole("button", { name: /^Mine/ }).hover();
  await settings.getByRole("button", { name: "Delete: Mine" }).click();
  await expect(app.status).toContainText("JSONBro Dark");

  await settings.getByRole("button", { name: "Paste…" }).click();
  await page.getByRole("textbox", { name: "Color scheme" }).fill("background #282828\nforeground #ebdbb2\ncolor1 #cc241d\ncolor2 #98971a\ncolor3 #d79921\ncolor4 #458588\ncolor5 #b16286\ncolor6 #689d6a");
  await page.getByRole("button", { name: "Read theme" }).click();
  await expect(settings.getByText("Import theme")).toBeVisible();
  await settings.getByRole("button", { name: "Discard", exact: true }).click();
  await settings.getByRole("button", { name: "Discard changes" }).click();
  await expect(settings.getByText("Your own themes")).toBeVisible();
});

test("commands by name, and recent files", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Commands" });
  await page.keyboard.type("go visual");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(app.tree).toBeVisible();
  // A page cannot open a file again by itself.
  if (app.served) return;
  await page.keyboard.press("ControlOrMeta+n");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("order.json");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(app.formatted.getByText('"id": "ord_8Fh2KpQ",')).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
});

test.describe("while New is still busy, as on a slow computer", () => {
  test.skip(({ served }) => !!served, "there is no server to make slow");
  let finish: () => void;
  test.beforeEach(async ({ app, page }) => {
    const finished = new Promise<void>((done) => (finish = done));
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "clear") await finished;
      await route.continue();
    });
    await app.start([example("order.json")]);
    await page.keyboard.press("ControlOrMeta+n");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("combobox")).toBeFocused();
  });

  test("a file that is opened stays open", async ({ app, page }) => {
    await page.keyboard.type("order.json");
    await expect(page.getByRole("option")).toHaveCount(1);
    const opened = page.waitForResponse((response) => response.request().postDataJSON()?.command === "historyOpen");
    await page.keyboard.press("Enter");
    await opened;
    finish();
    await expect(app.toast("Cleared")).toBeVisible();
    await expect(app.formatted.getByText('"id": "ord_8Fh2KpQ",')).toBeVisible();
  });

  test("the commands keep the focus", async ({ app, page }) => {
    await page.keyboard.type("order");
    finish();
    await expect(app.toast("Cleared")).toBeVisible();
    await page.keyboard.type(".json");
    await expect(page.getByRole("combobox")).toHaveValue("order.json");
  });
});

test("the history is pinned, renamed, filtered and removed", async ({ app, page }) => {
  await app.start([app.file("one.json", "[1]")]);
  await app.restart([app.file("two.json", "[2]")]);
  const history = page.getByRole("complementary");
  const entries = history.getByRole("listitem");
  await expect(entries).toHaveCount(2);
  await entries.filter({ hasText: "one.json" }).hover();
  await history.getByRole("button", { name: "Pin one.json", exact: true }).click();
  await expect(entries.first()).toContainText("one.json");
  await history.getByRole("button", { name: "Rename one.json" }).click();
  await page.keyboard.type("Numbers");
  await page.keyboard.press("Enter");
  await expect(entries.first()).toContainText("Numbers");
  await history.getByRole("textbox", { name: "Filter the history" }).fill("numb");
  await expect(entries).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(entries).toHaveCount(2);
  await history.getByRole("button", { name: "Choose what to remove" }).click();
  await history.getByRole("button", { name: "All", exact: true }).click();
  await history.getByRole("button", { name: "Remove 2" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(history.getByText("No documents yet")).toBeVisible();
  if (app.served) await expect(history.getByRole("radio", { name: "Files" })).toHaveCount(0);
  else {
    await history.getByRole("radio", { name: "Files" }).click();
    await expect(entries).toHaveCount(2);
  }
  await page.keyboard.press("ControlOrMeta+b");
  await expect(history).toBeHidden();
});

test("nothing is written when the history is off", async ({ app, page }) => {
  await app.start([example("order.json")], { keepHistory: false });
  await expect(app.formatted).toBeVisible();
  await expect(page.getByRole("complementary").getByText("The history is turned off.")).toBeVisible();
});

test("a settings file that is broken is left alone", async ({ app, page }) => {
  await app.writeSettings("{ mine");
  await app.start();
  await page.getByRole("button", { name: "Hide the history" }).click();
  await expect(app.toast(/Settings are not kept/)).toBeVisible();
  expect(await app.settings()).toEqual({});
});

test("dragging the line between two panes", async ({ app, page }) => {
  await app.start([example("order.json")]);
  const line = page.getByRole("separator", { name: "Width of the input" });
  const box = (await line.boundingBox())!;
  const before = (await app.pane("Input").boundingBox())!.width;
  await page.mouse.move(box.x + 4, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 204, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await app.pane("Input").boundingBox())!.width - before)).toBeGreaterThan(197);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => Math.round((await app.pane("Input").boundingBox())!.width - before)).toBeLessThan(195);
  await line.dblclick();
  await expect.poll(async () => Math.round((await app.pane("Input").boundingBox())!.width - before)).toBe(0);
});

for (const mode of ["light", "dark"] as const) {
  test(`everything can be read and reached in ${mode}`, async ({ app, page }) => {
    test.slow();
    await app.start([example("needs-repair.json")], { mode });
    const check = async (where: string) => {
      // The pictures of the themes are no text to read.
      const { violations } = await new AxeBuilder({ page }).exclude(".swatch").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const found = violations.map(({ id, nodes }) => `${where}: ${id}: ${nodes.slice(0, 3).map((n) => `${n.target} ${n.failureSummary}`).join("\n")}`);
      expect.soft(found).toEqual([]);
    };
    await expect(app.formatted).toBeVisible();
    await page.keyboard.press("ControlOrMeta+f");
    await page.keyboard.type("name");
    await expect(page.getByText("1 of 4")).toBeVisible();
    await check("format");
    await app.view("Visual");
    await expect(app.tree).toBeVisible();
    await check("tree");
    await page.getByRole("radio", { name: "Graph" }).click();
    await expect(app.graph.getByRole("group").first()).toBeVisible();
    await check("graph");
    await page.keyboard.press("ControlOrMeta+k");
    await check("commands");
    await page.keyboard.press("Escape");
    await app.restart([example("order.json"), example("order-shipped.json")]);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await page.keyboard.press("Alt+ArrowDown");
    await page.keyboard.press("Alt+r");
    await expect(page.getByText("1 applied, 1 rejected")).toBeVisible();
    await check("diff");
    await page.keyboard.press("ControlOrMeta+,");
    for (const section of ["Themes", "Text & display", "Layout", "Compare", "History", "Shortcuts", "Backup & reset"]) {
      await page.getByRole("dialog").getByRole("button", { name: section, exact: true }).click();
      await check(section);
    }
  });
}

test("a narrow window loses nothing", async ({ app, page }) => {
  await page.setViewportSize({ width: 720, height: 480 });
  await app.start([example("order.json"), example("order-shipped.json")]);
  for (const view of ["Format", "Visual", "Diff"] as const) {
    await app.view(view);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
  }
  await expect(page.getByRole("button", { name: "Save merged" })).toBeInViewport({ ratio: 0.9 });
  for (const width of [720, 1309]) {
    await page.setViewportSize({ width, height: 800 });
    const pane = (await app.pane("Changes").boundingBox())!;
    const last = (await page.getByRole("button", { name: "Copy the change", exact: true }).boundingBox())!;
    expect(last.x + last.width).toBeLessThanOrEqual(pane.x + pane.width);
    const apply = (await page.getByRole("button", { name: "Apply", exact: true }).boundingBox())!;
    if (width > 720) expect(Math.abs(last.y - apply.y)).toBeLessThan(6);
  }
  await expect(page.getByRole("button", { name: "Settings" })).toBeInViewport({ ratio: 0.9 });
});
