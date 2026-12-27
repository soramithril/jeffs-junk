# Jeff's Junk Dashboard

## Working agreement

Explain what you will change and ask to confirm the change so we are on the same page.

**Nothing goes to `main` without Jake's word** (Jake, 2026-12-27; replaces the 2026-07-11 "push
without asking" rule). Pushing or merging to `main` is the deploy. Say what will go out, wait for
his yes in this session, then deploy. A yes covers that one deploy, not the next one. Commit and
push your own branch as often as you like: that deploys nothing.

**Never throw away uncommitted changes** (Jake, 2026-12-27). Jake runs several sessions at once, so
changes you didn't make are probably another session's live work. Never run `git reset --hard`,
`git checkout -- <file>`, `git restore`, `git clean`, `git stash` or a forced worktree removal over
them, and never commit them with yours: stage your own files by name, not `git add -A`. If they
block you, work in your own worktree and mention them in your reply. Jake goes through leftovers
with a session when he asks for it.

**Always work on a branch** (Jake, 2026-08-17). He runs several Claude sessions at once, so
every piece of work starts on its own branch off `main`, named for the work
(`dispatch-overhaul`, `bin-fleet-tidy`). Commit and push that branch freely — a branch push
deploys nothing, so it is always safe.

**A branch cannot be checked live.** There is no staging:
GitHub Pages only ever serves `main`, so a branch cannot be checked live. The live
verification in step 4 below happens *after* the merge, not before. Two more things that
follow from parallel sessions: re-read `version.txt` right before bumping (another session
may have shipped since you started — this is how v585 turned out to be v594 mid-session),
and keep a branch's changes inside its own feature file where you can, because `index.html`,
`app.js` and `style.css` are where sessions collide.

**Start every piece of work in sync, in its own worktree.** Jake runs cloud and local sessions side
by side. Cloud sessions clone fresh; the local folder can sit days behind, or on another session's
branch. So locally, unless you are continuing the branch already checked out:
`git fetch origin && git worktree add .claude/worktrees/NAME -b NAME origin/main`, and work there.
Don't switch the branch of the main `jeffs-junk` folder while it has changes in it. Nothing syncs on
its own; GitHub is the only meeting point.

**Leave branches clean.** Once your branch is merged and checked live, remove its worktree
(`git worktree remove`, never `--force`) and delete the branch here (`git branch -d`, never `-D`) and
on GitHub. If git refuses, there is unsaved or unmerged work: leave it and tell Jake. Clean up only
your own branch; older ones get listed for Jake, who decides.

Cloud sessions cannot read Jake's local memory folder — they only get what is checked into
this repo. So anything BOTH kinds of session must follow belongs in this file, not in a
memory note.

**A cloud session pushes the branch; Jake merges** (Jake, 2026-08-21). A cloud session cannot
see the live site at all: the environment's network policy answers 403 to
`soramithril.github.io` for both `curl` and WebFetch, and there is no access to Jake's Chrome.
So it cannot do step 4 — and step 4 is the whole safety net. A cloud session therefore commits,
pushes its branch, and stops with "ready to merge". Jake merges and checks it live, or hands it
to a local session that can.

What a cloud session CAN still prove before handing over, and should: parse every
file it touched, the pre-push tripwire (which parses changed JS in V8), and GitHub's
`parse-check` workflow on the merge commit. Between them the syntax-error-blanks-the-site
failure is covered. What none of them cover is anything visual or behavioural — a modal that
won't open, a layout that lands wrong, a handler that throws on click. That is what the human
at the browser is for.

Docs-only changes are exempt — nothing loads this file, so there is nothing to verify live.
If the environment is ever allowed to reach the site, this rule goes away and the normal
verify-after-push applies everywhere.

Practical: a fresh cloud container does not have `mini-racer`, and `scripts/prepush_check.py`
needs it, so the first push of every session is blocked until
`python3 -m pip install mini-racer`. Install it — never work around the tripwire.

## Code rules

- Don't overengineer — simple beats complex.
- No fallbacks — one correct path, no alternatives.
- One way to do things, not many.
- Clarity over compatibility — clear code beats backward compatibility.
- Throw errors — fail fast when preconditions aren't met.
- No backups — trust the primary mechanism.
- Separation of concerns — each function does one thing.
- Surgical changes only — minimal, focused fixes.
- Evidence-based debugging — add minimal, targeted logging.
- Fix root causes, not symptoms.
- Collaborative — work with the user to find the most efficient solution.

## Project layout

The dashboard is one static site, three files at repo root:

