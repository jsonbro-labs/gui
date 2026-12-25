import { example, expect, test } from "./app";

test("the tree opens and closes, and the text follows", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.view("Visual");
  const row = (name: string) => app.tree.getByRole("treeitem").filter({ hasText: name });
  await row("customer").click();
  await expect(app.current(app.formatted)).toContainText('"customer": {');
  await page.keyboard.press("ArrowLeft");
  await expect(row("loyaltyTier")).toHaveCount(0);
  await expect(row("customer")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await row("loyaltyTier").click();
  await expect(app.current(app.formatted)).toContainText('"loyaltyTier": "gold"');

  const inspector = app.pane("Selected value");
  await expect(inspector.getByText("$.order.customer.loyaltyTier")).toBeVisible();
  await expect(inspector.getByLabel("Value", { exact: true })).toHaveText("gold");
  await expect(inspector.getByText("4 characters")).toBeVisible();
  await inspector.getByRole("button", { name: "Copy the value" }).click();
  await expect(app.toast("Copied the value")).toBeVisible();
  expect(await app.clipboard()).toBe("gold");

  // Selecting in the text selects in the tree.
  await app.formatted.getByText('"city"').click();
  await expect(app.current(app.tree)).toContainText('"Bologna"');
  await app.pane("Structure").getByRole("navigation").getByRole("button", { name: "address" }).click();
  await expect(app.current(app.tree)).toContainText("4 properties");
});

test("levels", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.view("Visual");
  const structure = app.pane("Structure");
  await structure.getByRole("button", { name: "Collapse everything" }).click();
  await expect(app.tree.getByRole("treeitem")).toHaveCount(2);
  await structure.getByRole("button", { name: "Levels" }).click();
  await page.getByRole("menuitem", { name: "One level more" }).click();
  await expect(app.tree.getByRole("treeitem")).toHaveCount(12);
  await structure.getByRole("button", { name: "Expand everything" }).click();
  await expect(app.tree.getByText("trackingNumber")).toBeVisible();
});

test("the graph", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.view("Visual");
  await expect(app.tree).toBeVisible();
  await page.keyboard.press("ControlOrMeta+g");
  const card = (name: string) => app.graph.getByRole("group", { name, exact: true });
  await expect(card("customer")).toBeVisible();
  await app.graph.focus();
  await page.keyboard.press("0");
  await expect(card("items")).toBeInViewport();
  await card("customer").getByText('"gold"').click();
  await expect(app.current(app.formatted)).toContainText('"loyaltyTier": "gold"');
  await page.keyboard.press("ArrowDown");
  await expect(app.current(app.graph)).toContainText("address");
  await page.keyboard.press("Enter");
  await expect(card("address")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(card("address")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(app.current(app.graph)).toContainText('"Via Roma 14"');
  await page.keyboard.press("ArrowLeft");
  await expect(app.current(app.graph)).toContainText(/address/);
  await expect(card("address")).toBeVisible();

  // Zooming, and moving with the pointer.
  const value = page.getByRole("button", { name: /^\d+%$/ });
  await value.click();
  await expect(value).toHaveText("100%");
  await page.getByRole("button", { name: "Larger" }).click();
  await expect(value).toHaveText("120%");
  const layer = page.locator(".graph-layer");
  const before = await layer.getAttribute("style");
  const box = (await app.graph.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + 6);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 60);
  await page.mouse.up();
  expect(await layer.getAttribute("style")).not.toBe(before);
});

test("a long list in the graph shows a part", async ({ app, page }) => {
  await app.start([app.file("long.json", JSON.stringify(Array.from({ length: 100 }, (_, n) => n * n)))], { picture: "graph", openAs: "visual" });
  await expect(app.graph.getByText("80 more below")).toBeVisible();
  await app.graph.getByText("80 more below").click();
  await expect(app.graph.getByText("20 more above")).toBeVisible();
  await expect(app.graph.getByText("60 more below")).toBeVisible();
  // The keyboard goes to the selected row, wherever the card was scrolled to.
  await app.graph.focus();
  await page.keyboard.press("ArrowDown");
  await expect(app.current(app.graph)).toBeInViewport();
});

test("the search goes through the tree and opens what is closed", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.view("Visual");
  await app.pane("Structure").getByRole("button", { name: "Collapse everything" }).click();
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("Bologna");
  await expect(app.current(app.tree)).toContainText('"Bologna"');
  await expect(app.tree.locator(".hit.current")).toHaveText('"Bologna"');
});

test("panes hide and take all the room", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.view("Visual");
  await page.getByRole("button", { name: "Show the text" }).click();
  await expect(app.formatted).toHaveCount(0);
  await page.getByRole("button", { name: "Show the selected value" }).click();
  await expect(app.pane("Selected value")).toHaveCount(0);
  await page.getByRole("button", { name: "Show the text" }).click();
  await page.getByRole("radio", { name: "Input" }).click();
  await expect(app.input).toContainText("ord_8Fh2KpQ");
  await page.getByRole("button", { name: "Give Structure all the room" }).click();
  await expect(app.input).toHaveCount(0);
  await page.getByRole("button", { name: "Show the other panes" }).click();
  await expect(app.input).toBeVisible();
  await expect.poll(async () => (await app.settings()).inspector).toBe(false);
});

test("JSON inside of a string opens", async ({ app, page }) => {
  await app.start([app.file("nested.json", JSON.stringify({ body: '{"inner": [1, 2]}', at: 1786700482 }))], { openAs: "visual" });
  await app.tree.getByText("body").click();
  await app.pane("Selected value").getByRole("button", { name: "Open as JSON" }).click();
  await expect(app.tree.getByText("inner")).toBeVisible();
  await expect(page).toHaveTitle(/body as JSON/);
});
