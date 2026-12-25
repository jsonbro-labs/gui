/** Starts JSONBro for a test, with settings and a history of its own. */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Locator, type Page } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const program = join(root, "target/debug", process.platform === "win32" ? "jsonbro-web.exe" : "jsonbro-web");
export const example = (name: string) => join(root, "examples", name);

export class App {
  private child?: ChildProcess;
  readonly folder = mkdtempSync(join(tmpdir(), "jsonbro-test-"));
  readonly settingsFile = join(this.folder, "config/jsonbro/gui-settings.json");
  readonly errors: string[] = [];

  constructor(readonly page: Page) {
    page.on("pageerror", (error) => this.errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && this.errors.push(message.text()));
  }

  /** Write a file for this test, and return where it is. */
  file(name: string, text: string) {
    const path = join(this.folder, name);
    writeFileSync(path, text);
    return path;
  }
  /** What is saved so far. */
  settings(): Record<string, unknown> {
    try {
      return JSON.parse(readFileSync(this.settingsFile, "utf8"));
    } catch {
      return {};
    }
  }

  async start(files: string[] = [], settings?: Record<string, unknown>) {
    if (settings) {
      mkdirSync(dirname(this.settingsFile), { recursive: true });
      writeFileSync(this.settingsFile, JSON.stringify(settings));
    }
    const config = join(this.folder, "config");
    const state = join(this.folder, "state");
    this.child = spawn(program, files, { env: { ...process.env, XDG_CONFIG_HOME: config, APPDATA: config, XDG_STATE_HOME: state, LOCALAPPDATA: state } });
    const url = await new Promise<string>((done, fail) => {
      let said = "";
      this.child!.stdout!.on("data", (data) => {
        said += data;
        const found = /serving (\S+)\n/.exec(said);
        if (found) done(found[1]);
      });
      this.child!.on("exit", (code) => fail(new Error(`jsonbro-web ended with ${code}: ${said}`)));
      this.child!.on("error", fail);
    });
    await this.page.goto(url);
    await expect(this.page.getByRole("banner").first()).toBeVisible();
  }
  async restart(files: string[] = []) {
    await this.end();
    await this.start(files);
  }
  /** The program writes the history when it is asked to end, so wait for that. */
  private async end() {
    const { child } = this;
    child?.removeAllListeners("exit");
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = new Promise((done) => child.once("exit", done));
    child.kill();
    await ended;
  }
  async stop() {
    await this.end();
    rmSync(this.folder, { recursive: true, force: true });
  }

  // ---- parts of the window ----

  pane = (name: string) => this.page.getByRole("region", { name, exact: true });
  get formatted() {
    return this.page.getByRole("tree", { name: "Formatted document" });
  }
  get tree() {
    return this.page.getByRole("tree", { name: "Tree of the document" });
  }
  get graph() {
    return this.page.getByRole("tree", { name: "Graph of the document" });
  }
  get input() {
    return this.page.getByRole("textbox", { name: "Input" });
  }
  get status() {
    return this.page.getByRole("contentinfo").last();
  }
  toast = (text: string | RegExp) => this.page.locator(".toast", { hasText: text });
  view = (name: "Format" | "Visual" | "Diff") => this.page.getByRole("radiogroup", { name: "View" }).getByRole("radio", { name }).click();
  current = (list: Locator) => list.locator("[aria-selected=true]");
  clipboard = () => this.page.evaluate(() => navigator.clipboard.readText());

  /** Put text on the clipboard and paste it where the focus is. */
  async paste(text: string) {
    await this.page.evaluate((text) => navigator.clipboard.writeText(text), text);
    await this.page.keyboard.press("ControlOrMeta+v");
  }
}

export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const app = new App(page);
    await use(app);
    await app.stop();
    expect(app.errors, "errors in the console").toEqual([]);
  },
});
export { expect };
