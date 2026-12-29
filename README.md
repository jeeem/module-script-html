# module-script-html

After a deploy, a browser tab can reload once if the browser rejects a module script served as HTML, plain text or another unexpected MIME type.

People already search for this: `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"`.

Firefox reports `Loading module from ... was blocked because of a disallowed MIME type ("text/html")`. Safari reports `'text/html' is not a valid JavaScript MIME type`.

The code lives in the frontend bundle only. It is not a backend. There is no account and no database.

## Install

```sh
npm install module-script-html
```

```ts
import "module-script-html/install"
```

## Start

```bash
cd demo
npm install
npm run dev
```

Click "Simulate MIME error". The page reloads once.

## Docs

- [Getting started](https://github.com/jeeem/module-script-html/blob/main/docs/getting-started.md)
- [Options and behavior](https://github.com/jeeem/module-script-html/blob/main/docs/options.md)
- [Browser module MIME error reference](https://github.com/jeeem/module-script-html/blob/main/docs/error-reference.md)
- [Framework recipes](https://github.com/jeeem/module-script-html/blob/main/docs/framework-recipes.md)
- [CDN and server caching](https://github.com/jeeem/module-script-html/blob/main/docs/cdn-and-server-caching.md)
- [Cross-origin modules and import maps](https://github.com/jeeem/module-script-html/blob/main/docs/cross-origin-and-import-maps.md)
- [Service Worker and Workbox](https://github.com/jeeem/module-script-html/blob/main/docs/service-worker.md)
- [Troubleshooting](https://github.com/jeeem/module-script-html/blob/main/docs/troubleshooting.md)
- [Testing](https://github.com/jeeem/module-script-html/blob/main/docs/testing.md)

## Related package

For dynamic import and chunk fetch failures after a deploy, see [chunk-reload](https://github.com/jeeem/chunk-reload).

## Contributing

Issues and pull requests are welcome at https://github.com/jeeem/module-script-html.

Pick an open good first issue: https://github.com/jeeem/module-script-html/issues

Keep the README short. Put options, behavior, and reference material in `docs/`. See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

If you find this package useful, please star the repo on GitHub.
