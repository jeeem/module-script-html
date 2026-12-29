# Getting started

## Install in your app

```sh
npm install module-script-html
```

Put this import at the top of your app's client entry file. That is all the setup needed:

```ts
import "module-script-html/install"
```

For Vite, Webpack, plain ESM, and custom `storageKey` examples, see [framework recipes](framework-recipes.md). For install options and the once-per-deploy guard, see [options and behavior](options.md).

## Try the demo

The demo imports the TypeScript sources under `src/` directly, so you do not need a root build first. From a clone of this repository:

```bash
cd demo
npm install
npm run dev
```

Open the local page Vite prints. Click "Simulate MIME error" once: the page reloads and the line shows `Reload flag:` plus a value. Click the button again and confirm the page does not reload.

To follow the recovery code next, read `src/install.ts` at the repo root.
