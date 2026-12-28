# module-script-html

After a deploy, a browser tab can reload once if the browser rejects a module script served as HTML, plain text or another unexpected MIME type.

People already search for this: `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"`.

Firefox reports `Loading module from ... was blocked because of a disallowed MIME type ("text/html")`. Safari reports `'text/html' is not a valid JavaScript MIME type`.

See the [browser module MIME error reference](docs/error-reference.md) for diagnostic examples and the resource-error fallback.

See [CDN and server caching](docs/cdn-and-server-caching.md) for why servers return `text/html` for stale module scripts after a deploy and how to set caching headers.

See [cross-origin modules and import maps](docs/cross-origin-and-import-maps.md) for CDN response headers and a reload filter for third-party scripts.

See [Service Worker and Workbox stale module recovery](docs/service-worker.md) for denylisting module requests from the navigation fallback and pairing recovery with a service-worker update.

See [troubleshooting](docs/troubleshooting.md) for the one-reload guard, resource-error detection limits, unavailable `sessionStorage`, and real server MIME misconfiguration.

## Install

```ts
import "module-script-html/install"
```

## Framework recipes

See [framework recipes](docs/framework-recipes.md) for plain ESM, Vite, Webpack, and custom `storageKey` examples.

See the [testing guide](docs/testing.md) for unit-testing `installModuleScriptHtml()` and simulating stale module scripts in Playwright.

## Where it runs

The code lives in the frontend bundle only. It is not a backend. There is no account and no database.

## Start

The listener is an afternoon. To run the demo:

```bash
cd demo
npm install
npm run dev
```

Click "Simulate MIME error". The page reloads once.

## v0

v0 listens for module MIME errors and reloads one time. It does not add framework plugins or telemetry.

One reload only covers a tab one deploy behind.

## Behavior

- sessionStorage key: `module-script-html:once` (set to `1` before the reload). Pass `{ storageKey: "my-app" }` to use `my-app:once` and `my-app:deploy` instead. Blank or whitespace-only values fall back to `module-script-html`.
- Before reload, reads an optional `<meta name="deploy-id" content="...">` tag (falling back to `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`) and stores `{"previous": string | null, "next": string | null}` in sessionStorage under `module-script-html:deploy` (or `${storageKey}:deploy` when a custom prefix is set)
- Listens for `error` and `unhandledrejection`
- Recognizes the Chrome, Firefox and Safari diagnostics above for `text/html` and other rejected types such as `text/plain` and `application/octet-stream`.
- A generic module failure or a MIME type alone does not trigger a reload. Wrapped errors with an `Error.cause` chain are also checked.
- If a module script emits an error without a message, the listener checks the latest Resource Timing entry for its URL. It reloads only if the browser reports a script response of `text/html`. It makes no extra request and skips this check when the browser does not expose the content type.
- A `<link rel="modulepreload">` can fail the same way when a preloaded module is served as HTML. If the link emits an error without a message, the listener checks the latest Resource Timing entry for the link's `href` and reloads only if that entry reports `text/html`. The entry's `initiatorType` is not required to be `link`, because Chromium reports modulepreload requests as `other` or `script`. Other links, such as `rel="stylesheet"` or `rel="preload"`, are ignored.
- If `module-script-html:once` is already set, it does not reload again
- On install, the once guard is cleared when the current deploy ID is a non-empty string that differs from the stored `next` deploy ID, so a tab kept open across `v1` -> `v2` -> `v3` deploys can recover once per deploy; an equal, missing or corrupt deploy ID keeps the guard, so a broken deploy never reloads twice
- If `window` is missing (SSR), `installModuleScriptHtml` returns a no-op function without attaching listeners
- `installModuleScriptHtml(options?)` returns a `() => void` uninstall function that removes both `error` and `unhandledrejection` listeners and lets you reinstall. Duplicate calls return a no-op uninstall so they cannot detach active listeners.
- Pass `{ onBeforeReload(error) { ... } }` to run a small synchronous hook right after `module-script-html:once` is set and before reloading. Errors thrown by the callback are caught so recovery still reloads.
- Pass `{ reload: () => location.replace("/latest") }` to replace the default `location.reload()`. The custom callback runs after `onBeforeReload` and uses the same once-per-deploy guard.
- Pass `{ shouldReload(error) { return condition } }` to decide whether a matching error should trigger the guarded reload before the once guard or deploy transition is written. Returning `false` skips the reload and leaves the once guard unset, so a later matching error can still recover. Errors thrown by the predicate are caught and the guarded reload proceeds.

## Read the last deploy transition

After a reload, read the IDs saved in this tab without clearing them or installing a listener.

```ts
import { readDeployTransition } from "module-script-html"

const transition = readDeployTransition()
if (transition) {
  console.log(transition.previous, transition.next)
}
```

Either ID can be `null` if it was unknown. The helper returns `null` if the record is missing or invalid, if storage is unavailable, or during server rendering.

Pass the same `storageKey` to read a custom prefix: `readDeployTransition("my-app")`. When omitted, blank or whitespace-only values fall back to `module-script-html`.

## Manual retry / test cleanup

`resetReloadGuard(storageKey?)` clears the once-per-session reload guard, so a manual retry (or test cleanup) can allow one more recovery reload. Pass the same `storageKey` you configured, if any:

```ts
import { resetReloadGuard } from "module-script-html";

resetReloadGuard();
// or, with a custom key:
resetReloadGuard("my-app");
```

## First session

1. At the repo root, run `npm install`.
2. Run `npm run build`.
3. Change into the demo with `cd demo`.
4. Run `npm install`.
5. Run `npm run dev`.
6. Open the local page Vite prints.
7. Click "Simulate MIME error" once.
8. Confirm the page reloads and the line shows `Reload flag:` plus a value.
9. Click the button again and confirm the page does not reload.
10. Read `src/install.ts`.

## Related package

For dynamic import and chunk fetch failures after a deploy, see [chunk-reload](https://github.com/jeeem/chunk-reload).

## Contributing

Issues and pull requests are welcome at https://github.com/jeeem/module-script-html.

Pick an open good first issue: https://github.com/jeeem/module-script-html/issues

Quick local check: `npm test`

Keep the one-reload behavior. A pull request should say what changed and how it was tested.

Coding agents should follow the same rules in [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

If you find this package useful, please star the repo on GitHub.
