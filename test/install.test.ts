import assert from "node:assert/strict";
import { test } from "node:test";

const CHROME_WASM =
  'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".';
const FAILED_URL_KEY = "module-script-html:failed-url";

type Listener = (event: { error?: unknown; message?: string; reason?: unknown; target?: unknown }) => void;

class FakeScript {
  type = "module";
  src = "https://example.com/app.js";
}

class FakeLink {
  rel = "modulepreload";
  href = "https://example.com/app.js";
}

function createFakeWindow() {
  const listeners: Record<string, Listener[]> = {
    error: [],
    unhandledrejection: [],
  };
  const store = new Map<string, string>();
  let reloads = 0;

  const sessionStorage = {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };

  const location = {
    reload(): void {
      reloads += 1;
    },
  };

  const capturing = new Set<Listener>();
  const resources: { initiatorType: string; contentType?: string }[] = [];
  const fakeWindow = {
    HTMLScriptElement: FakeScript,
    HTMLLinkElement: FakeLink,
    performance: {
      getEntriesByName(name: string, type: string) {
        return name === "https://example.com/app.js" && type === "resource" ? resources : [];
      },
    },
    addEventListener(type: string, listener: Listener, capture = false): void {
      if (capture) capturing.add(listener);
      listeners[type]?.push(listener);
    },
    removeEventListener(type: string, listener: Listener, capture = false): void {
      if (capturing.has(listener) !== capture) return;
      capturing.delete(listener);
      const existing = listeners[type];
      if (!existing) return;
      const index = existing.indexOf(listener);
      if (index !== -1) existing.splice(index, 1);
    },
    sessionStorage,
    location,
  };

  return {
    fakeWindow,
    sessionStorage,
    location,
    get reloads() {
      return reloads;
    },
    get errorListeners() {
      return listeners.error.length;
    },
    get rejectionListeners() {
      return listeners.unhandledrejection.length;
    },
    resources,
    dispatchResourceError(target: FakeScript | FakeLink) {
      for (const listener of listeners.error) {
        if (capturing.has(listener)) listener({ target });
      }
    },
    dispatchError(error: Error, target?: FakeScript) {
      for (const listener of listeners.error) {
        listener({ error, message: error.message, target });
      }
    },
    dispatchRejection(reason: unknown) {
      for (const listener of listeners.unhandledrejection) {
        listener({ reason });
      }
    },
  };
}

type FakeWindowEnv = ReturnType<typeof createFakeWindow>;

async function withFakeGlobals<T>(fn: (env: FakeWindowEnv) => T | Promise<T>): Promise<T> {
  const env = createFakeWindow();
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.sessionStorage;
  const previousLocation = globalThis.location;

  // @ts-expect-error fake browser globals for the install tests
  globalThis.window = env.fakeWindow;
  // @ts-expect-error fake sessionStorage
  globalThis.sessionStorage = env.sessionStorage;
  // @ts-expect-error fake location
  globalThis.location = env.location;

  try {
    return await fn(env);
  } finally {
    if (previousWindow === undefined) {
      // @ts-expect-error restore Node globals
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
    // @ts-expect-error restore Node globals
    globalThis.sessionStorage = previousStorage;
    // @ts-expect-error restore Node globals
    globalThis.location = previousLocation;
  }
}

test("install is a no-op when window is missing", async () => {
  const previousWindow = globalThis.window;
  // Node has no window. Keep that true for this check.
  // @ts-expect-error test deletes the browser global
  delete globalThis.window;

  try {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    assert.equal(typeof uninstall, "function");
    assert.doesNotThrow(() => uninstall());
  } finally {
    if (previousWindow !== undefined) {
      globalThis.window = previousWindow;
    }
  }
});

test("a non-bubbling module error with an HTML response reloads only once", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const errors: unknown[] = [];
    const urlsBeforeReload: (string | null)[] = [];
    const uninstall = installModuleScriptHtml({
      onBeforeReload(error) {
        errors.push(error);
        urlsBeforeReload.push(env.sessionStorage.getItem(FAILED_URL_KEY));
      },
    });
    try {
      const script = new FakeScript();
      env.resources.push({ initiatorType: "script", contentType: "text/html" });
      env.dispatchResourceError(script);
      env.dispatchResourceError(script);
      assert.deepEqual(errors, [{ target: script }]);
      assert.deepEqual(urlsBeforeReload, [script.src]);
      assert.equal(env.reloads, 1);
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
    } finally {
      uninstall();
    }
    assert.equal(env.errorListeners, 0);
  });
});

