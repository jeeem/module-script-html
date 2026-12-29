# Troubleshooting

Use this guide when a module MIME error does not reload the page, or when the page reloads once and then stops. The behavior below follows [`src/install.ts`](../src/install.ts), [`src/detect.ts`](../src/detect.ts), and [`src/deploy.ts`](../src/deploy.ts).

## The page reloaded once and then stopped

That is the reload guard working as intended. Before reloading, the installer sets `module-script-html:once` to `1` in `sessionStorage`. While that key is present, another matching error does not reload again, so a broken deploy cannot put the tab in a reload loop. A custom `storageKey` changes the prefix, for example `my-app:once`.

To let a later deploy recover once more, give each deploy a stable ID. The installer reads a non-empty `<meta name="deploy-id" content="...">` tag first, then falls back to `window.__MODULE_SCRIPT_HTML_DEPLOY_ID`:

```html
<meta name="deploy-id" content="2026-12-26-1" />
```

On install, the guard is cleared only when the current deploy ID is non-empty and differs from the `next` ID stored under `module-script-html:deploy` during the previous recovery. If the IDs match, or either ID is missing or unreadable, the guard stays set. So the ID must be present before the first recovery reload and must change on the next deploy. Adding an ID only after a reload that stored no ID will not clear the guard.

## A module script error did not trigger a reload

A plain resource error on `<script type="module" src="...">` carries no MIME message. For that case, the installer checks the latest Resource Timing entry for the script URL and reloads only when the entry is for a script and `PerformanceResourceTiming.contentType` is `text/html`. It makes no extra request.

This fallback stays inactive when:

- the browser does not expose `contentType`, or the entry is missing;
- the script is cross-origin and the response does not expose its content type to the page. Check the actual timing entry first. `Timing-Allow-Origin` exposes more timing detail, and a CORS-approved response can expose `contentType` without it, but neither header grants access by itself. See [cross-origin modules and import maps](cross-origin-and-import-maps.md);
- the failure is a generic network or CORS error, or the response is not HTML. A generic module failure alone is not treated as a MIME rejection.

A `<link rel="modulepreload">` can need the same Resource Timing fallback; see the [error reference](error-reference.md).

Errors that do carry a recognized browser MIME diagnostic, such as the Chrome, Firefox, and Safari messages in the [error reference](error-reference.md), do not need this fallback. For install options that change recovery, see [options and behavior](options.md).

## `sessionStorage` is unavailable or throws

In a sandboxed iframe or a strict privacy mode, reading or writing `sessionStorage` can throw. The installer catches those errors and skips the reload instead of reloading without a guard. The same applies when the deploy transition cannot be stored. If recovery never fires in such an environment, check whether `sessionStorage` access works there before debugging detection. `readDeployTransition()` also returns `null` when storage is unavailable.

## The server really serves `.js` or `.mjs` with the wrong MIME type

A reload only helps when a stale page asked for an old asset and the server answered with the HTML fallback. It cannot fix a server that labels real JavaScript files incorrectly. To tell the two apart, request the failing URL directly and check the response:

- Post-deploy fallback: the missing or stale hashed asset returns the app HTML, while current `.js` and `.mjs` files return a JavaScript MIME type such as `text/javascript`. The fix is a fresh page load, plus the caching and fallback settings in [CDN and server caching](cdn-and-server-caching.md).
- Server misconfiguration: files that exist on the server also come back as `text/html` or another non-JavaScript type. Fix the server or CDN MIME mapping for `.js` and `.mjs` so they are served as JavaScript. Reloading will keep hitting the same response, and the guard will stop after one try.

If a third-party or known-broken script should never trigger recovery, filter it with `shouldReload`. Returning `false` skips that reload and leaves the guard unset, so a later error from your own assets can still recover:

```ts
import { installModuleScriptHtml } from "module-script-html";

installModuleScriptHtml({
  shouldReload(error) {
    if (error instanceof Event && error.target instanceof HTMLScriptElement) {
      return !error.target.src.includes("vendor.example.net/broken.js");
    }
    return true;
  },
});
```

Some diagnostics arrive as a string or an `Error` without a dependable failing URL. Those follow the default recovery path in this example.
