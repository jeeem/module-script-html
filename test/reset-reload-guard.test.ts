import assert from "node:assert/strict";
import { test } from "node:test";
import {
  installModuleScriptHtml,
  readDeployTransition,
  resetReloadGuard,
} from "module-script-html";

type Globals = typeof globalThis & {
  window?: unknown;
  sessionStorage?: unknown;
  location?: unknown;
  addEventListener?: unknown;
  removeEventListener?: unknown;
};

function stubBrowser(t: { after: (fn: () => void) => void }) {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "sessionStorage",
  );
  const originalLocation = Object.getOwnPropertyDescriptor(
    globalThis,
    "location",
  );
  const originalAdd = Object.getOwnPropertyDescriptor(
    globalThis,
    "addEventListener",
  );
  const originalRemove = Object.getOwnPropertyDescriptor(
    globalThis,
    "removeEventListener",
  );
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
  };
  const listeners = new Map<string, Set<EventListener>>();
  let reloads = 0;
  const define = (key: string, value: unknown) =>
    Object.defineProperty(globalThis, key, { value, configurable: true });
  define("window", globalThis);
  define("sessionStorage", storage);
  define("location", {
    reload: () => {
      reloads += 1;
    },
  });
  define("addEventListener", (type: string, fn: EventListener) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
  });
  define("removeEventListener", (type: string, fn: EventListener) => {
    listeners.get(type)?.delete(fn);
  });
  t.after(() => {
    const restore = (key: string, descriptor?: PropertyDescriptor) => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Globals)[key as keyof Globals];
    };
    restore("window", originalWindow);
    restore("sessionStorage", originalStorage);
    restore("location", originalLocation);
    restore("addEventListener", originalAdd);
    restore("removeEventListener", originalRemove);
  });
  const fireError = () => {
    const event = Object.assign(new Event("error"), {
      message:
        "Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".",
    });
    for (const fn of listeners.get("error") ?? []) fn(event);
  };
  return { map, storage, fireError, reloads: () => reloads };
}

test("resetReloadGuard clears the default once guard and leaves deploy intact", (t) => {
  const { map } = stubBrowser(t);
  map.set("module-script-html:once", "1");
  map.set("module-script-html:deploy", '{"previous":"old","next":"new"}');
  resetReloadGuard();
  assert.equal(map.has("module-script-html:once"), false);
  assert.equal(map.get("module-script-html:deploy"), '{"previous":"old","next":"new"}');
  assert.notEqual(readDeployTransition(), null);
});

test("resetReloadGuard clears only the custom key guard", (t) => {
  const { map } = stubBrowser(t);
  map.set("app:once", "1");
  map.set("module-script-html:once", "1");
  resetReloadGuard("app");
  assert.equal(map.has("app:once"), false);
  assert.equal(map.has("module-script-html:once"), true);
});

test("resetReloadGuard trims and falls back for blank keys", (t) => {
  const { map } = stubBrowser(t);
  map.set("app:once", "1");
  resetReloadGuard("  app  ");
  assert.equal(map.has("app:once"), false);
  map.set("module-script-html:once", "1");
  resetReloadGuard("   ");
  assert.equal(map.has("module-script-html:once"), false);
});

test("resetReloadGuard is a no-op without window", () => {
  assert.doesNotThrow(() => resetReloadGuard());
});

test("resetReloadGuard does not throw when sessionStorage is undefined", (t) => {
  stubBrowser(t);
  Object.defineProperty(globalThis, "sessionStorage", {
    value: undefined,
    configurable: true,
  });
  assert.doesNotThrow(() => resetReloadGuard());
});

test("resetReloadGuard does not throw when the sessionStorage getter throws", (t) => {
  stubBrowser(t);
  Object.defineProperty(globalThis, "sessionStorage", {
    get() {
      throw new Error("denied");
    },
    configurable: true,
  });
  assert.doesNotThrow(() => resetReloadGuard());
});

test("resetReloadGuard does not throw when removeItem throws", (t) => {
  stubBrowser(t);
  Object.defineProperty(globalThis, "sessionStorage", {
    value: {
      removeItem: () => {
        throw new Error("denied");
      },
    },
    configurable: true,
  });
  assert.doesNotThrow(() => resetReloadGuard());
});

test("a subsequent chunk error reloads again after resetReloadGuard", (t) => {
  const browser = stubBrowser(t);
  const uninstall = installModuleScriptHtml();
  t.after(uninstall);
  browser.fireError();
  assert.equal(browser.reloads(), 1);
  browser.fireError();
  assert.equal(browser.reloads(), 1);
  resetReloadGuard();
  browser.fireError();
  assert.equal(browser.reloads(), 2);
});