test("a matching diagnostic stores a module target URL under the configured prefix", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("module-script-html");
    const uninstall = installModuleScriptHtml({ storageKey: "  my-app  " });
    try {
      const script = new FakeScript();
      const later = new FakeScript();
      later.src = "https://example.com/another.js";
      env.dispatchError(new Error(CHROME_WASM), script);
      env.dispatchError(new Error(CHROME_WASM), later);
      assert.equal(env.sessionStorage.getItem("my-app:failed-url"), script.src);
      assert.equal(env.sessionStorage.getItem(FAILED_URL_KEY), null);
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
  });
});

test("a recovery with no module target removes an earlier URL", async () => {
  await withFakeGlobals(async (env) => {
    env.sessionStorage.setItem(FAILED_URL_KEY, "https://example.com/old.js");
    const { installModuleScriptHtml } = await import("module-script-html");
    const uninstall = installModuleScriptHtml();
    try {
      env.dispatchRejection(new Error(CHROME_WASM));
      assert.equal(env.sessionStorage.getItem(FAILED_URL_KEY), null);
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
  });
});

test("a failure to store the URL still allows one recovery reload", async () => {
  await withFakeGlobals(async (env) => {
    const setItem = env.sessionStorage.setItem;
    let urlWrites = 0;
    env.sessionStorage.setItem = (key, value) => {
      if (key === FAILED_URL_KEY) {
        urlWrites++;
        throw new Error("out of storage");
      }
      setItem(key, value);
    };
    const { installModuleScriptHtml } = await import("module-script-html");
    const uninstall = installModuleScriptHtml();
    try {
      const script = new FakeScript();
      env.dispatchError(new Error(CHROME_WASM), script);
      env.dispatchError(new Error(CHROME_WASM), script);
      assert.equal(urlWrites, 1);
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
  });
});

test("module resource errors compare the media type without case or parameters", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      const script = new FakeScript();
      env.resources.push({ initiatorType: "script", contentType: "text/htmlx; charset=utf-8" });
      env.dispatchResourceError(script);
      assert.equal(env.reloads, 0);
      assert.equal(env.sessionStorage.getItem(FAILED_URL_KEY), null);
      env.resources.push({ initiatorType: "script", contentType: "TEXT/HTML ; charset=utf-8" });
      env.dispatchResourceError(script);
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
  });
});

