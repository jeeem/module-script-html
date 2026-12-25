# Framework recipes

Integration examples for `module-script-html` across plain ESM, Vite, Webpack, and multi-app origins.

## Side-effect import vs. `installModuleScriptHtml(options?)`

- Use **`import "module-script-html/install"`** when you want zero-config installation with default `sessionStorage` keys (`module-script-html:once` and `module-script-html:deploy`) and the default `location.reload()`.
- Call **`installModuleScriptHtml(options?)`** directly when you need any of:
  - `onBeforeReload(error)` — run a small synchronous hook after the once guard is written and right before reload
  - `reload()` — replace the default `location.reload()`
  - `storageKey` — namespace `sessionStorage` keys when multiple apps share an origin
  - the returned `() => void` uninstall function (useful in tests or controlled lifecycles)

> `installModuleScriptHtml` returns a no-op function when `window` is undefined (SSR), so it is safe to import in universal bundles.

---

## Plain HTML / native ESM

Place the listener at the top of your entry module so it runs before dynamic imports or lazy route modules execute.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta name="deploy-id" content="2026-12-25-build-42" />
    <script type="module" src="/assets/app.js"></script>
  </head>
  <body></body>
</html>
```

```ts
// app.ts (zero-config)
import "module-script-html/install";
```

Or configure it explicitly:

```ts
import { installModuleScriptHtml } from "module-script-html";

const uninstall = installModuleScriptHtml({
  onBeforeReload: (error) => {
    console.warn("Reloading once after module MIME error:", error);
  },
});
```

---

## Vite

Import `module-script-html/install` as the **first line** of `src/main.ts` (or `src/main.tsx`):

```ts
// src/main.ts
import "module-script-html/install";
import { createApp } from "./app";

createApp();
```

To allow tabs kept open across multiple deploys (`v1` → `v2` → `v3`) to recover once per deploy, inject a deploy ID in `index.html`:

```html
<!-- index.html -->
<meta name="deploy-id" content="%VITE_DEPLOY_ID%" />
```

Alternatively, set `window.__MODULE_SCRIPT_HTML_DEPLOY_ID` before the entry module executes (the `<meta name="deploy-id">` tag takes precedence if both are present and non-blank).

---

## Webpack

Install the listener early in your entry chunk and optionally hook `onBeforeReload` or inspect the transition after reload with `readDeployTransition()`:

```ts
// src/index.ts
import {
  installModuleScriptHtml,
  readDeployTransition,
} from "module-script-html";

installModuleScriptHtml({
  onBeforeReload: (error) => {
    // Runs synchronously after the once guard is written, before reload.
    console.warn("Stale module script detected:", error);
  },
});

const transition = readDeployTransition();
if (transition) {
  console.info(
    `Recovered from deploy ${transition.previous ?? "unknown"} -> ${transition.next ?? "unknown"}`,
  );
}
```

If your app injects its build ID via a global variable instead of a `<meta>` tag:

```ts
window.__MODULE_SCRIPT_HTML_DEPLOY_ID = process.env.DEPLOY_ID;
```

---

## Custom `storageKey` (multiple apps / micro-frontends on one origin)

When several apps share the same origin, give each one a distinct `storageKey` so their `sessionStorage` guards and deploy transition records do not collide:

```ts
import {
  installModuleScriptHtml,
  readDeployTransition,
} from "module-script-html";

const STORAGE_KEY = "checkout-app";

installModuleScriptHtml({
  storageKey: STORAGE_KEY,
  reload: () => location.replace("/checkout"),
});

const transition = readDeployTransition(STORAGE_KEY);
if (transition) {
  console.info(transition.previous, transition.next);
}
```

This writes `checkout-app:once` and `checkout-app:deploy` instead of `module-script-html:once` and `module-script-html:deploy`. Blank or whitespace-only values fall back to `module-script-html`.
