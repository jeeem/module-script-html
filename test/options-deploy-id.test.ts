import assert from "node:assert/strict";
import { test } from "node:test";

const CHROME_WASM =
  'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".';

class FakeMetaElement {
  readonly content: string;

  constructor(content: string) {
    this.content = content;
  }
}

test("InstallOptions.deployId overrides DOM/window deploy IDs and clears stale once guards", async (t) => {
  const onceKey = "module-script-html:once";
  const deployKey = "module-script-html:deploy";
  const store = new Map<string, string>();
  const storedAtReload: Array<string | null> = [];
  const fakeWindow = new EventTarget() as EventTarget & {
    __MODULE_SCRIPT_HTML_DEPLOY_ID?: unknown;
  };
  let meta: FakeMetaElement | null = null;

  const globals = {
    window: fakeWindow,
    document: {
      querySelector: (selector: string) =>
        selector === 'meta[name="deploy-id"]' ? meta : null,
    },
    HTMLMetaElement: FakeMetaElement,
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    location: {
      reload: () => storedAtReload.push(store.get(deployKey) ?? null),
    },
  };

  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const { installModuleScriptHtml } = await import("../dist/install.js");

  await t.test("prefers trimmed options.deployId over meta tag and window global", () => {
    store.clear();
    storedAtReload.length = 0;
    meta = new FakeMetaElement("meta-1");
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "win-1";

    const uninstall = installModuleScriptHtml({ deployId: "  opt-1  " });
    try {
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), { error: new Error(CHROME_WASM) }),
      );
      assert.equal(storedAtReload.length, 1);
      assert.deepEqual(JSON.parse(storedAtReload[0]!), {
        previous: null,
        next: "opt-1",
      });
    } finally {
      uninstall();
    }
  });

  await t.test("clears once guard when options.deployId differs from stored next ID", () => {
    store.clear();
    storedAtReload.length = 0;
    store.set(onceKey, "1");
    store.set(deployKey, JSON.stringify({ previous: "v0", next: "v1" }));
    meta = null;
    delete fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID;

    const uninstall = installModuleScriptHtml({ deployId: "v2" });
    try {
      assert.equal(store.has(onceKey), false);
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), { error: new Error(CHROME_WASM) }),
      );
      assert.equal(storedAtReload.length, 1);
      assert.deepEqual(JSON.parse(storedAtReload[0]!), {
        previous: "v1",
        next: "v2",
      });
    } finally {
      uninstall();
    }
  });

  await t.test("falls back to meta/window when options.deployId is empty or whitespace", () => {
    for (const blank of ["", "   "]) {
      store.clear();
      storedAtReload.length = 0;
      meta = new FakeMetaElement("meta-fallback");
      fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "win-fallback";

      const uninstall = installModuleScriptHtml({ deployId: blank });
      try {
        fakeWindow.dispatchEvent(
          Object.assign(new Event("error"), { error: new Error(CHROME_WASM) }),
        );
        assert.equal(storedAtReload.length, 1);
        assert.deepEqual(JSON.parse(storedAtReload[0]!), {
          previous: null,
          next: "meta-fallback",
        });
      } finally {
        uninstall();
      }
    }
  });
});
