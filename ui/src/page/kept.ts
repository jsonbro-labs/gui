/** Keeps the settings and the history in this browser, where a program would have files. */

/** By the numbers that src/page.rs has for them. */
export const FILES = ["settings", "history"] as const;
export type File = (typeof FILES)[number];

const STORE = "files";

let opened: Promise<IDBDatabase> | undefined;
function open() {
  opened ??= new Promise((done, fail) => {
    const request = indexedDB.open("jsonbro", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
  return opened;
}

export async function read(file: File): Promise<string | undefined> {
  const store = (await open()).transaction(STORE).objectStore(STORE);
  return new Promise((done, fail) => {
    const request = store.get(file) as IDBRequest<string | undefined>;
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error);
  });
}

export async function write(file: File, text: string): Promise<void> {
  const change = (await open()).transaction(STORE, "readwrite");
  change.objectStore(STORE).put(text, file);
  return new Promise((done, fail) => {
    change.oncomplete = () => done();
    // There is no room for it, for example.
    change.onabort = () => fail(change.error);
  });
}
