/** Sends commands to the server. The key in the address says that this page may.
 *
 * `pnpm build:page` puts `page/api.ts` in the place of this file (vite.config.ts). */
import type { Command, Reply } from "./protocol";

const key = new URLSearchParams(location.search).get("key") ?? "";

export async function call(command: Command): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch("/api", {
      method: "POST",
      headers: { "content-type": "application/json", "x-jsonbro-key": key },
      body: JSON.stringify(command),
    });
  } catch {
    return { error: "JSONBro does not answer. Close this window and start it again" };
  }
  if (!response.ok) return { error: (await response.text()) || `That failed (${response.status})` };
  return (await response.json()) as Reply;
}
