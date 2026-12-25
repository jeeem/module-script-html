import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  installModuleScriptHtml,
  readDeployTransition,
  type InstallOptions,
} from "module-script-html";

const CHROME_WASM =
  'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".';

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
  const fakeWindow = new EventTarget();

  stubGlobal(t, "window", { value: fakeWindow });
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
    get reloads() {
      return reloads;
    },
    dispatchMimeError() {
      fakeWindow.dispatchEvent(
        Object.assign(new Event("error"), { error: new Error(CHROME_WASM) }),
      );
    },
  };
}

test("install uses a custom storageKey prefix for once and deploy keys", (t) => {
  const env = setupBrowser(t);
  const options: InstallOptions = { storageKey: "  my-app  " };
  const uninstall = installModuleScriptHtml(options);
  t.after(uninstall);

  env.dispatchMimeError();

  assert.equal(env.reloads, 1);
  assert.equal(env.store.get("my-app:once"), "1");
  assert.deepEqual(JSON.parse(env.store.get("my-app:deploy")!), {
    previous: null,
    next: null,
  });
  assert.equal(env.store.has("module-script-html:once"), false);
  assert.equal(env.store.has("module-script-html:deploy"), false);
  assert.deepEqual(readDeployTransition("my-app"), { previous: null, next: null });
  assert.equal(readDeployTransition(), null);
});

test("two different storageKey prefixes stay isolated", (t) => {
  const env = setupBrowser(t);

  const uninstallA = installModuleScriptHtml({ storageKey: "app-a" });
  env.dispatchMimeError();
  assert.equal(env.reloads, 1);
  env.dispatchMimeError();
  assert.equal(env.reloads, 1);
  uninstallA();

  const uninstallB = installModuleScriptHtml({ storageKey: "app-b" });
  t.after(uninstallB);
  env.dispatchMimeError();
  assert.equal(env.reloads, 2);
  env.dispatchMimeError();
  assert.equal(env.reloads, 2);

  assert.equal(env.store.get("app-a:once"), "1");
  assert.equal(env.store.get("app-b:once"), "1");
  assert.ok(env.store.has("app-a:deploy"));
  assert.ok(env.store.has("app-b:deploy"));
  assert.equal(env.store.has("module-script-html:once"), false);
  assert.equal(env.store.has("module-script-html:deploy"), false);
});

test("blank or whitespace-only storageKey falls back to module-script-html", (t) => {
  const env = setupBrowser(t);

  for (const storageKey of ["", "   ", "\t\n"]) {
    const uninstall = installModuleScriptHtml({ storageKey });
    try {
      const before = env.reloads;
      env.dispatchMimeError();
      assert.equal(env.reloads, before + 1);
      assert.equal(env.store.get("module-script-html:once"), "1");
      assert.ok(env.store.has("module-script-html:deploy"));
      assert.equal(env.store.has(`${storageKey}:once`), false);
      assert.equal(env.store.has(`${storageKey}:deploy`), false);
    } finally {
      uninstall();
      env.store.clear();
    }
  }
});

test("new deploy clears only the matching custom storageKey once guard", (t) => {
  const env = setupBrowser(t);
  env.store.set("app-a:deploy", JSON.stringify({ previous: "v1", next: "v2" }));
  env.store.set("app-a:once", "1");
  env.store.set("app-b:deploy", JSON.stringify({ previous: "b1", next: "b2" }));
  env.store.set("app-b:once", "1");
  (env.fakeWindow as EventTarget & { __MODULE_SCRIPT_HTML_DEPLOY_ID?: string }).__MODULE_SCRIPT_HTML_DEPLOY_ID = "v3";

  const uninstall = installModuleScriptHtml({ storageKey: "app-a" });
  t.after(uninstall);

  assert.equal(env.store.has("app-a:once"), false);
  assert.equal(env.store.get("app-b:once"), "1");

  env.dispatchMimeError();
  assert.equal(env.reloads, 1);
  assert.equal(env.store.get("app-a:once"), "1");
  assert.equal(env.store.get("app-b:once"), "1");
  assert.deepEqual(JSON.parse(env.store.get("app-a:deploy")!), {
    previous: "v2",
    next: "v3",
  });

  env.dispatchMimeError();
  assert.equal(env.reloads, 1);
  assert.equal(env.store.get("app-b:once"), "1");
});

test("readDeployTransition supports custom storageKey and falls back for blank values", (t) => {
  const store = new Map<string, string>();
  const custom = { previous: "v1", next: "v2" };
  const fallback = { previous: "d1", next: "d2" };
  store.set("app-a:deploy", JSON.stringify(custom));
  store.set("module-script-html:deploy", JSON.stringify(fallback));

  stubGlobal(t, "window", { value: {} });
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      removeItem: (key: string) => store.delete(key),
      setItem: (key: string, value: string) => store.set(key, value),
    },
  });

  assert.deepEqual(readDeployTransition("app-a"), custom);
  assert.deepEqual(readDeployTransition("  app-a  "), custom);
  assert.equal(readDeployTransition("missing"), null);
  assert.deepEqual(readDeployTransition(), fallback);
  assert.deepEqual(readDeployTransition(""), fallback);
  assert.deepEqual(readDeployTransition("   "), fallback);
});
