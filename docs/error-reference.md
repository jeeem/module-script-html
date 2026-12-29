# Browser module MIME error reference

After a deployment, an older page can request a JavaScript module that is no longer available and receive an HTML page instead. The following diagnostics are recognized by [`isModuleScriptHtml`](../src/detect.ts). These examples come from the [detector tests](../test/detect.test.ts); actual browser messages can include additional text or a different URL.

| Browser | Example diagnostic |
| --- | --- |
| Chrome / Chromium (JavaScript or Wasm) | `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".` |
| Chrome / Chromium (JavaScript) | `Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".` |
| Firefox | `Loading module from "https://cdn.example.net/chunk.js" was blocked because of a disallowed MIME type ("text/html").` |
| Safari | `'text/html' is not a valid JavaScript MIME type.` |

The Firefox diagnostic also matches with typographic quotation marks. The detector recognizes the stable diagnostic wording rather than requiring the entire message to be identical. It can also recognize other rejected types, such as `text/plain` and `application/octet-stream`, and an explicitly empty MIME type in the expected rejection wording. The detector can inspect a string, an error message, or a nested error cause.

## What is not a match?

A generic network error, `Importing a module script failed`, or `Loading chunk 1 failed.` does not identify a MIME rejection. An isolated MIME type such as `text/html` is not enough without the diagnostic wording in the same message. For other reported MIME types, the detector checks the rejection wording and excludes recognized JavaScript and Wasm types rather than treating every MIME mention as a reason to reload.

These are heuristics for recovery, not proof that a deployment is stale.

## Resource errors without a message

An external `<script type="module">` can emit a resource error without a diagnostic message. These errors do not bubble, so [the installer](../src/install.ts) listens in the capture phase and looks for the latest resource timing entry for that script's URL.

If the entry identifies a script request and its `PerformanceResourceTiming.contentType` reports `text/html` (case and parameters are ignored), the installer can recover without a message. If the browser does not expose a matching entry or its content type, or the type is not HTML, the fallback does not infer a MIME rejection. It makes no additional network request.

## `modulepreload` link errors

A `<link rel="modulepreload">` can fail the same way when a preloaded module is served as HTML. If the link emits an error without a message, the listener checks the latest Resource Timing entry for the link's `href` and reloads only if that entry reports `text/html`. The entry's `initiatorType` is not required to be `link`, because Chromium reports modulepreload requests as `other` or `script`. Other links, such as `rel="stylesheet"` or `rel="preload"`, are ignored.

A recognized error can trigger recovery only when the installer's once-per-deploy reload guard permits it. See [options and behavior](options.md) for the guard and install options.
