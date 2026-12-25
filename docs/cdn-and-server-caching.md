# CDN and server caching

After a deploy, an open tab can still ask for an old JavaScript module whose hashed filename no longer exists. If the server or CDN answers that request with `index.html` instead of JavaScript, the browser rejects the module because the response is `text/html`. This page explains why that happens and how to fix the headers.

## What the browser reports

- Chrome: `Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".`
- Firefox: `Loading module from ... was blocked because of a disallowed MIME type ("text/html")`
- Safari: `'text/html' is not a valid JavaScript MIME type`

## Why stale module requests get HTML

A deploy replaces the hashed JavaScript files and publishes a new `index.html`. A browser tab that still has the previous HTML shell, or an old service worker cache, tries to load a module name like `/assets/app-3f2c9a1b.js` that no longer exists.

Static hosts and CDNs are often configured to send unknown paths to the SPA shell:

- Nginx uses `try_files $uri /index.html`, so any missing file falls back to `index.html`.
- Cloudflare Pages, Netlify, Vercel, and CDN rules often rewrite `/*` to `/index.html` so client-side routes work on refresh.
- CloudFront custom error responses often map `403` or `404` responses to `/index.html` with a `200` status.
- A cache can keep an old `index.html` that points at removed module names, or cache an HTML fallback response for an asset URL.

The fallback returns `200 OK` with `Content-Type: text/html`. The browser expects a JavaScript module, so the rewritten HTML shell fails the module MIME check instead of showing the missing file as a normal 404.

## Fix the cache headers

Serve each file type with the right cache policy and keep missing assets out of the HTML fallback:

- `index.html`: `Cache-Control: no-cache` so the browser revalidates the HTML shell on every load and picks up new asset names after a deploy.
- Hashed JS modules: `Cache-Control: public, max-age=31536000, immutable` so the browser can cache them for a year because the filename changes when the contents change.
- Missing hashed asset URLs: return `404`, not the HTML shell. Keep `/assets/*` out of SPA rewrites and CloudFront custom error mappings.

Also make sure JavaScript files are served with a JavaScript MIME type such as `text/javascript` or `application/javascript`.

## How module-script-html helps

`module-script-html` is a client-side safety net. It listens for `error` and `unhandledrejection`, recognizes the MIME error when a module receives HTML, and reloads the page once per tab using the `sessionStorage` key `module-script-html:once`.

It does not replace correct server and CDN headers. One reload only covers a tab one deploy behind, so fix the caching rules and 404 behavior at the server or CDN as well. See the [browser module MIME error reference](./error-reference.md) for the detected messages and fallback behavior.

## Server and CDN examples

Replace `/assets/` with your build tool's hashed asset directory. Only apply the immutable header to files whose names actually contain a content hash.

### Nginx

```nginx
location = /index.html {
  add_header Cache-Control "no-cache";
}

location /assets/ {
  try_files $uri =404;
  add_header Cache-Control "public, max-age=31536000, immutable";
}

location / {
  try_files $uri $uri/ /index.html;
}
```

### Cloudflare

```text
# Cloudflare Pages _headers
/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

Keep `/assets/*` out of any `_redirects` or Worker SPA fallback to `/index.html`. When Cloudflare CDN sits in front of another origin, use a Cache Rule that bypasses or revalidates `/index.html` and caches `/assets/*` at the edge and in browsers for a year.

### CloudFront

```js
// CloudFront Function (viewer response)
function handler(event) {
  var request = event.request;
  var response = event.response;
  if (request.uri === "/" || request.uri === "/index.html") {
    response.headers["cache-control"] = { value: "no-cache" };
  } else if (request.uri.indexOf("/assets/") === 0) {
    response.headers["cache-control"] = {
      value: "public, max-age=31536000, immutable"
    };
  }
  return response;
}
```

Do not add a Custom Error Response that maps `403` or `404` under `/assets/*` to `/index.html` with a `200` status.

### Vercel

```json
{
  "rewrites": [
    { "source": "/((?!assets/).*)", "destination": "/index.html" }
  ],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/index.html",
      "headers": [{ "key": "Cache-Control", "value": "no-cache" }]
    }
  ]
}
```

### Netlify

```text
# _headers
/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

```text
# _redirects (first match wins)
/assets/*  /404.html  404
/*         /index.html  200
```

## Related

- [Browser module MIME error reference](./error-reference.md)
- [Framework recipes](./framework-recipes.md)
