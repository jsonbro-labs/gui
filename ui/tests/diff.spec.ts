import { readFileSync } from "node:fs";
import { type App, example, expect, test } from "./app";

const both = [example("order.json"), example("order-shipped.json")];
const changes = (app: App) => app.page.getByRole("listbox", { name: "Changes" });
const original = (app: App) => app.page.getByRole("tree", { name: "Original document" });

test("two files are compared, and changes are applied and rejected", async ({ app, page }) => {
  await app.start(both);
  await expect(changes(app).getByRole("option")).toHaveCount(11);
  await expect(original(app).locator(".line.mark")).toContainText('"status": "confirmed"');
  await changes(app).getByRole("option").first().click();
  await page.keyboard.press("a");
  await expect(original(app).locator(".line").nth(3)).toContainText('"status": "shipped"');
  await expect(changes(app).getByRole("option").first()).toContainText("Applied");
  await expect(page).toHaveTitle(/^• /);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("r");
  await expect(page.getByText("1 applied, 1 rejected of 11 changes")).toBeVisible();
  // Deciding went on to the next one.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("u");
  await expect(page.getByText("1 applied, 0 rejected of 11 changes")).toBeVisible();

  await page.getByRole("button", { name: /^Added/ }).click();
  await expect(changes(app).getByRole("option")).toHaveCount(1);
  await page.getByRole("button", { name: "Apply all" }).click();
  await expect(app.toast("Applied all added changes")).toBeVisible();
  await page.getByRole("button", { name: /^All/ }).click();
  await expect(page.getByText("2 applied, 0 rejected")).toBeVisible();
  await page.getByRole("button", { name: "Apply all" }).click();
  await expect(page.getByText("11 applied")).toBeVisible();

  const saving = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+s");
  const merged = JSON.parse(readFileSync(await (await saving).path(), "utf8"));
  expect(merged.order.status).toBe("shipped");
  expect(merged.order.customer.loyaltyTier).toBe("platinum");
  await expect(page).not.toHaveTitle(/^• /);
});

test("what was applied is not lost without a question", async ({ app, page }) => {
  await app.start(both);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page).toHaveTitle(/^• /);
  await page.getByRole("button", { name: "Remove the original document" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Lose the applied changes?");
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toBeHidden();
  await expect(original(app)).toBeVisible();
  await page.getByRole("button", { name: "Swap", exact: true }).click();
  await question.getByRole("button", { name: "Swap" }).click();
  await expect(app.pane("Original")).toContainText("order-shipped.json");
});

test("filters, strict and copying", async ({ app, page }) => {
  await app.start(both);
  await page.getByRole("switch", { name: "Strict" }).click();
  await expect(page.getByRole("button", { name: /^All/ })).toHaveText("All 10");
  await expect.poll(async () => (await app.settings()).strict).toBe(true);
  await page.getByRole("switch", { name: "Strict" }).click();
  await expect(page.getByRole("button", { name: /^All/ })).toHaveText("All 11");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByRole("menuitem", { name: "The list of changes" }).click();
  await expect(app.toast("Copied the list of changes")).toBeVisible();
  expect(await app.clipboard()).toContain("loyaltyTier");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(app.current(changes(app))).toContainText("loyaltyTier");
  await page.getByRole("button", { name: "Copy the path of the change" }).click();
  await expect(app.toast("Copied the path")).toBeVisible();
  expect(await app.clipboard()).toBe("$.order.customer.loyaltyTier");
});

test("a side is typed, edited and removed", async ({ app, page }) => {
  await app.start();
  await app.view("Diff");
  await expect(page.getByText("Nothing to compare yet")).toBeVisible();
  await app.pane("Original").getByRole("button", { name: "Type" }).click();
  await expect(page.getByRole("textbox", { name: "Original text" })).toBeFocused();
  await page.keyboard.type('{"a": 1, "b": 2}');
  await page.keyboard.press("ControlOrMeta+Enter");
  await app.pane("Modified").getByRole("button", { name: "Type" }).click();
  await page.keyboard.type("{b: 2, a: 1}");
  await page.getByRole("button", { name: "Done" }).click();
  // The order of properties is no difference.
  await expect(page.getByText("No differences")).toBeVisible();
  await page.getByRole("button", { name: "Edit the modified document" }).click();
  await expect(page.getByRole("textbox", { name: "Modified text" })).toContainText("{b: 2, a: 1}");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("{a: 1, c: [1,2,3]}");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(changes(app).getByRole("option")).toHaveCount(2);
  await page.getByRole("button", { name: "Remove the modified document" }).click();
  await expect(page.getByText("Nothing to compare yet")).toBeVisible();
});

test("the open document goes to the comparison", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("menuitem", { name: "As the original" }).click();
  await expect(original(app)).toBeVisible();
  await app.pane("Modified").getByRole("button", { name: "Use the open document" }).click();
  await expect(page.getByText("No differences")).toBeVisible();
});

for (const dock of ["right", "bottom"] as const) {
  test(`the changes at the ${dock}`, async ({ app, page }) => {
    await app.start(both, { changesDock: dock });
    const [list, side] = [(await changes(app).boundingBox())!, (await page.getByRole("tree", { name: "Modified document" }).boundingBox())!];
    if (dock === "right") expect(list.x).toBeGreaterThan(side.x + side.width);
    else expect(list.y).toBeGreaterThan(side.y + side.height);
  });
}

test("comparisons are in the history", async ({ app, page }) => {
  await app.start(both);
  await page.getByRole("button", { name: "Remove the modified document" }).click();
  await page.getByRole("complementary").getByRole("button", { name: /^order\.json ↔/ }).click();
  await expect(changes(app).getByRole("option")).toHaveCount(11);
});
