# Getting started

## Quick demo

From a clone of this repository:

```bash
cd demo
npm install
npm run dev
```

Click "Simulate MIME error". The page reloads once.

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

## Install in your app

```sh
npm install module-script-html
```

```ts
import "module-script-html/install"
```

For Vite, Webpack, plain ESM, and custom `storageKey` examples, see [framework recipes](framework-recipes.md). For install options and the once-per-deploy guard, see [options and behavior](options.md).
