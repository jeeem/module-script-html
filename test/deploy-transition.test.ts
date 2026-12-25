import assert from "node:assert/strict";
import { test } from "node:test";

const deployKey = "module-script-html:deploy";

async function withWindow(
  sessionStorage: unknown,
  run: () => void,
): Promise<void> {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { sessionStorage },
  });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

test("reads valid deploy transitions", async () => {
  const { readDeployTransition } = await import("../dist/deploy.js");
  await withWindow(
    { getItem: (key: string) => (key === deployKey ? '{"previous":"a","next":null}' : null) },
    () => assert.deepEqual(readDeployTransition(), { previous: "a", next: null }),
  );
});

test("returns null for missing, corrupt, and wrong-shaped records", async () => {
  const { readDeployTransition } = await import("../dist/deploy.js");
  for (const raw of [null, "not json", "null", "42", "{}", '{"previous":"a"}', '{"previous":1,"next":"b"}']) {
    await withWindow({ getItem: () => raw }, () => assert.equal(readDeployTransition(), null));
  }
});

test("returns null when sessionStorage is missing or throws", async () => {
  const { readDeployTransition } = await import("../dist/deploy.js");
  await withWindow(undefined, () => assert.equal(readDeployTransition(), null));
  await withWindow({ getItem: () => { throw new Error("blocked"); } }, () => assert.equal(readDeployTransition(), null));
});

test("returns null during SSR", async () => {
  const { readDeployTransition } = await import("../dist/deploy.js");
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Reflect.deleteProperty(globalThis, "window");
  try {
    assert.equal(readDeployTransition(), null);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
  }
});