- `index.html` — HTML structure only. References `style.css` and `app.js`.
- `style.css` — all CSS. Includes the `.modal-overlay` / `.modal-overlay.open` pattern that all modals rely on.
- `app.js` — all JavaScript. Big file but flat — grep for function names.
- `motion.min.js` — vendored motion.dev v12.43.0 animation library (140 KB, exposes `window.Motion`). Never edit; replace wholesale to upgrade.
- `app-motion.js` — the motion layer (`window.JJMotion`, v541). Stamp and modal animations run off observers with no call sites; app.js calls the rest behind `window.JJMotion &&` guards so stale-HTML users (and reduced-motion users) keep the pre-motion CSS behavior.
- `qrcode.js` — vendored qrcode-generator 1.4.4 (MIT, 56 KB, exposes `qrcode`). Never edit; replace wholesale to upgrade. Used by `app-review-text.js` (v700) to draw the review-request text as a QR code the office iPhone scans.

Other folders:
- `docs/` — business PDFs.
- `assets/` — includes `intro-bg.mp4` (~8 MB), no longer loaded since v772 (it played behind the old loading card). Don't churn this.

GitHub Pages auto-deploys from `main` branch root. Repo is `soramithril/jeffs-junk`.

## Dev workflow

Live site: **https://soramithril.github.io/jeffs-junk/** — GitHub Pages auto-deploys from `main` in ~30s.

Edit files in your own worktree (see Working agreement). No temp clones, no copying around. Then:

1. **No local test servers** (Jake, 2026-07-25 — replaces the tiered local-check policy of
   2026-07-11). Don't spin up `python -m http.server` or any local preview before pushing.
   Once Jake says yes, deploy, then verify the LIVE site immediately — it deploys in ~25s and that check is now the
   only safety net against a JS syntax error blanking the whole site. Parse every JS file you
   touched before pushing. On Jake's Windows machine `node` is NOT installed (re-checked
   2026-08-23 — `where node` finds nothing); use real V8 through Python instead, which is what
   the pre-push tripwire itself uses:
   `python -c "from py_mini_racer import MiniRacer; import io,json; MiniRacer().eval('new Function('+json.dumps(io.open('app.js',encoding='utf-8').read())+')')"`
   A cloud container usually does have node, so `node --check` is fine there. That catches the killer, but it proves
   nothing about how the page looks, so it never replaces step 4. Never end a deploy without
   step 4, and fix-forward fast if it's broken.
   Note for live checks: screenshots hang in the automation browser on this machine — verify
   via DOM/JS evals instead. A SyntaxError is the killer. (Before v772 the console also
   showed benign AbortErrors from the intro video; the video is gone, so those should stop.)
   `JJStartup` in the console gives the sign-in timings: `home` = dashboard drawn, `rest` =
   clients and price lists in, both in ms after sign-in.
2. **Run `python scripts/bump.py`** (added 2026-12-09). It does steps 2 and 2b for you: reads the
   live version from GitHub, adds one, and writes it to `version.txt`, `APP_VERSION`, and the `?v=`
   of every changed file on every page that loads it. Safe to run again after more edits or
   after `main` has moved. What it is doing, and what the tripwire still checks:

   If you changed `app.js`, bump THREE things to the same number, in lockstep:
   - `<script src="app.js?v=N">` in `index.html` (near the bottom)
   - `var APP_VERSION = 'N';` near the top of `app.js`
   - the contents of `version.txt` at repo root
   Without this, users will hit cached JS and not see the fix, and the auto-update banner will misfire.
