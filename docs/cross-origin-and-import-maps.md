# Cross-origin modules and import maps

An import map resolves module specifiers in `import` and `import()` to URLs. Put the map before the modules that use it, and install `module-script-html` before loading the modules you want it to watch. A module script's `src` must be a URL. An import map does not rewrite it.

For example, `/bootstrap.js` can install the listener before importing an app whose dependencies include `charts`:

```html
<script type="importmap">
  {
    "imports": {
      "charts": "https://vendor.example.net/charts/index.js"
    }
  }
</script>
<script type="module" src="/bootstrap.js"></script>
```

The library handles recognized MIME diagnostics from browser errors and unhandled promise rejections. `isModuleScriptHtml(error)` can also classify those diagnostics in your own error handler. Import map parsing errors and unresolved specifiers are separate from module MIME errors. A failed dependency can be reported against its importing script, so a plain event may only identify the entry module.

## CDN response headers

A plain `error` event on an external `<script type="module">` has no MIME message. The listener looks up the latest resource timing entry for the script's `src`. The fallback runs only when that entry has `initiatorType` set to `script` and reports `text/html` in `contentType`. Generic network or CORS failures, a missing timing entry and browsers without `contentType` support leave the fallback inactive.

For an app at `https://app.example.com`, an asset CDN can return these headers on the JavaScript response:

```http
Content-Type: text/javascript; charset=utf-8
Access-Control-Allow-Origin: https://app.example.com
Timing-Allow-Origin: https://app.example.com
```

`Access-Control-Allow-Origin` allows the browser to load the cross-origin module and lets an allowed response expose its MIME type. `Timing-Allow-Origin` exposes additional timing details. A browser can expose `contentType` for a CORS-approved response without `Timing-Allow-Origin`, so check the actual entry when debugging. `Timing-Allow-Origin` alone cannot grant CORS access or restore the MIME type for a CORS failure. Set the applicable headers on any CDN fallback response too, and serve JavaScript with a JavaScript MIME type. See [Resource Timing](https://www.w3.org/TR/resource-timing/#sec-cross-origin-resources) and the [browser error reference](error-reference.md).

## Skip reload for an optional third-party script

Use `shouldReload` to ignore errors that identify a third-party script element. This example keeps recovery enabled for the app's same-origin assets and for first-party assets on its own CDN:

```ts
import { installModuleScriptHtml, type InstallOptions } from "module-script-html";

const thirdPartyOrigin = "https://vendor.example.net";
const options: InstallOptions = {
  shouldReload(error) {
    if (error instanceof Event && error.target instanceof HTMLScriptElement) {
      return new URL(error.target.src, document.baseURI).origin !== thirdPartyOrigin;
    }
    return true;
  },
};

installModuleScriptHtml(options);
await import("/app.js");
```

Returning `false` leaves the one-reload guard available for a later app error. Some diagnostics arrive as a string or `Error` without a dependable failing URL. This example lets those follow the default recovery path. For an optional third-party `import()`, catch its rejection at the call site and handle the unavailable feature there.
