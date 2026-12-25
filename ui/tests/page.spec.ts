/** What is only so for the page that has the engine in it. */
import { App, example, expect, test } from "./app";

test("nothing is loaded from elsewhere, or sent anywhere", async ({ app, page, served }) => {
  const asked: string[] = [];
  page.context().on("request", (request) => asked.push(`${request.method()} ${request.url()}`));
  await app.start([example("order.json")]);
  await app.view("Visual");
  await expect(app.tree).toBeVisible();
  expect(asked.some((one) => one.endsWith(".wasm"))).toBe(true);
  expect(asked.filter((one) => !one.startsWith(`GET ${served}`) && !/^GET (blob|data):/.test(one))).toEqual([]);
  const refused = await page.evaluate(() => fetch("https://example.com/").then(() => false, () => true));
  expect(refused).toBe(true);
  // The browser says so in the console, as it should.
  app.errors.length = 0;
});

test("what was typed is in the history after the page was loaded again", async ({ app, page }) => {
  await app.start();
  await app.input.click();
  await page.keyboard.type("{typed: [1, 2]}");
  await expect(app.formatted.getByText('"typed": [')).toBeVisible();
  await page.reload();
  await page.getByRole("complementary").getByRole("listitem").first().getByRole("button").first().click();
  await expect(app.formatted.getByText('"typed": [')).toBeVisible();
});

test("two tabs have documents of their own, and one history", async ({ app, page, served }) => {
  await app.start([app.file("one.json", "[1]")]);
  const other = new App(await page.context().newPage(), served);
  await other.start([other.file("two.json", "[2]")]);
  await expect(page).toHaveTitle("one.json – JSONBro");
  // Opening something here adds to what the other tab kept, and does not replace it.
  await page.getByRole("button", { name: "Open", exact: true }).first().waitFor();
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).first().click();
  await (await choosing).setFiles(app.file("three.json", "[3]"));
  const entries = page.getByRole("complementary").getByRole("listitem");
  await expect(entries).toHaveCount(3);
  for (const name of ["one.json", "two.json", "three.json"]) await expect(entries.filter({ hasText: name })).toHaveCount(1);
  expect(other.errors).toEqual([]);
  await other.stop();
});

test("the browser asks before applied changes are lost", async ({ app, page }) => {
  await app.start([example("order.json"), example("order-shipped.json")]);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("1 applied")).toBeVisible();
  const asked = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
});

test("the engine starts again when it broke, and says so", async ({ app, page }) => {
  // It takes the first command it is asked for a document as the end of it.
  await page.route("**/worker-*.js", async (route) => {
    const body = await (await route.fetch()).text();
    const breaks = 'const stringify=JSON.stringify;let broke=false;JSON.stringify=(value,...rest)=>{if(value?.command==="openText"&&!broke){broke=true;throw new Error("broken for the test")}return stringify(value,...rest)};';
    await route.fulfill({ contentType: "text/javascript", body: breaks + body });
  });
  await app.start();
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(app.toast("That was too much for this page")).toBeVisible();
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(app.formatted.getByText('"order": "A-1042"')).toBeVisible();
  expect(app.errors.splice(0).join()).toContain("broken for the test");
});
