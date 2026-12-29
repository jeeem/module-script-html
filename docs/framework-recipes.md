# Framework recipes

These examples show where to install `module-script-html` in common frontend setups. The API names and options match the package exports.

## Choose an entry style

Use the zero-config side-effect entry when the defaults are enough:

```ts
import "module-script-html/install"
```

This runs `installModuleScriptHtml()` with no options as soon as the module is evaluated.

Call `installModuleScriptHtml(options)` directly when you need options such as `storageKey`, `onBeforeReload`, or `reload`, or when you want the returned uninstall function (`() => void`).

```ts
import { installModuleScriptHtml } from "module-script-html"

const uninstall = installModuleScriptHtml({
  onBeforeReload(error) {
    console.warn("Reloading after a module MIME error", error)
  },
})
```

Install it at the top of the entry script, before the rest of the app loads, so the listeners are active when a module fails.

## Plain HTML / native ESM

For a native ESM app, install at the top of your entry script:

```html
<meta name="deploy-id" content="2026-05-15T10:00:00Z">
<script type="module" src="/main.js"></script>
```

```js
// main.js
import "module-script-html/install"

import "./app.js"
```

If you need options, call `installModuleScriptHtml()` instead:

```js
// main.js
import { installModuleScriptHtml } from "module-script-html"

installModuleScriptHtml()
```

The optional `<meta name="deploy-id" content="...">` tag (or `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`) gives the reload guard a deploy ID. After a recovery reload, `readDeployTransition()` can report the previous and next deploy IDs for that tab.

## Vite

Import the side-effect entry at the top of `src/main.ts`:

```ts
// src/main.ts
import "module-script-html/install"

import { createApp } from "vue" // or your framework
```

Add a deploy ID meta tag to `index.html` so each deploy can be identified:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="deploy-id" content="%VITE_DEPLOY_ID%">
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

Set `VITE_DEPLOY_ID` to a value that changes on every deploy (for example a commit SHA or build timestamp). The exact value is up to your build; the listener only compares the trimmed string.

If you need options, use the direct call in `src/main.ts` instead of the side-effect import:

```ts
import { installModuleScriptHtml } from "module-script-html"

installModuleScriptHtml({
  storageKey: "my-app",
})
```

## Webpack

Install early in the entry chunk, before other app imports run. Use a dynamic `import()` for the rest of the app so static imports are not hoisted ahead of `installModuleScriptHtml(...)`:

```js
// src/index.js
import { installModuleScriptHtml, readDeployTransition } from "module-script-html"

installModuleScriptHtml({
  onBeforeReload(error) {
    // Runs after the once-per-deploy guard is set and before reload.
    // Keep it synchronous and small; errors are caught so recovery still reloads.
    console.warn("Module MIME error before reload", error)
  },
})

const lastTransition = readDeployTransition()
if (lastTransition) {
  // previous/next are deploy IDs, or null when unknown.
  console.log("Last deploy transition", lastTransition.previous, lastTransition.next)
}

// Dynamic import so bootstrap runs after installModuleScriptHtml() above.
import("./bootstrap")
```

Use `onBeforeReload` for small synchronous work such as logging. To change the reload behavior, pass `reload` (for example `reload: () => location.replace("/latest")`); the custom reload runs after `onBeforeReload` and uses the same once-per-deploy guard.

## Custom `storageKey` for shared origins

When multiple micro-frontends or apps share an origin, give each app its own storage key so their once-per-deploy guards and deploy records do not collide:

```ts
import { installModuleScriptHtml, readDeployTransition } from "module-script-html"

installModuleScriptHtml({ storageKey: "checkout-app" })

const transition = readDeployTransition("checkout-app")
```

The keys become `checkout-app:once` and `checkout-app:deploy` in `sessionStorage`. Blank or whitespace-only values fall back to the default `module-script-html` key.

Pass the same `storageKey` to both `installModuleScriptHtml()` and `readDeployTransition()`.

## Notes

- `installModuleScriptHtml()` is a no-op during server rendering (`window` is missing).
- Duplicate installs return a no-op uninstall function and do not attach a second listener.
- The listener reloads once per deploy when it recognizes a browser module-script MIME diagnostic or a module-script resource error reported as `text/html`.

For the exact browser diagnostics and fallback behavior, see [error-reference.md](./error-reference.md). For every install option and the once-per-deploy guard, see [options.md](./options.md).
