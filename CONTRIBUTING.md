# Contributing

Thanks for helping improve module-script-html. Issues and pull requests are welcome at https://github.com/jeeem/module-script-html.

## Contributor Rules

1. **No paid bounties or paid-work solicitations.** This is an unpaid open-source repository; comments asking for payment to work on issues will be hidden or closed as spam.
2. **No /assign reservations.** Do not wait for assignment; the first clean, well-tested pull request that solves the issue wins.
3. **Local verification required.** Before opening a pull request, run `npm test`, `npm run build`, and `npm run smoke:pack` locally and confirm they pass. Unverified or drive-by pull requests will be closed.

## Pick an issue

Browse open good first issues: https://github.com/jeeem/module-script-html/issues

Prefer an unassigned issue so work does not overlap. You do not need to wait for assignment; open a PR when your change is ready.

## Local setup

```bash
npm install
npm test
npm run build
npm run smoke:pack
```

Run that full local check before you open a PR.

## Guidelines

1. Keep the one-reload behavior.
2. Do not add a backend.
3. Do not add telemetry.
4. Keep changes small and focused.
5. A pull request should say what changed and how it was tested.
6. Keep `README.md` short: what the package does, the main searchable error, the quickest install and start, and links into `docs/`. Put options, behavior, and reference material in topic-specific files under `docs/`. Prefer updating an existing docs file over duplicating the same material.

Coding agents follow the same rules. See [AGENTS.md](AGENTS.md).

If you find this package useful, please star the repo on GitHub.
