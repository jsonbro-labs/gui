/** Sends commands to the engine inside this page. Takes the place of `../api.ts` in the build
 * for a web server that only has files (vite.config.ts). */
import type { Command, Reply } from "../protocol";

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
/** Who waits for an answer. The worker answers in order. */
const waiting: ((reply: Reply) => void)[] = [];

const FAILED: Reply = { error: "JSONBro could not be loaded. Reload the page to try again" };
/** Whether the worker itself could not be loaded, and never answers. */
let failed = false;

worker.onmessage = ({ data }: MessageEvent<string>) => waiting.shift()?.(JSON.parse(data) as Reply);
worker.onerror = () => {
  failed = true;
  for (const answer of waiting.splice(0)) answer(FAILED);
};

export function call(command: Command): Promise<Reply> {
  if (failed) return Promise.resolve(FAILED);
  return new Promise((answer) => {
    waiting.push(answer);
    worker.postMessage(command);
  });
}

// The last sign of life that a page is sure to give. What was typed goes into the history.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") worker.postMessage("finish");
});
