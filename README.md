# module-script-html

Reloads a browser tab once when a module script is served as HTML, plain text, or another unexpected MIME type after a deploy.

This is the error it recovers from: `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html"`.

Firefox reports `Loading module from ... was blocked because of a disallowed MIME type ("text/html")`. Safari reports `'text/html' is not a valid JavaScript MIME type`.

The code lives in the frontend bundle only. It is not a backend. There is no account and no database.

## Install

```sh
npm install module-script-html
```

```ts
import "module-script-html/install"
```

Put that import at the top of your app's client entry file. That is all the setup needed.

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

Issues and pull requests: https://github.com/jeeem/module-script-html. See [CONTRIBUTING.md](https://github.com/jeeem/module-script-html/blob/main/CONTRIBUTING.md) and [AGENTS.md](https://github.com/jeeem/module-script-html/blob/main/AGENTS.md).

If you find this package useful, please star the repo on GitHub.
