/** Runs the engine (src/page.rs) beside the page, so that a large document does not stop it,
 * and keeps what the engine wants kept. */
import engineFile from "../../../target/page/wasm32-unknown-unknown/page/jsonbro_gui.wasm?url";
import type { Command, Reply } from "../protocol";
import { FILES, type File, read, write } from "./kept";

interface Engine {
  memory: WebAssembly.Memory;
  room: (bytes: number) => number;
  given: () => number;
  load: (file: number) => void;
  changed: (file: number) => number;
  start: (after: number) => void;
  answer: () => number;
  finish: () => void;
}

let compiled: Promise<WebAssembly.Module> | undefined;
let engine: Engine | undefined;
/** Engines there were before. Each counts its answers on from where no other got. */
let starts = 0;
/** Something to tell with the next answer. */
let notice: string | undefined;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
// Memory that grew is another buffer, so none is held on to.
const text = ({ memory }: Engine, at: number, bytes: number) => decoder.decode(new Uint8Array(memory.buffer, at, bytes));
function put(engine: Engine, text: string) {
  const bytes = encoder.encode(text);
  // First, as it may make the memory grow.
  const at = engine.room(bytes.length);
  new Uint8Array(engine.memory.buffer, at, bytes.length).set(bytes);
}

async function start() {
  compiled ??= WebAssembly.compileStreaming(fetch(engineFile));
  // Try again next time, if this was the network.
  const module = await compiled.catch((error) => {
    compiled = undefined;
    throw error;
  });
  const report = (at: number, bytes: number) => console.error(text(fresh, at, bytes));
  const instance = await WebAssembly.instantiate(module, { page: { now: Date.now, report } });
  const fresh = instance.exports as unknown as Engine;
  for (const file of FILES) await load(fresh, file);
  fresh.start(starts++ * 1e9);
  return fresh;
}

async function load(engine: Engine, file: File) {
  try {
    const kept = await read(file);
    if (kept === undefined) return;
    put(engine, kept);
    engine.load(FILES.indexOf(file));
  } catch (error) {
    notKept(error);
  }
}

let told = false;
function notKept(error: unknown) {
  console.warn(error);
  // Once is enough: it goes on without.
  if (!told) notice = "This browser does not keep the settings and the history";
  told = true;
}

// ---- other tabs ----

/** Files another tab wrote. They are read before the next command. */
const outdated = new Set<File>();
const tabs = new BroadcastChannel("jsonbro");
tabs.onmessage = ({ data }: MessageEvent<File>) => outdated.add(data);

async function keep(engine: Engine) {
  for (const [number, file] of FILES.entries()) {
    const bytes = engine.changed(number);
    if (!bytes) continue;
    try {
      await write(file, text(engine, engine.given(), bytes));
      tabs.postMessage(file);
    } catch (error) {
      notKept(error);
    }
  }
}

// ---- commands ----

function ask(engine: Engine, command: Command) {
  put(engine, JSON.stringify(command));
  const bytes = engine.answer();
  return text(engine, engine.given(), bytes);
}

/** Tell something with an answer, unless it has something to tell itself. */
function withNotice(answer: string) {
  if (!notice) return answer;
  const reply = { notice, ...(JSON.parse(answer) as Reply) };
  notice = undefined;
  return JSON.stringify(reply);
}

async function handle(command: Command | "finish") {
  try {
    engine ??= await start();
  } catch (error) {
    console.error(error);
    if (command !== "finish") postMessage(JSON.stringify({ error: "JSONBro could not be loaded. Reload the page to try again" }));
    return;
  }
  for (const file of outdated) {
    outdated.delete(file);
    await load(engine, file);
  }
  try {
    if (command === "finish") engine.finish();
    else postMessage(withNotice(ask(engine, command)));
    await keep(engine);
  } catch (error) {
    // The engine is of no use after that, and most likely ran out of memory.
    console.error(error);
    engine = undefined;
    if (command !== "finish") postMessage(await afresh());
  }
}

/** An answer from a new engine, which has nothing open. */
async function afresh() {
  const reply: Reply = { error: "That was too much for this page, and what was open is closed. The history may still have it" };
  try {
    engine = await start();
    Object.assign(reply, { state: (JSON.parse(ask(engine, { command: "state" })) as Reply).state });
  } catch (error) {
    console.error(error);
  }
  return JSON.stringify(reply);
}

// One after another, as reading what is kept takes a moment.
let last = Promise.resolve();
onmessage = ({ data }: MessageEvent<Command | "finish">) => {
  last = last.then(() => handle(data));
};
