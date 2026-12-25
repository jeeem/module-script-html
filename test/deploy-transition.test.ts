import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readDeployTransition } from "module-script-html";

function stubGlobal(t: TestContext, name: string, descriptor: PropertyDescriptor) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, ...descriptor });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test("reads both deploy IDs without consuming the record", (t) => {
  stubGlobal(t, "window", { value: {} });
  const key = "module-script-html:deploy";
  const store = new Map<string, string>();
  stubGlobal(t, "sessionStorage", {
    value: {
      getItem: (name: string) => store.get(name) ?? null,
      removeItem: (name: string) => store.delete(name),
      setItem: (name: string, value: string) => store.set(name, value),
    },
  });

  assert.equal(readDeployTransition(), null);
  for (const record of [
    { previous: "v1", next: "v2" },
    { previous: null, next: "v1" },
    { previous: "v1", next: null },
    { previous: null, next: null },
  ]) {
    const raw = JSON.stringify(record);
    store.set(key, raw);
    assert.deepEqual(readDeployTransition(), record);
    assert.equal(store.get(key), raw);
  }
});

test("rejects corrupt, incomplete and incorrectly typed records", (t) => {
  stubGlobal(t, "window", { value: {} });
  let raw = "";
  stubGlobal(t, "sessionStorage", { value: { getItem: () => raw } });
  for (raw of [
    "{", "null", "42", "[]", '{"previous":"v1"}', '{"next":"v2"}',
    '{"previous":false,"next":null}', '{"previous":null,"next":42}',
  ]) {
    assert.equal(readDeployTransition(), null, raw);
  }
});

test("returns null when storage is missing or blocked", (t) => {
  stubGlobal(t, "window", { value: {} });
  stubGlobal(t, "sessionStorage", { value: undefined });
  assert.equal(readDeployTransition(), null);

  const blocked = () => { throw new Error("storage blocked"); };
  Object.defineProperty(globalThis, "sessionStorage", { value: { getItem: blocked } });
  assert.equal(readDeployTransition(), null);
  Object.defineProperty(globalThis, "sessionStorage", { get: blocked });
  assert.equal(readDeployTransition(), null);
});

test("ignores storage during server rendering", (t) => {
  stubGlobal(t, "window", { value: undefined });
  stubGlobal(t, "sessionStorage", {
    value: { getItem: () => '{"previous":"v1","next":"v2"}' },
  });
  assert.equal(readDeployTransition(), null);
});
