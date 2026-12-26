# Observability: logging reload recovery

When a deploy replaces the hashed chunks a page was loaded with, the first
lazy import can fail and the library reloads the page once to recover. That
reload is silent by default. This guide shows how to log it, so you can
measure how often it happens and confirm the page recovered.

Two hooks are involved:

- `onBeforeReload` — called just before the recovery reload, while the old
  page is still running.
- `readDeployTransition()` — called on the next page load; it reports
  whether this load is the result of a recovery reload.

## Logging the reload

Pass `onBeforeReload` when you install the handler. It receives the error
that triggered recovery, so you can include it in the log event:

```ts
import { installModuleScriptHtml } from 'module-script-html';

installModuleScriptHtml({
  onBeforeReload: (error) => {
    // Fire-and-forget: the page is about to reload, so keep this cheap
    // and do not await anything here.
    navigator.sendBeacon(
      '/telemetry',
      JSON.stringify({
        event: 'module_script_reload',
        message: error instanceof Error ? error.message : String(error),
        path: location.pathname,
      }),
    );
  },
});
```

`navigator.sendBeacon` is a good fit because the request survives the
reload. If your analytics SDK queues events in memory, flush it here too —
anything not sent before the reload is lost.

## Confirming recovery on the next load

On startup, call `readDeployTransition()` and log the result. It returns
`null` for an ordinary load, so only recovery loads produce an event:

```ts
import { readDeployTransition } from 'module-script-html';

const transition = readDeployTransition();
if (transition) {
  navigator.sendBeacon(
    '/telemetry',
    JSON.stringify({
      event: 'module_script_recovered',
      path: location.pathname,
    }),
  );
}
```

Pairing the two events tells you the full story:

| `module_script_reload` | `module_script_recovered` | Meaning |
| --- | --- | --- |
| yes | yes | Recovery worked; the user saw one reload. |
| yes | no | The reload did not recover, or the user left. Investigate. |
| no | yes | The pre-reload beacon was lost; recovery still worked. |

## What not to log

- Do not log full URLs with query strings if they can contain tokens or
  personal data; `location.pathname` is usually enough.
- Do not block the reload on a network request. The hook is synchronous
  and the reload happens immediately after it returns.
- Do not throw from `onBeforeReload`; wrap risky logging code in
  `try`/`catch` so a telemetry failure cannot break recovery.

## Related

- [Error reference](./error-reference.md) — the errors that trigger recovery.
- [Testing](./testing.md) — simulating a stale chunk in tests.