test("resource errors need HTML timing evidence for the same module", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      const script = new FakeScript();
      env.dispatchResourceError(script);
      env.resources.push({ initiatorType: "script" });
      env.dispatchResourceError(script);
      env.resources.push({ initiatorType: "fetch", contentType: "text/html" });
      env.dispatchResourceError(script);
      env.resources.push({ initiatorType: "script", contentType: "text/html" });
      script.type = "text/javascript";
      env.dispatchResourceError(script);
      script.type = "module";
      const other = new FakeScript();
      other.src = "https://example.com/another.js";
      env.dispatchResourceError(other);
      env.resources.push({ initiatorType: "script", contentType: "text/javascript" });
      env.dispatchResourceError(script);
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("once guard reloads a matching MIME error only the first time", async () => {
  const env = createFakeWindow();
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.sessionStorage;
  const previousLocation = globalThis.location;

  // @ts-expect-error fake browser globals for the once-guard test
  globalThis.window = env.fakeWindow;
  // @ts-expect-error fake sessionStorage
  globalThis.sessionStorage = env.sessionStorage;
  // @ts-expect-error fake location
  globalThis.location = env.location;

  try {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();

    env.dispatchError(new Error("Loading chunk 1 failed."));
    env.dispatchError(new Error("Failed to load module script"));
    env.dispatchRejection("Unexpected response: text/plain");
    assert.equal(env.reloads, 0);
    assert.equal(env.sessionStorage.getItem("module-script-html:once"), null);

    env.dispatchError(new Error(CHROME_WASM.replace("text/html", "text/plain")));
    assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
    assert.equal(env.reloads, 1);

    env.dispatchError(new Error(CHROME_WASM));
    env.dispatchRejection(new Error(CHROME_WASM.replace("text/html", "application/octet-stream")));
    assert.equal(env.reloads, 1);
    assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");

    uninstall();
  } finally {
    if (previousWindow === undefined) {
      // @ts-expect-error restore Node globals
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
    // @ts-expect-error restore Node globals
    globalThis.sessionStorage = previousStorage;
    // @ts-expect-error restore Node globals
    globalThis.location = previousLocation;
  }
});

function replaceSessionStorage(env: FakeWindowEnv, descriptor: PropertyDescriptor): void {
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, ...descriptor });
  Object.defineProperty(env.fakeWindow, "sessionStorage", { configurable: true, ...descriptor });
}

const unavailableStorageCases: Record<string, (env: FakeWindowEnv) => void> = {
  "sessionStorage.getItem throws": (env) => {
    env.sessionStorage.getItem = () => {
      throw new Error("storage read failed");
    };
  },
  "sessionStorage.setItem throws": (env) => {
    env.sessionStorage.setItem = () => {
      throw new DOMException("storage is full", "QuotaExceededError");
    };
  },
  "the sessionStorage getter throws": (env) => {
    replaceSessionStorage(env, {
      get() {
        throw new DOMException("storage is blocked", "SecurityError");
      },
    });
  },
  "sessionStorage is undefined": (env) => {
    replaceSessionStorage(env, { value: undefined });
  },
};

for (const [description, configure] of Object.entries(unavailableStorageCases)) {
  test(`matching MIME errors do not throw or reload when ${description}`, async () => {
    await withFakeGlobals(async (env) => {
      const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")!;
      const { installModuleScriptHtml } = await import("../dist/install.js");
      let uninstall: (() => void) | undefined;
      try {
        configure(env);
        uninstall = installModuleScriptHtml();
        assert.doesNotThrow(() => env.dispatchError(new Error(CHROME_WASM)));
        assert.doesNotThrow(() => env.dispatchRejection(new Error(CHROME_WASM)));
        assert.equal(env.reloads, 0);
      } finally {
        Object.defineProperty(globalThis, "sessionStorage", previousStorage);
        uninstall?.();
      }
    });
  });
}

test("uninstall detaches both error and unhandledrejection listeners", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    assert.equal(env.errorListeners, 1);
    assert.equal(env.rejectionListeners, 1);

    uninstall();
    assert.equal(env.errorListeners, 0);
    assert.equal(env.rejectionListeners, 0);

    env.dispatchError(new Error(CHROME_WASM));
    env.dispatchRejection(new Error(CHROME_WASM));
    assert.equal(env.reloads, 0);
    assert.equal(env.sessionStorage.getItem("module-script-html:once"), null);
  });
});

test("reinstall attaches fresh listeners after uninstall", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    installModuleScriptHtml()();

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.errorListeners, 1);
      assert.equal(env.rejectionListeners, 1);

      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 1);
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
    } finally {
      uninstall();
    }
  });
});

test("duplicate install returns a no-op uninstall that keeps active listeners", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      const duplicateUninstall = installModuleScriptHtml();
      assert.equal(typeof duplicateUninstall, "function");
      assert.doesNotThrow(() => duplicateUninstall());
      assert.equal(env.errorListeners, 1);
      assert.equal(env.rejectionListeners, 1);

      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
    assert.equal(env.errorListeners, 0);
    assert.equal(env.rejectionListeners, 0);
  });
});

