import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const dist = new URL("../dist/", import.meta.url);
const modules = new Map(readdirSync(dist).filter((name) => name.endsWith(".js"))
  .map((name) => [`/dist/${name}`, readFileSync(new URL(name, dist))]));

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

for (const persistent of [false, true]) {
  test(persistent ? "persistent HTML does not cause a second reload" : "the module runs after one reload", async (t) => {
    let documents = 0;
    const assetTypes = [];
    const server = createServer((req, res) => {
      res.setHeader("Cache-Control", "no-store");
      if (req.url === "/") {
        documents++;
        // Bound a guard regression instead of letting Chromium reload indefinitely.
        const body = documents > 2 ? '<html data-result="unexpected-reload">' : `<!doctype html>
<html data-visit="${documents}">
<script type="module">
  import "/dist/install-entry.js";
  const script = document.createElement("script");
  script.type = "module";
  script.src = "/assets/app.js";
  script.onerror = () => { document.documentElement.dataset.result = "failed"; };
  document.head.append(script);
</script></html>`;
        res.writeHead(200, { "Content-Type": "text/html" }).end(body);
      } else if (req.url === "/assets/app.js") {
        const stale = persistent || assetTypes.length === 0;
        const type = stale ? "text/html" : "text/javascript";
        assetTypes.push(type);
        res.writeHead(200, { "Content-Type": type }).end(stale
          ? "<!doctype html><title>Fallback</title>"
          : 'document.documentElement.dataset.result = "executed";');
      } else if (modules.has(req.url)) {
        res.writeHead(200, { "Content-Type": "text/javascript" }).end(modules.get(req.url));
      } else {
        res.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const page = await browser.newPage();
    t.after(() => page.close());

    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "commit" });
    // Observe the actual module execution/error on the reloaded document, not just the outgoing request.
    await page.waitForFunction(() => {
      const { visit, result } = document.documentElement.dataset;
      return (visit === "2" && result) || result === "unexpected-reload";
    }, undefined, { timeout: 5000 });
    await page.waitForLoadState("networkidle", { timeout: 5000 });
    const result = await page.evaluate(() => ({
      outcome: document.documentElement.dataset.result,
      navigation: performance.getEntriesByType("navigation")[0].type,
      once: sessionStorage.getItem("module-script-html:once"),
      url: sessionStorage.getItem("module-script-html:failed-url"),
    }));
    assert.deepEqual(result, {
      outcome: persistent ? "failed" : "executed",
      navigation: "reload",
      once: "1",
      url: new URL("/assets/app.js", page.url()).href,
    });
    assert.equal(documents, 2);
    assert.deepEqual(assetTypes, ["text/html", persistent ? "text/html" : "text/javascript"]);
  });
}

for (const mode of ["static", "dynamic"]) {
  for (const persistent of [false, true]) {
    const label = mode === "static"
      ? "a static modulepreload link"
      : "a modulepreload link created by a module script";
    test(`${label} served as HTML reloads ${persistent ? "only once" : "once and then succeeds"}`, async (t) => {
      let documents = 0;
      const assetTypes = [];
      const preload = mode === "static"
        ? '<link rel="modulepreload" href="/assets/app.js">'
        : `<script type="module">
  const link = document.createElement("link");
  link.rel = "modulepreload";
  link.href = "/assets/app.js";
  document.head.append(link);
</script>`;
      const server = createServer((req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (req.url === "/") {
          documents++;
          const body = documents > 2 ? '<html data-result="unexpected-reload">' : `<!doctype html>
<html data-visit="${documents}">
${preload}
<script type="module" src="/dist/install-entry.js"></script>
</html>`;
          res.writeHead(200, { "Content-Type": "text/html" }).end(body);
        } else if (req.url === "/assets/app.js") {
          const stale = persistent || documents <= 1;
          const type = stale ? "text/html" : "text/javascript";
          assetTypes.push(type);
          // Delay the preload response so a static link error is not dispatched
          // before the deferred module script installs the listener.
          setTimeout(() => {
            res.writeHead(200, { "Content-Type": type }).end(stale
              ? "<!doctype html><title>Fallback</title>"
              : "export {}");
          }, 250);
        } else if (modules.has(req.url)) {
          res.writeHead(200, { "Content-Type": "text/javascript" }).end(modules.get(req.url));
        } else {
          res.writeHead(404).end();
        }
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => new Promise((resolve) => server.close(resolve)));
      const page = await browser.newPage();
      t.after(() => page.close());

      await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "commit" });
      await page.waitForFunction(() => {
        const { visit, result } = document.documentElement.dataset;
        return visit === "2" || result === "unexpected-reload";
      }, undefined, { timeout: 5000 });
      await page.waitForLoadState("networkidle", { timeout: 5000 });
      await page.waitForTimeout(400);
      const result = await page.evaluate(() => ({
        visit: document.documentElement.dataset.visit,
        unexpected: document.documentElement.dataset.result ?? null,
        navigation: performance.getEntriesByType("navigation")[0].type,
        once: sessionStorage.getItem("module-script-html:once"),
        initiator: performance.getEntriesByType("resource")
          .filter((entry) => entry.name.includes("/assets/app.js"))
          .map((entry) => entry.initiatorType),
      }));
      assert.equal(documents, 2);
      assert.deepEqual(result, {
        visit: "2",
        unexpected: null,
        navigation: "reload",
        once: "1",
        initiator: [mode === "static" ? "other" : "script"],
      });
      assert.deepEqual(assetTypes, ["text/html", persistent ? "text/html" : "text/javascript"]);
    });
  }
}
