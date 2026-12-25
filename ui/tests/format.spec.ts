import { example, expect, test } from "./app";

test("an opened file is formatted, and lines fold", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await expect(page).toHaveTitle("order.json – JSONBro");
  await expect(app.formatted.getByText('"id": "ord_8Fh2KpQ",')).toBeVisible();
  await expect(app.status).toContainText("Valid JSON");
  await expect(app.input).toContainText('"order": {');

  await app.formatted.getByText('"order": {').click();
  await page.keyboard.press("ArrowLeft");
  await expect(app.current(app.formatted)).toContainText("10 items }");
  await expect(app.formatted.getByRole("treeitem")).toHaveCount(3);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(app.current(app.formatted)).toContainText('"id"');
  await page.keyboard.press("End");
  await expect(app.current(app.formatted)).toHaveText(/82\s*}/);
  await page.keyboard.press("Home");
  await expect(app.current(app.formatted)).toHaveText(/1\s*{/);
});

test("broken text is repaired while it is typed, and the repairs are listed", async ({ app, page }) => {
  await app.start();
  await app.input.click();
  await page.keyboard.type("{name: 'Ada', ok: True,");
  await expect(app.formatted.getByText('"name": "Ada",')).toBeVisible();
  await expect(app.formatted.getByText('"ok": true')).toBeVisible();
  // What was typed is left as it is.
  await expect(app.input).toContainText("{name: 'Ada', ok: True,");
  const repairs = page.getByRole("listbox", { name: "Repairs" });
  await expect(repairs.getByText('Property name "name" was not quoted; quoted it.')).toBeVisible();
  await repairs.getByText("True").click();
  await expect(app.current(app.formatted)).toContainText('"ok": true');
  await expect(app.status).toContainText(/\d repairs/);

  // Going on after the pause goes on where the caret was.
  await app.input.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" n: 5}");
  await expect(app.formatted.getByText('"n": 5')).toBeVisible();
  await expect(app.input).toContainText("ok: True, n: 5}");
});

test("text that is no JSON says so and keeps what was there", async ({ app, page }) => {
  await app.start([], { formatWhen: "asked" });
  await app.input.click();
  await page.keyboard.type("[1, 2]");
  await expect(app.pane("Input").getByText("Changed")).toBeVisible();
  await expect(page.getByText("No document yet")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(app.formatted).toBeVisible();
  await expect(app.pane("Input").getByText("Changed")).toBeHidden();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText("No document yet")).toBeVisible();
});

test("the caret and the formatted text follow each other", async ({ app }) => {
  const file = app.file("lines.json", '{\r\n"a": 1,\r\n"b": {\r\n"c": [true]}}');
  await app.start([file]);
  await app.input.getByText('"c"').click();
  await expect(app.current(app.formatted)).toContainText('"c": [');
  await app.formatted.getByText('"a": 1').click();
  await expect(app.input.locator(".m-source")).toHaveText("1");
  await app.formatted.getByText("true").click();
  await expect(app.input.locator(".m-source")).toHaveText("true");
});