test("uninstall is idempotent and does not affect a later install", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    uninstall();
    assert.doesNotThrow(() => uninstall());
    assert.equal(env.errorListeners, 0);
    assert.equal(env.rejectionListeners, 0);

    const reinstall = installModuleScriptHtml();
    try {
      assert.equal(env.errorListeners, 1);
      assert.equal(env.rejectionListeners, 1);

      // Calling a stale cleanup while a later install is active must not reset installed.
      assert.doesNotThrow(() => uninstall());
      assert.equal(env.errorListeners, 1);
      assert.equal(env.rejectionListeners, 1);

      const duplicateUninstall = installModuleScriptHtml();
      duplicateUninstall();
      assert.equal(env.errorListeners, 1);
      assert.equal(env.rejectionListeners, 1);
    } finally {
      reinstall();
      assert.equal(env.errorListeners, 0);
      assert.equal(env.rejectionListeners, 0);
      assert.doesNotThrow(() => uninstall());
    }
  });
});

test("install clears the once guard when the current deploy ID differs from the stored next", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem(
      "module-script-html:deploy",
      JSON.stringify({ previous: "v1", next: "v2" })
    );
    env.sessionStorage.setItem("module-script-html:once", "1");
    // @ts-expect-error fake deploy id global
    env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "v3";

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), null);

      // The guard is gone, so the next matching MIME error reloads once again.
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 1);

      // And the re-armed guard stops the second reload.
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 1);
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
    } finally {
      uninstall();
    }
  });
});

