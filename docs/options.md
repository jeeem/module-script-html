# Options and behavior

`installModuleScriptHtml(options?)` installs the listener and returns a `() => void` uninstall function that removes both the `error` and `unhandledrejection` listeners so you can reinstall. Duplicate calls return a no-op uninstall so they cannot detach active listeners.

If `window` is missing (SSR), `installModuleScriptHtml` returns a no-op function without attaching listeners.

v0 listens for module MIME errors and reloads one time. It does not add framework plugins or telemetry. One reload only covers a tab one deploy behind.

## Install options

| Option | Purpose |
| --- | --- |
| `storageKey` | Prefix for `sessionStorage` keys. Pass `{ storageKey: "my-app" }` to use `my-app:once` and `my-app:deploy`. Blank or whitespace-only values fall back to `module-script-html`. |
| `onBeforeReload(error)` | Small synchronous hook that runs right after the once guard is set and before reloading. Errors thrown by the callback are caught so recovery still reloads. |
| `reload()` | Replaces the default `location.reload()`. Runs after `onBeforeReload` and uses the same once-per-deploy guard. Example: `{ reload: () => location.replace("/latest") }`. |
| `shouldReload(error)` | Decide whether a matching error should trigger the guarded reload before the once guard or deploy transition is written. Returning `false` skips the reload and leaves the once guard unset, so a later matching error can still recover. Errors thrown by the predicate are caught and the guarded reload proceeds. |

## Storage keys and deploy IDs

Default `sessionStorage` key: `module-script-html:once` (set to `1` before the reload).

Before reload, the installer reads an optional `<meta name="deploy-id" content="...">` tag (falling back to `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`) and stores `{"previous": string | null, "next": string | null}` in `sessionStorage` under `module-script-html:deploy` (or `${storageKey}:deploy` when a custom prefix is set).

Before reload, the installer saves the failing module `<script>` element's absolute URL in `sessionStorage` under `module-script-html:failed-url` (or `${storageKey}:failed-url`). A recovery without a module script target, such as a modulepreload link failure, clears the previous URL. If the URL record cannot be stored, the guarded reload still proceeds.

If `module-script-html:once` is already set, it does not reload again.

On install, the once guard is cleared when the current deploy ID is a non-empty string that differs from the stored `next` deploy ID, so a tab kept open across `v1` -> `v2` -> `v3` deploys can recover once per deploy. An equal, missing, or corrupt deploy ID keeps the guard, so a broken deploy never reloads twice.

## What the listener matches

- Listens for `error` and `unhandledrejection`.
- Recognizes Chrome, Firefox, and Safari module MIME diagnostics for `text/html` and other rejected types such as `text/plain` and `application/octet-stream`.
- A generic module failure or a MIME type alone does not trigger a reload. Wrapped errors with an `Error.cause` chain are also checked.
- If a module script emits an error without a message, the listener checks the latest Resource Timing entry for its URL. It reloads only if the browser reports a script response of `text/html`. It makes no extra request and skips this check when the browser does not expose the content type.
- A `<link rel="modulepreload">` can fail the same way when a preloaded module is served as HTML. See the [error reference](error-reference.md) for the Resource Timing rules.

For the exact diagnostic strings, see the [error reference](error-reference.md). For install placement in Vite, Webpack, and plain ESM, see [framework recipes](framework-recipes.md).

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