test("copying and saving", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await app.formatted.getByText('"city"').click();
  await page.keyboard.press("ControlOrMeta+Shift+c");
  await expect(app.toast("Copied the path")).toBeVisible();
  expect(await app.clipboard()).toBe("$.order.customer.address.city");
  await page.keyboard.press("ControlOrMeta+Alt+c");
  await expect(app.toast("Copied the value")).toBeVisible();
  expect(await app.clipboard()).toBe('"Bologna"');
  await page.keyboard.press("ControlOrMeta+c");
  await expect(app.toast("Copied the name and the value")).toBeVisible();
  expect(await app.clipboard()).toBe('"city": "Bologna"');

  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy the minified document" }).click();
  await expect(app.toast("Copied the minified document")).toBeVisible();
  expect(await app.clipboard()).toMatch(/^\{"order":\{"id":"ord_8Fh2KpQ"/);

  const saving = page.waitForEvent("download");
  await page.keyboard.press("ControlOrMeta+s");
  expect((await saving).suggestedFilename()).toMatch(/^order.*\.json$/);
});

test("searching in names and values", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.keyboard.press("ControlOrMeta+f");
  const search = page.getByRole("search");
  await page.keyboard.type("name");
  await expect(search.getByText("1 of 4")).toBeVisible();
  await expect(app.formatted.locator("mark.current")).toHaveText("name");
  await page.keyboard.press("Enter");
  await expect(search.getByText("2 of 4")).toBeVisible();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await expect(search.getByText("4 of 4")).toBeVisible();
  await search.getByRole("combobox").selectOption("values");
  await expect(search.getByText("No match")).toBeVisible();
  await search.getByRole("button", { name: "Regular expression" }).click();
  await search.getByRole("textbox").fill('"[A-Z]{2}"');
  await expect(search.getByText("1 of 1")).toBeVisible();
  await expect(app.current(app.formatted)).toContainText('"country": "IT"');
  await search.getByRole("textbox").fill("[");
  await expect(search.locator(".search-count.error")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(app.formatted.locator("mark")).toHaveCount(0);
});

test("one document per line", async ({ app, page }) => {
  const file = app.file("one.json", '{"a": 1}');
  await app.start([example("events.ndjson")]);
  await expect(page.getByRole("button", { name: /^7 records/ })).toBeVisible();
  await expect(app.formatted.getByText('"event": "service.start",')).toBeVisible();
  await app.restart([file]);
  await page.getByRole("button", { name: /^JSON\. How/ }).click();
  await page.getByRole("menuitem", { name: "Every line is a document" }).click();
  await expect(page.getByRole("button", { name: /^1 record\./ })).toBeVisible();
  await expect(app.formatted.getByRole("treeitem").first()).toContainText("[");
});

test("a new document empties the view, and the history brings the old one back", async ({ app, page }) => {
  await app.start([example("order.json")]);
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.getByText("No document yet")).toBeVisible();
  await expect(app.input).toBeFocused();
  await page.getByRole("complementary").getByRole("button", { name: /^order\.json/ }).click();
  await expect(app.formatted.getByText('"id": "ord_8Fh2KpQ",')).toBeVisible();
  await expect(app.input).toContainText("ord_8Fh2KpQ");
});

test("the example, and pasting", async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(app.formatted.getByText('"order": "A-1042"')).toBeVisible();
  await page.evaluate(() => navigator.clipboard.writeText('{"pasted": [1]}'));
  await page.keyboard.press("ControlOrMeta+Shift+v");
  await expect(app.formatted.getByText('"pasted": [')).toBeVisible();
  await app.input.click();
  await page.keyboard.press("ControlOrMeta+a");
  await app.paste("{b: 2}");
  await expect(app.formatted.getByText('"b": 2')).toBeVisible();
});

test("dropping one file, and two", async ({ app, page }) => {
  await app.start();
  const drop = (names: string[]) =>
    page.evaluate((names) => {
      const data = new DataTransfer();
      names.forEach((name, at) => data.items.add(new File([`{"from": "${name}", "n": ${at}}`], name)));
      const where = document.querySelector("[data-drop]")!;
      const { left, top } = where.getBoundingClientRect();
      const event = (type: string) => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: left + 40, clientY: top + 80 });
      where.dispatchEvent(event("dragover"));
      const hint = document.querySelector(".drop-hint")?.textContent;
      where.dispatchEvent(event("drop"));
      return hint;
    }, names);
  await drop(["one.json"]);
  await expect(app.formatted.getByText('"from": "one.json"')).toBeVisible();
  await drop(["left.json", "right.json"]);
  await expect(page.getByRole("listbox", { name: "Changes" }).getByRole("option")).toHaveCount(2);
  await drop(["1.json", "2.json", "3.json"]);
  await expect(app.toast("3 files are too many")).toBeVisible();
});

test("a document that is too large to edit is shown in parts", async ({ app, page }) => {
  const rows = Array.from({ length: 60_000 }, (_, id) => ({ id, name: `Row ${id}`, tags: ["a", "b"] }));
  await app.start([app.file("large.json", JSON.stringify(rows))]);
  await expect(app.pane("Input").getByText("Too large to edit here")).toBeVisible();
  await expect(app.input).toHaveCount(0);
  await app.formatted.focus();
  await page.keyboard.press("End");
  await expect(app.current(app.formatted)).toContainText("]");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(app.current(app.formatted)).toContainText('"id": 59999');
  // The input shows the same place.
  await expect(app.pane("Input").locator(".m-source")).toHaveText("59999");
  const before = await app.current(app.formatted).innerText();
  await app.pane("Input").getByText('"Row 59998"').first().click();
  await expect(app.current(app.formatted)).not.toHaveText(before);
  // Never more than what fits on the screen.
  expect(await app.formatted.getByRole("treeitem").count()).toBeLessThan(80);
});
