import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

const ONCE_KEY = "module-script-html:once";
const DEPLOY_KEY = "module-script-html:deploy";
const CHROME_WASM =
  'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".';

class FakeMetaElement {
  readonly content: string;

  constructor(content: string) {
    this.content = content;
  }
}

function stubGlobal(t: TestContext, name: string, descriptor: PropertyDescriptor) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function setupBrowser(t: TestContext) {
  const store = new Map<string, string>();
  let reloads = 0;
  let meta: FakeMetaElement | null = null;
  const fakeWindow = new EventTarget() as EventTarget & {
    __MODULE_SCRIPT_HTML_DEPLOY_ID?: unknown;
  };

  stubGlobal(t, "window", { value: fakeWindow });
  stubGlobal(t, "document", {
    value: {
      querySelector: (selector: string) =>
        selector === 'meta[name="deploy-id"]' ? meta : null,
    },
  });
  stubGlobal(t, "HTMLMetaElement", { value: FakeMetaElement });
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  stubGlobal(t, "location", {
    value: {
      reload: () => {
        reloads += 1;
      },
    },
  });

  return {
    store,
    fakeWindow,
    setMeta: (content: string | null) => {
      meta = content === null ? null : new FakeMetaElement(content);
    },
    triggerMimeError: () => {
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), {
          error: new Error(CHROME_WASM),
        }),
      );
    },
    getReloads: () => reloads,
  };
}

test("clears once-reload guard when deploy ID changes and allows one reload", async (t) => {
  const env = setupBrowser(t);
  const { installModuleScriptHtml } = await import("../dist/install.js");

  env.store.set(ONCE_KEY, "1");
  env.store.set(DEPLOY_KEY, JSON.stringify({ previous: null, next: "v1" }));
  env.setMeta("v2");

  const uninstall = installModuleScriptHtml();
  t.after(() => uninstall());

  assert.equal(env.store.has(ONCE_KEY), false);
  assert.deepEqual(JSON.parse(env.store.get(DEPLOY_KEY) ?? "null"), {
    previous: null,
    next: "v1",
  });

  env.triggerMimeError();
  assert.equal(env.getReloads(), 1);
  assert.equal(env.store.get(ONCE_KEY), "1");
  assert.deepEqual(JSON.parse(env.store.get(DEPLOY_KEY) ?? "null"), {
    previous: "v1",
    next: "v2",
  });

  // A second error on the same deploy must stay guarded.
  env.triggerMimeError();
  assert.equal(env.getReloads(), 1);
});

test("clears once-reload guard when window deploy ID changes", async (t) => {
  const env = setupBrowser(t);
  const { installModuleScriptHtml } = await import("../dist/install.js");

  env.store.set(ONCE_KEY, "1");
  env.store.set(DEPLOY_KEY, JSON.stringify({ previous: "v0", next: "v1" }));
  env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "  v2  ";

  const uninstall = installModuleScriptHtml();
  t.after(() => uninstall());

  assert.equal(env.store.has(ONCE_KEY), false);
  env.triggerMimeError();
  assert.equal(env.getReloads(), 1);
});

test("keeps once-reload guard active when deploy ID matches stored next", async (t) => {
  const env = setupBrowser(t);
  const { installModuleScriptHtml } = await import("../dist/install.js");

  env.store.set(ONCE_KEY, "1");
  env.store.set(DEPLOY_KEY, JSON.stringify({ previous: "v0", next: "v1" }));
  env.setMeta("v1");

  const uninstall = installModuleScriptHtml();
  t.after(() => uninstall());

  assert.equal(env.store.get(ONCE_KEY), "1");
  env.triggerMimeError();
  assert.equal(env.getReloads(), 0);
});

test("keeps once-reload guard active when deploy IDs are missing, null, blank, or corrupt", async (t) => {
  const env = setupBrowser(t);
  const { installModuleScriptHtml } = await import("../dist/install.js");

  const cases: Array<{
    name: string;
    meta: string | null;
    windowId?: unknown;
    stored: string | null;
  }> = [
    {
      name: "missing current deploy ID",
      meta: null,
      stored: JSON.stringify({ previous: null, next: "v1" }),
    },
    {
      name: "blank current deploy ID",
      meta: "   ",
      windowId: "   ",
      stored: JSON.stringify({ previous: null, next: "v1" }),
    },
    {
      name: "missing deploy record",
      meta: "v2",
      stored: null,
    },
    {
      name: "null stored next",
      meta: "v2",
      stored: JSON.stringify({ previous: "v1", next: null }),
    },
    {
      name: "blank stored next",
      meta: "v2",
      stored: JSON.stringify({ previous: "v1", next: "   " }),
    },
    {
      name: "corrupt JSON",
      meta: "v2",
      stored: "{not-json",
    },
    {
      name: "incomplete transition object",
      meta: "v2",
      stored: JSON.stringify({ next: "v1" }),
    },
    {
      name: "non-string stored next",
      meta: "v2",
      stored: JSON.stringify({ previous: "v0", next: 42 }),
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, () => {
      env.store.clear();
      env.store.set(ONCE_KEY, "1");
      if (scenario.stored !== null) env.store.set(DEPLOY_KEY, scenario.stored);
      env.setMeta(scenario.meta);
      if ("windowId" in scenario) {
        env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = scenario.windowId;
      } else {
        delete env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID;
      }

      const uninstall = installModuleScriptHtml();
      try {
        assert.equal(env.store.get(ONCE_KEY), "1");
        const before = env.getReloads();
        env.triggerMimeError();
        assert.equal(env.getReloads(), before);
      } finally {
        uninstall();
      }
    });
  }
});

test("does not throw during install when sessionStorage is missing or throws", async (t) => {
  const env = setupBrowser(t);
  const { installModuleScriptHtml } = await import("../dist/install.js");
  env.setMeta("v2");

  const storageVariants: Array<{ name: string; descriptor: PropertyDescriptor }> = [
    { name: "missing sessionStorage", descriptor: { value: undefined } },
    {
      name: "throwing sessionStorage getter",
      descriptor: {
        get() {
          throw new Error("storage blocked");
        },
      },
    },
    {
      name: "throwing getItem",
      descriptor: {
        value: {
          getItem: () => {
            throw new Error("getItem blocked");
          },
          removeItem: () => {},
          setItem: () => {},
        },
      },
    },
    {
      name: "throwing removeItem",
      descriptor: {
        value: {
          getItem: (key: string) =>
            key === ONCE_KEY
              ? "1"
              : key === DEPLOY_KEY
                ? JSON.stringify({ previous: null, next: "v1" })
                : null,
          removeItem: () => {
            throw new Error("removeItem blocked");
          },
          setItem: () => {},
        },
      },
    },
  ];

  for (const variant of storageVariants) {
    await t.test(variant.name, () => {
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        ...variant.descriptor,
      });
      const uninstall = installModuleScriptHtml();
      assert.equal(typeof uninstall, "function");
      uninstall();
    });
  }
});

test("remains a no-op during SSR when window is undefined", async (t) => {
  let touched = false;
  stubGlobal(t, "window", { value: undefined });
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: () => {
        touched = true;
        return "1";
      },
      removeItem: () => {
        touched = true;
      },
    },
  });

  const { installModuleScriptHtml } = await import("../dist/install.js");
  const uninstall = installModuleScriptHtml();
  assert.equal(typeof uninstall, "function");
  uninstall();
  assert.equal(touched, false);
});