2b. Every other file the site loads has its OWN separate `?v=` cache-buster — 34 of them in `index.html` alone. If you edit a file, bump its `?v=` to this deploy's N. These are SEPARATE from `app.js`'s `?v`. Forget one and browsers keep serving the old cached file: new markup renders against stale CSS/JS, so the page looks broken even though the pushed file is correct. (Whenever `version.txt` changes, also bump `APP_VERSION` in lockstep — otherwise the auto-update banner misfires forever.)

   **There are four HTML entry points, and each carries its own numbers for the same files**: `index.html`, `inventory.html` (Darrin's back-shop kiosk), `jeff.html` and `office-tv.html`. Bumping one does nothing for the others. This is not hypothetical — `inventory.html` asked for `app-jwg-scheduler.js?v=562` from 2026-08-17 while `index.html` moved on to 609, so the kiosk served a stale scheduler for eleven days. The pre-push tripwire now checks all four (it only read `index.html` before), so it will stop you — but check the page you actually changed.
3. Commit your own files and push your branch. **Get Jake's yes**, then merge to `main` and push it.
   GitHub Pages deploys in ~30s.
4. After every deploy, verify live (always — it's nearly free):
   - `curl -s https://soramithril.github.io/jeffs-junk/index.html | grep -ao 'app.js?v=[0-9]*'` — should show the new version (use `-a` because index.html trips ripgrep's binary heuristic). Poll a few times; the deploy takes ~25s.
   - Load the live site in a browser: confirm `APP_VERSION` matches and the console has no errors.

## Auto-update banner

`app.js` polls `version.txt` every 5 minutes (with `cache: 'no-store'` to bypass browser caching). When the fetched version differs from `APP_VERSION`, a **full-page blocking overlay** appears (dark blurred backdrop, "Update now" card, no dismiss — clicking anywhere reloads). Users are forced to refresh before continuing; Jake wants it this way (re-confirmed 2026-08-10). This works around GitHub Pages' fixed cache headers — users on stale HTML still get the takeover once their cached HTML expires and they pick up the polling code.

## Startup in two waves (gotcha, v772)

There is no loading screen. Sign-in shows the dashboard at once with grey skeletons, and
`loadAllFromSupabase()` fills it in two waves: wave 1 is what the home screen shows (fetched
together), wave 2 is everything else (all clients, price lists, email templates, quote
emails) in the background. Until wave 2 is in (`_startupDone`):
- every page but the dashboard waits in the `render` wrapper (the `render = function` near
  `loadJobsPage`, which is what every caller reaches) under a shimmer, then draws;
- pop-ups that read `clients`, `competitors`, `ourPricesV2`, `emailPresets`,
  `referralSources` or `quoteCorrespondence` start with
  `if(!_afterStartup(fnName, arguments)) return;`, which opens them once the data is in.

A new pop-up or startup task that reads wave-2 data needs that same guard. The dashboard
itself must only read wave-1 data.

## Modal pattern (gotcha)

All modals use the `.modal-overlay` / `.modal-overlay.open` pattern. To open a modal, use `element.classList.add('open')` — never `element.style.display = 'flex'`. The base CSS sets `opacity:0; pointer-events:none`, and only the `.open` class flips them. Inline `style.display` toggling will produce an invisible-but-present modal that traps any awaiting promise.

Also: don't put `style="display:none"` inline on the modal element in HTML. It overrides the class-based display and breaks the same way.

## MyGeotab is visual-only

- MyGeotab never writes to job data. The `geofence-events` edge function (pg_cron, every
  15 min on weekdays) only INSERTs `geofence_notifications` rows when a truck enters or
  leaves a bin zone; the Live Jobs page renders those as visual cues. It was made fully
  visual-only 2026-07-02 per Jake (before that, zone-enter auto-set `bin_instatus`).
  Don't give it write access to `jobs` without asking.

## Edge functions and scheduled jobs

`supabase/functions/` must match what is deployed. On 2026-09-06 four functions were moved to
the `SB_SECRET_KEY` secret (legacy JWT keys are now disabled) but the change was never
committed, so redeploying from the repo would have broken them; synced 2026-10-08. Before
deploying a function, compare it with the deployed source (`get_edge_function`) and keep the
repo copy current after any deploy. The office TV briefing (GitHub `daily-briefing` workflow)
is started by the pg_cron job `daily-briefing-trigger`, which needs the vault secret
`github_briefing_token` — see `supabase/migrations/20261008_daily_briefing_from_pg_cron.sql`.

## Database

Supabase. The main tables are `jobs`, `bin_items`, `clients`, `vehicles`, `job_changes`.

**IDs (post-collision-disaster rules, 2026-07-24/25):** job numbers come from ONE shared
sequence via the `next_job_id` RPC for every service (Extra Jobs keeps its own LAND- sequence);
client numbers come from the `next_client_cid` RPC. Never hand-mint IDs, never compute
"max + 1", and never add a per-service sequence again — overlapping counters plus
upsert-on-save silently destroyed 88 jobs between April and July 2026 (all restored as jobs
39546–39633 from the `job_changes` log). Brand-new records INSERT (fail loudly on a duplicate);
upsert is only for updating records that already exist. `saveJob` also self-heals: quiet
retries on connection blips, fresh number on a taken one (v454).

**Never update every job in one go** (2026-12-18). `jobs` has per-row triggers: a
geofence-sync HTTP call (`trg_geofence_job_update`, now only when job_id, service, status,
date, address, city, bin_dropoff or bin_pickup change) and the `job_changes` log. On
2026-12-18 a migration did `add column ... default 'customer'` and then
`update jobs set ... = null where service <> 'Material Delivery'`, rewriting all 21,863
jobs: 21,807 geofence-sync calls in an hour (normally ~15) and the database went 64 -> 108 MB.
To add a column with a default, add it WITHOUT the default, then
`alter column ... set default ...`: existing rows stay null and nothing is rewritten. If a
backfill really must touch many jobs, say so to Jake first and limit it to the rows that need
it.
