---
name: run-headless-templates
description: Build, run, and drive the headless-templates site (Wix Bookings template, Next.js). Use when asked to start or run the site, take a screenshot of a page, click through booking, plans or login, run its e2e tests, or check that a change works in the real app.
---

A Next.js 13 booking site whose data all comes from `www.wixapis.com`. It runs
here against a local mock of that API, so it needs no Wix account and no
network. `server.sh` starts the mock and `next dev`; `driver.mjs` drives the
pages in headless Chromium from commands on stdin.

Run everything from the repository root.

## Setup

Node 22, `openssl` and a Chromium at `/opt/pw-browsers/chromium` (set
`CHROMIUM=/path/to/chrome` if yours is elsewhere). Yarn is vendored in the repo:

```bash
node .yarn/releases/yarn-3.3.0.cjs install --immutable
```

`Cannot apply hunk` for the TypeScript patch is a harmless warning.

## Run (agent path)

```bash
S=.claude/skills/run-headless-templates
$S/server.sh start                       # ready in about 10 seconds
node $S/driver.mjs < $S/booking.txt      # home -> services -> calendar -> checkout
node $S/driver.mjs < $S/member.txt       # login, account pages, logout, plans
$S/server.sh stop
```

Both scripts must end in `no page errors` with exit code 0. Screenshots land in
`/tmp/shots/`; open them. For your own check, pipe commands in:

```bash
node .claude/skills/run-headless-templates/driver.mjs <<'CMDS'
viewport 390x844
nav /plans
wait id:plan-list.container
ss plans-mobile
check
CMDS
```

| command | what it does |
|---|---|
| `nav /path` | open a page |
| `wait SEL`, `click SEL`, `text SEL` | wait for, click, or print the first match |
| `ss name` | screenshot the viewport to `/tmp/shots/name.png` |
| `eval JS`, `url`, `viewport WxH` | evaluate in the page, print the URL, resize |
| `check` | fail if a page threw or a request got a 4xx/5xx |

`SEL` is a Playwright selector, or `id:` plus a test id from `app/utils/test-ids.ts`.

Logs are `next.log` and `mock.log` in `/tmp/run-headless-templates/`. The mock
logs every request and its body. Change what the site shows by editing the
`services`, `plans` and `member` data in `mock-wix.mjs`, then run `start` again.

## Test

With the servers started:

```bash
npx playwright test -c .claude/skills/run-headless-templates/playwright.config.ts --ignore-snapshots --workers 3
```

12 tests pass. `--ignore-snapshots` skips the image comparisons, whose baselines
were taken against a real Wix site. `npx tsc --noEmit -p .` and `npx next lint`
pass too (lint prints warnings).

Production build, with the servers stopped because it shares `.next` with them:

```bash
NEXT_PUBLIC_WIX_CLIENT_ID=mock-client-id npx next build
```

## Gotchas

- **The mock proves the site's code, not your Wix setup.** Real services, prices,
  redirect URIs and checkout need a real client ID in `.env.local`, `npx next dev`,
  and access to `www.wixapis.com`. `server.sh` always uses the mock.
- **Without a client ID every page is a 500**, not the "Page not available"
  message in `app/layout.tsx`: `middleware.ts` uses the null client first.
- **A new Wix API call shows up as `UNHANDLED` in `mock.log`** and gets a 501.
  Add a route for it in `mock-wix.mjs`. Cancelling a booking or a plan is not
  mocked. `safeCall` hides such failures: the page renders as if it had no data.
- **Mocking `fetch` does not reach the middleware**, which has its own in the edge
  sandbox. `redirect-wix.cjs` patches `tls.connect` instead. The browser is
  redirected separately, by `--host-resolver-rules`.
- **The calendar opens on today**, which can have no slots. Click a
  `.day_with_slot` first, as `booking.txt` does. 11:00 is always full in the mock.
- **Remote photos are grey boxes and the hero video is missing.** The driver
  stubs every other host.

## Troubleshooting

- **`Cannot read properties of null (reading 'auth')`** from `middleware.ts`:
  `NEXT_PUBLIC_WIX_CLIENT_ID` is not set. Start with `server.sh`.
- **`ENOTFOUND static.wixstatic.com` in `next.log`**: footer icons during the
  e2e tests, which do not stub images. Harmless.
- **`port 3000 is already in use`**: stop that process, or set `PORT`.
