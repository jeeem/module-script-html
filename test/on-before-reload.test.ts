import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { installModuleScriptHtml, readDeployTransition, type InstallOptions } from "module-script-html";

const ONCE_KEY = "module-script-html:once";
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

  stubGlobal(t, "window", { value: fakeWindow });
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
        if (key === ONCE_KEY) events.push("once-set");
      },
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

test("calls onBeforeReload once with the matching error after once guard is set and before reload", (t) => {
  const { store, events, fakeWindow } = setupBrowser(t);
  const received: unknown[] = [];
  const options: InstallOptions = {
    onBeforeReload(error) {
      assert.equal(store.get(ONCE_KEY), "1");
      events.push("before-reload");
      received.push(error);
    },
  };

  const uninstall = installModuleScriptHtml(options);
  t.after(() => uninstall());

  const mimeError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { error: mimeError }));

  assert.deepEqual(received, [mimeError]);
  assert.deepEqual(events, ["once-set", "before-reload", "reload"]);
});

test("does not call onBeforeReload for non-matching errors or when the once guard blocks a second reload", (t) => {
  const { events, fakeWindow } = setupBrowser(t);
  const received: unknown[] = [];

  const uninstall = installModuleScriptHtml({
    onBeforeReload(error) {
      received.push(error);
    },
  });
  t.after(() => uninstall());

  // Non-matching error should be ignored.
  fakeWindow.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error("ordinary runtime failure") }),
  );
  assert.deepEqual(received, []);
  assert.deepEqual(events, []);

  // First matching error triggers callback and reload once.
  const firstError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: firstError }),
  );
  assert.deepEqual(received, [firstError]);
  assert.deepEqual(events, ["once-set", "reload"]);

  // Second matching error is blocked by the once guard.
  const secondError = new Error(CHROME_MIME_ERROR);
  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { error: secondError }));
  assert.deepEqual(received, [firstError]);
  assert.deepEqual(events, ["once-set", "reload"]);
});

test("uses a custom reload once after recording the deploy and running onBeforeReload", (t) => {
  const { events, fakeWindow, store } = setupBrowser(t);
  let transition: ReturnType<typeof readDeployTransition> = null;
  Object.assign(fakeWindow, { __MODULE_SCRIPT_HTML_DEPLOY_ID: "v2" });
  store.set("module-script-html:deploy", JSON.stringify({ previous: null, next: "v1" }));

  const uninstall = installModuleScriptHtml({
    onBeforeReload() {
      transition = readDeployTransition();
      events.push("before-reload");
      throw new Error("hook failed");
    },
    reload() {
      events.push("custom-reload");
    },
  });
  t.after(uninstall);

  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { message: "ordinary failure" }));
  assert.deepEqual(events, []);

  fakeWindow.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: new Error(CHROME_MIME_ERROR) }),
  );
  assert.deepEqual(events, ["once-set", "before-reload", "custom-reload"]);
  assert.deepEqual(transition, { previous: "v1", next: "v2" });

  fakeWindow.dispatchEvent(Object.assign(new Event("error"), { message: CHROME_MIME_ERROR }));
  assert.deepEqual(events, ["once-set", "before-reload", "custom-reload"]);
});

test("still reloads when onBeforeReload throws", (t) => {
  const { events, fakeWindow } = setupBrowser(t);
  let called = 0;

  const uninstall = installModuleScriptHtml({
    onBeforeReload() {
      called += 1;
      throw new Error("hook failed");
    },
  });
  t.after(() => uninstall());

  fakeWindow.dispatchEvent(
    Object.assign(new Event("error"), { error: new Error(CHROME_MIME_ERROR) }),
  );

  assert.equal(called, 1);
  assert.deepEqual(events, ["once-set", "reload"]);
});

test("remains a no-op during SSR when window is undefined", (t) => {
  stubGlobal(t, "window", { value: undefined });
  let called = false;

  const uninstall = installModuleScriptHtml({
    onBeforeReload() {
      called = true;
    },
    reload() {
      called = true;
    },
  });
  assert.equal(typeof uninstall, "function");
  uninstall();
  assert.equal(called, false);
});
