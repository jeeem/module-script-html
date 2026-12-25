import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { installModuleScriptHtml, type InstallOptions } from "module-script-html";

const ONCE_KEY = "module-script-html:once";
const DEPLOY_KEY = "module-script-html:deploy";
const CHROME_MIME_ERROR =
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
  const events: string[] = [];
  const fakeWindow = new EventTarget();

  const recordWrite = (key: string, value: string) => {
    store.set(key, value);
    if (key === ONCE_KEY) events.push("once-set");
    if (key === DEPLOY_KEY) events.push("deploy-set");
  };

  stubGlobal(t, "window", { value: fakeWindow });
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: recordWrite,
      removeItem: (key: string) => store.delete(key),
    },
  });
  stubGlobal(t, "location", {
    value: {
      reload: () => {
        events.push("reload");
      },
    },
  });

  return { store, events, fakeWindow };
}

test("does not reload or set guards when shouldReload returns false, and a later true can reload", (t) => {
  const { store, events, fakeWindow } = setupBrowser(t);
  const seen: unknown[] = [];
  let allow = false;
  const options: InstallOptions = {
    shouldReload(error) {
      events.push("should-reload");
      seen.push(error);
      return allow;
    },
    onBeforeReload() {
      events.push("before-reload");
    },
  };

  const uninstall = installModuleScriptHtml(options);
  t.after(() => uninstall());

  const firstError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { error: firstError }));

  assert.deepEqual(seen, [firstError]);
  assert.deepEqual(events, ["should-reload"]);
  assert.equal(store.get(ONCE_KEY), undefined);
  assert.equal(store.get(DEPLOY_KEY), undefined);

  allow = true;
  const secondError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { error: secondError }));

  assert.deepEqual(seen, [firstError, secondError]);
  assert.deepEqual(events, [
    "should-reload",
    "should-reload",
    "deploy-set",
    "once-set",
    "before-reload",
    "reload",
  ]);
  assert.equal(store.get(ONCE_KEY), "1");
  assert.equal(store.get(DEPLOY_KEY), JSON.stringify({ previous: null, next: null }));
});

test("performs the normal single guarded reload when shouldReload returns true", (t) => {
  const { store, events, fakeWindow } = setupBrowser(t);
  const seen: unknown[] = [];

  const uninstall = installModuleScriptHtml({
    shouldReload(error) {
      events.push("should-reload");
      assert.equal(store.get(ONCE_KEY), undefined);
      assert.equal(store.get(DEPLOY_KEY), undefined);
      seen.push(error);
      return true;
    },
    onBeforeReload() {
      events.push("before-reload");
    },
  });
  t.after(() => uninstall());

  const mimeError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { error: mimeError }));
  assert.deepEqual(seen, [mimeError]);
  assert.deepEqual(events, [
    "should-reload",
    "deploy-set",
    "once-set",
    "before-reload",
    "reload",
  ]);

  fakeWindow.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: new Error(CHROME_MIME_ERROR) }),
  );
  assert.deepEqual(seen, [mimeError]);
  assert.deepEqual(events, [
    "should-reload",
    "deploy-set",
    "once-set",
    "before-reload",
    "reload",
  ]);
  assert.equal(store.get(ONCE_KEY), "1");
});

test("still performs a single guarded reload when shouldReload throws", (t) => {
  const { store, events, fakeWindow } = setupBrowser(t);
  let calls = 0;

  const uninstall = installModuleScriptHtml({
    shouldReload() {
      calls += 1;
      events.push("should-reload");
      throw new Error("predicate failed");
    },
  });
  t.after(() => uninstall());

  fakeWindow.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error(CHROME_MIME_ERROR) }),
  );

  assert.equal(calls, 1);
  assert.deepEqual(events, ["should-reload", "deploy-set", "once-set", "reload"]);
  assert.equal(store.get(ONCE_KEY), "1");

  fakeWindow.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error(CHROME_MIME_ERROR) }),
  );
  assert.equal(calls, 1);
  assert.deepEqual(events, ["should-reload", "deploy-set", "once-set", "reload"]);
});
