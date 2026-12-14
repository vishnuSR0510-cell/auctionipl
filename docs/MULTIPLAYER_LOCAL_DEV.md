# Multiplayer Mini Auction — local development

Everything here runs on your machine only. No Cloudflare account, login, API token
or deployment is needed. Room data lives in `.wrangler/` (git-ignored).

## Run it

Two terminals:

```bash
npm run dev:worker   # local Worker + Durable Objects on http://127.0.0.1:8787
npm run dev          # site on http://localhost:5173 (proxies /api and WebSockets to the Worker)
```

Open `http://localhost:5173/#/multiplayer`, or use **Play → Multiplayer Mini Auction** in the
site's sidebar.

To act as several participants, use separate browser profiles or private windows. Each browser
profile stores one seat per room in `localStorage`, so two tabs in the same profile share a seat.
If a second tab opens the same seat, it takes over and the first tab offers "Use this tab".

## Fill a room with test participants (development only)

```bash
npm run sim:ten                                  # creates a room, runs 10 participants, checks every rule
SIM_ROOM=K7MPQ2HXRA npm run sim:ten              # fills your browser's room with the remaining seats
SIM_ROOM=K7MPQ2HXRA SIM_HOLD_SECONDS=300 npm run sim:ten   # ...and keeps them online for 5 minutes
SIM_ORIGIN=http://localhost:5173 npm run sim:ten # same, through the Vite proxy
```

In PowerShell, set variables first: `$env:SIM_ROOM='K7MPQ2HXRA'; npm run sim:ten`.

The harness lives in `tools/sim` and `src/multiplayer/tenParticipants.ts`. The app never imports
it, so it is not in the production bundle. Test participants get a " (test)" name suffix when
they fill an existing room.

## Play a whole auction quickly (development only)

Production uses a 20 s clock per player. For local runs, start the Worker with the test-only clock variables
(never set these in production; see [MULTIPLAYER_PRODUCTION.md](MULTIPLAYER_PRODUCTION.md)):

```bash
npx wrangler dev --local --persist-to .wrangler/dev-state --var DEV_LOT_TIMER_MS:600 --var DEV_RESULT_PAUSE_MS:150 --var DEV_RESUME_GRACE_MS:400
SIM_FULL=1 npm run sim:ten   # ten participants play all 282 players: steps 1-20, PASS/FAIL per check (~1 minute)
```

Use a longer `DEV_LOT_TIMER_MS` (for example `12000`) to bid by hand in the browser.

## Rate limits locally

`wrangler dev` simulates the HTTP rate limits from `wrangler.jsonc`, and every local request comes from the same
address: after **10 room creations in a minute** you get "Too many requests" for a minute (60 for joins and room
reads). Automated tests start their Workers with much higher limits, except `worker/test/rateLimit.test.ts`.

## Checks

```bash
npm test                     # all unit + integration tests (starts its own local Worker per file)
npm run typecheck:shared
npm run typecheck:worker
npm run typecheck:multiplayer
npm run build
npm run validate
npm run lint
```

## Windows: run tests from an uppercase `C:\` path

On Windows, Vitest (5.1.2) fails **every** test file before any test runs if it is started from a
working folder whose drive letter is lowercase (`c:\...`). It has nothing to do with the code under
test: the same files pass when started from `C:\...`. The failure looks like this, for all files at once:

```
TypeError: Cannot read properties of undefined (reading 'config')
Error: Vitest failed to find the runner. One of the following is possible: ...
 Test Files  12 failed (12)
      Tests  no tests
   Duration  ...s (environment 9x%, ...)
```

Cause: Vitest's worker then loads its own files through a lowercase `c:` path while the test files
import `vitest` through `C:/`, so Node loads two separate copies and the test file's copy has no runner.

**Workaround (verified):** start the commands from the uppercase path.

- Command Prompt: `cd /d C:\path\to\ipl-2027-auction-hub-main`, then `npm test`. Running `cd` with no
  arguments prints the folder exactly as the shell holds it, so you can check the drive letter.
- PowerShell: `Set-Location C:\path\to\ipl-2027-auction-hub-main`. PowerShell writes the drive letter as `C:` even if
  you type `c:`, so tests started from it are not affected.
- VS Code: open the folder through an uppercase path, for example from a Command Prompt that is in
  `C:\path\to\ipl-2027-auction-hub-main`, run `code .`. If a terminal inside VS Code still shows the failure above,
  run `cd /d C:\path\to\ipl-2027-auction-hub-main` (Command Prompt) or the PowerShell line above in that terminal first.

If every file fails with that message, check the drive letter before debugging any test. Retrying
from the same `c:\` folder fails again; it is not intermittent.

## Reset local data

Stop `npm run dev:worker`, then delete `.wrangler/dev-state`.