test("install keeps the once guard when the current deploy ID equals the stored next", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem(
      "module-script-html:deploy",
      JSON.stringify({ previous: "v1", next: "v2" })
    );
    env.sessionStorage.setItem("module-script-html:once", "1");
    // @ts-expect-error fake deploy id global
    env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "v2";

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("install keeps the once guard when the current deploy ID is missing", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem(
      "module-script-html:deploy",
      JSON.stringify({ previous: "v1", next: "v2" })
    );
    env.sessionStorage.setItem("module-script-html:once", "1");

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("install keeps the once guard when the stored next is null", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem(
      "module-script-html:deploy",
      JSON.stringify({ previous: "v1", next: null })
    );
    env.sessionStorage.setItem("module-script-html:once", "1");
    // @ts-expect-error fake deploy id global
    env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "v2";

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("install keeps the once guard when the stored record is corrupt", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem("module-script-html:deploy", "not-json{");
    env.sessionStorage.setItem("module-script-html:once", "1");
    // @ts-expect-error fake deploy id global
    env.fakeWindow.__MODULE_SCRIPT_HTML_DEPLOY_ID = "v3";

    const uninstall = installModuleScriptHtml();
    try {
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      env.dispatchError(new Error(CHROME_WASM));
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("install does not throw when sessionStorage is restricted", async () => {
  const env = createFakeWindow();
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.sessionStorage;
  const previousLocation = globalThis.location;

  const throwingStorage = {
    getItem(): string | null {
      throw new Error("SecurityError");
    },
    setItem(): void {
      throw new Error("SecurityError");
    },
    removeItem(): void {
      throw new Error("SecurityError");
    },
  };

  // @ts-expect-error fake browser globals for the restricted-storage test
  globalThis.window = env.fakeWindow;
  // @ts-expect-error fake sessionStorage
  globalThis.sessionStorage = throwingStorage;
  // @ts-expect-error fake location
  globalThis.location = env.location;

  try {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      assert.doesNotThrow(() => env.dispatchError(new Error(CHROME_WASM)));
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  } finally {
    if (previousWindow === undefined) {
      // @ts-expect-error restore Node globals
      delete globalThis.window;
    } else {
      globalThis.window = previousWindow;
    }
    // @ts-expect-error restore Node globals
    globalThis.sessionStorage = previousStorage;
    // @ts-expect-error restore Node globals
    globalThis.location = previousLocation;
  }
});

test("a modulepreload link error with an HTML response reloads only once", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const errors: unknown[] = [];
    const uninstall = installModuleScriptHtml({ onBeforeReload: (error) => errors.push(error) });
    try {
      const link = new FakeLink();
      env.sessionStorage.setItem(FAILED_URL_KEY, "https://example.com/old-script.js");
      env.resources.push({ initiatorType: "link", contentType: "TEXT/HTML; charset=utf-8" });
      env.dispatchResourceError(link);
      env.dispatchResourceError(link);
      assert.deepEqual(errors, [{ target: link }]);
      assert.equal(env.reloads, 1);
      assert.equal(env.sessionStorage.getItem("module-script-html:once"), "1");
      assert.equal(env.sessionStorage.getItem(FAILED_URL_KEY), null);

      // The once guard also holds across a fresh install in the same session.
      uninstall();
      const reinstall = installModuleScriptHtml();
      env.dispatchResourceError(link);
      assert.equal(env.reloads, 1);
      reinstall();
    } finally {
      uninstall();
    }
  });
});

test("modulepreload link errors respect an existing once guard", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    env.sessionStorage.setItem("module-script-html:once", "1");
    const uninstall = installModuleScriptHtml();
    try {
      env.resources.push({ initiatorType: "link", contentType: "text/html" });
      env.dispatchResourceError(new FakeLink());
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

test("links that are not modulepreload do not trigger a reload", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      env.resources.push({ initiatorType: "link", contentType: "text/html" });
      for (const rel of ["stylesheet", "preload", "modulepreloadx", ""]) {
        const link = new FakeLink();
        link.rel = rel;
        env.dispatchResourceError(link);
      }
      const empty = new FakeLink();
      empty.href = "";
      env.dispatchResourceError(empty);
      const upper = new FakeLink();
      upper.rel = "ModulePreload";
      assert.equal(env.reloads, 0);
      env.dispatchResourceError(upper);
      assert.equal(env.reloads, 1);
    } finally {
      uninstall();
    }
  });
});

test("modulepreload link errors need HTML timing evidence for the same URL", async () => {
  await withFakeGlobals(async (env) => {
    const { installModuleScriptHtml } = await import("../dist/install.js");
    const uninstall = installModuleScriptHtml();
    try {
      const link = new FakeLink();
      env.dispatchResourceError(link);
      env.resources.push({ initiatorType: "link" });
      env.dispatchResourceError(link);
      env.resources.push({ initiatorType: "other", contentType: "text/javascript" });
      env.dispatchResourceError(link);
      env.resources.push({ initiatorType: "script", contentType: "text/htmlx" });
      env.dispatchResourceError(link);
      const other = new FakeLink();
      other.href = "https://example.com/another.js";
      env.resources.push({ initiatorType: "other", contentType: "text/html" });
      env.dispatchResourceError(other);
      assert.equal(env.reloads, 0);

      // A script target still needs script-initiated evidence, not a link entry.
      env.resources.push({ initiatorType: "link", contentType: "text/html" });
      env.dispatchResourceError(new FakeScript());
      assert.equal(env.reloads, 0);
    } finally {
      uninstall();
    }
  });
});

for (const initiatorType of ["other", "script", "link"]) {
  test(`a modulepreload link error reloads when the HTML timing entry has initiatorType ${initiatorType}`, async () => {
    await withFakeGlobals(async (env) => {
      const { installModuleScriptHtml } = await import("../dist/install.js");
      const uninstall = installModuleScriptHtml();
      try {
        env.resources.push({ initiatorType, contentType: "text/html" });
        env.dispatchResourceError(new FakeLink());
        assert.equal(env.reloads, 1);
      } finally {
        uninstall();
      }
    });
  });
}
