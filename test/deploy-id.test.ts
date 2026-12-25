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

test("stores previous and next deploy IDs in sessionStorage before reload", async (t) => {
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
  const uninstall = installModuleScriptHtml();
  t.after(() => uninstall());

  function assertReloadRecord(previous: string | null, next: string | null) {
    const reloadCount = storedAtReload.length;
    fakeWindow.dispatchEvent(
      Object.assign(new Event("error"), {
        error: new Error(CHROME_WASM),
      }),
    );
    assert.equal(storedAtReload.length, reloadCount + 1);
    const record = storedAtReload[reloadCount];
    assert.ok(record, "deploy IDs must be stored before location.reload()");
    assert.deepEqual(JSON.parse(record), { previous, next });
  }

  await t.test("reads meta[name=deploy-id] on the first reload", () => {
    meta = new FakeMetaElement("release-1");
    assertReloadRecord(null, "release-1");
  });

  await t.test("prefers non-blank meta tag over window deploy ID", () => {
    store.clear();
    meta = new FakeMetaElement("  meta-1  ");
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "win-1";
    assertReloadRecord(null, "meta-1");
  });

  await t.test("falls back to window deploy ID and carries forward previous next ID", () => {
    store.clear();
    store.set(
      deployKey,
      JSON.stringify({ previous: "release-0", next: "release-1" }),
    );
    meta = null;
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "  release-2  ";
    assertReloadRecord("release-1", "release-2");
  });

  await t.test("falls back to window deploy ID when meta content is blank", () => {
    store.clear();
    meta = new FakeMetaElement("   ");
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "win-fallback";
    assertReloadRecord(null, "win-fallback");
  });

  for (const raw of ["not json", "null", "42", "{}", '{"next":5}']) {
    await t.test(`replaces invalid stored deploy record: ${raw}`, () => {
      store.clear();
      store.set(deployKey, raw);
      meta = new FakeMetaElement("release-3");
      assertReloadRecord(null, "release-3");
    });
  }

  await t.test("stores nulls without throwing when deploy IDs are missing, blank, or non-string", () => {
    store.clear();
    meta = null;
    delete fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID;
    assertReloadRecord(null, null);

    store.clear();
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "   ";
    assertReloadRecord(null, null);

    store.clear();
    fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = 123;
    assertReloadRecord(null, null);
  });

  await t.test("does not throw when document or HTMLMetaElement is missing", () => {
    const previousDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
    const previousMetaCtor = Object.getOwnPropertyDescriptor(globalThis, "HTMLMetaElement");
    try {
      Reflect.deleteProperty(globalThis, "document");
      Reflect.deleteProperty(globalThis, "HTMLMetaElement");
      store.clear();
      fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "win-no-dom";
      assertReloadRecord(null, "win-no-dom");

      store.clear();
      delete fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID;
      assertReloadRecord(null, null);
    } finally {
      if (previousDoc) Object.defineProperty(globalThis, "document", previousDoc);
      if (previousMetaCtor) Object.defineProperty(globalThis, "HTMLMetaElement", previousMetaCtor);
    }
  });
});
