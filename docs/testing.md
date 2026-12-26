# Testing module-script-html

This guide shows how to test `module-script-html` recovery reliably in unit tests and Playwright E2E tests without triggering a real `location.reload()` loop.

## Unit testing `installModuleScriptHtml()`

`installModuleScriptHtml(options?)` returns an `uninstall()` function that removes both the `error` and `unhandledrejection` listeners and resets the internal installed flag so the next test can reinstall cleanly. Always call `uninstall()` and clear `sessionStorage` between test cases. Note that the unit-test snippets below assume a DOM-like test environment (such as JSDOM or happy-dom) or stubbed `window`, `document`, and `sessionStorage`, since plain `node:test` does not define those globals.

```ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { installModuleScriptHtml } from "module-script-html";

const STORAGE_KEY = "my-app";
let uninstall = () => {};

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  uninstall();
});

test("reloads once using custom callbacks and guards repeated errors", () => {
  const events: string[] = [];

  // A matching module-script MIME error reaches shouldReload; returning false leaves the once guard unset.
  const mimeError = new TypeError(
    'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".',
  );
  let allowReload = false;
  uninstall = installModuleScriptHtml({
    storageKey: STORAGE_KEY,
    onBeforeReload(error) {
      events.push(`before:${String(error)}`);
    },
    shouldReload(error) {
      const allowed = allowReload && error instanceof Error && error.message.includes("text/html");
      events.push(`should:${allowed}`);
      return allowed;
    },
    reload() {
      events.push("reload");
    },
  });

  window.dispatchEvent(new ErrorEvent("error", { error: mimeError }));
  assert.equal(sessionStorage.getItem(`${STORAGE_KEY}:once`), null);

  // Once shouldReload allows it, recovery runs: shouldReload -> once guard -> onBeforeReload -> reload.
  allowReload = true;
  window.dispatchEvent(new ErrorEvent("error", { error: mimeError }));
  // A repeated error in the same deploy does not reload again.
  window.dispatchEvent(new ErrorEvent("error", { error: mimeError }));

  assert.equal(sessionStorage.getItem(`${STORAGE_KEY}:once`), "1");
  assert.deepEqual(events, [
    "should:false",
    "should:true",
    `before:${String(mimeError)}`,
    "reload",
  ]);
});
```

Key behaviors to verify in unit tests:

- Always call `uninstall()` in `afterEach`. Duplicate `installModuleScriptHtml()` calls return a no-op uninstall so they cannot detach active listeners.
- Pass a custom `reload` callback to avoid calling `location.reload()` in JSDOM, happy-dom, or Node test stubs.
- `shouldReload(error)` runs **before** the once guard or deploy transition is written; returning `false` leaves `${storageKey}:once` unset so a later matching error can still recover. Errors thrown by `shouldReload` or `onBeforeReload` are caught so recovery still runs.
- Blank or whitespace-only `storageKey` values fall back to `"module-script-html"`.

## Testing deploy-ID transitions

Before reloading, `installModuleScriptHtml()` reads `<meta name="deploy-id" content="...">` (falling back to `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`) and writes `{ previous, next }` to `sessionStorage` under `${storageKey}:deploy` (default `module-script-html:deploy`).

On the next `installModuleScriptHtml()` call, the once guard is cleared **only** when the current deploy ID is a non-empty string that differs from the stored `next` ID.

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { installModuleScriptHtml, readDeployTransition } from "module-script-html";

function setDeployMeta(id: string) {
  let meta = document.querySelector('meta[name="deploy-id"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "deploy-id");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", id);
}

test("records transitions and allows one recovery per deploy", () => {
  sessionStorage.clear();
  let reloads = 0;

  setDeployMeta("v1");
  let uninstall = installModuleScriptHtml({ reload: () => { reloads += 1; } });

  const error = new TypeError(
    'Loading module from "https://example.com/app.js" was blocked because of a disallowed MIME type ("text/html")',
  );
  window.dispatchEvent(new ErrorEvent("error", { error }));
  assert.equal(reloads, 1);
  assert.deepEqual(readDeployTransition(), { previous: null, next: "v1" });
  uninstall();

  // Same deploy keeps the guard.
  uninstall = installModuleScriptHtml({ reload: () => { reloads += 1; } });
  window.dispatchEvent(new ErrorEvent("error", { error }));
  assert.equal(reloads, 1);
  uninstall();

  // New deploy clears the guard once.
  setDeployMeta("v2");
  uninstall = installModuleScriptHtml({ reload: () => { reloads += 1; } });
  window.dispatchEvent(new ErrorEvent("error", { error }));
  assert.equal(reloads, 2);
  assert.deepEqual(readDeployTransition(), { previous: "v1", next: "v2" });
  uninstall();
});
```

Remember to clear `sessionStorage` and remove any `<meta name="deploy-id">` element (or reset `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`) between tests.

## Playwright E2E testing

To run the repository's real Chromium fixture locally:

```bash
npm ci
npx playwright install chromium --only-shell
npm run test:e2e
```

The fixture builds the package and serves it on loopback. It checks both a stale module that becomes valid after one reload and one that keeps returning HTML. Use Playwright's bundled Chromium: the native script error has no message, so recovery depends on the browser exposing `PerformanceResourceTiming.contentType`. No browser is required for the regular `npm test` suite.

Use `page.route()` to serve `200 OK` with `Content-Type: text/html` for a stale module script URL, and track page loads to confirm the tab reloads **once** and stops instead of looping when the error repeats.

```ts
import { expect, test } from "@playwright/test";

test("reloads once when a stale module script returns text/html", async ({ page }) => {
  let documentLoads = 0;
  let staleRequests = 0;

  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) documentLoads += 1;
  });

  // Always return HTML for the stale chunk (including ?repeat=1) to prove recovery does not loop.
  await page.route("**/assets/stale-chunk.js*", async (route) => {
    staleRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html><body>fallback</body></html>",
    });
  });

  await page.goto("/");
  const initialLoads = documentLoads;

  // Append a real <script type="module"> element so Chromium fires a capture-phase error event
  // and records PerformanceResourceTiming.contentType as "text/html".
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/assets/stale-chunk.js";
    document.head.appendChild(script);
  });

  // Wait for the single reload to finish.
  await page.waitForFunction(() => sessionStorage.getItem("module-script-html:once") === "1");
  await expect.poll(() => documentLoads).toBe(initialLoads + 1);

  // Trigger a second real routed failure and confirm there is no second reload.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/assets/stale-chunk.js?repeat=1";
    document.head.appendChild(script);
  });
  await expect.poll(() => staleRequests).toBe(2);
  await page.waitForTimeout(300);

  expect(documentLoads).toBe(initialLoads + 1);
});
```

Tip: Playwright creates a fresh browser context (and empty `sessionStorage`) per test by default. If you reuse a page or context across tests, run `await page.evaluate(() => sessionStorage.clear())` before each test and keep `page.route()` handlers scoped to the stale asset URL.
