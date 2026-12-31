# TTCG Covenant Scripture — Next.js app

The 2027 covenant-scripture selection app for The Transfiguration City Of God
Church, rebuilt as a single Next.js (App Router) deployment with a SQLite data
layer. UI and API live in the same project, so Vercel needs one project and one
deploy — there is no separate Express/Render backend any more.

The pool is 50 positive prophetic scriptures (King James text) that a member
can carry as their anchor for the year — promises, blessings and pronouncements,
not teaching texts. Each one is tagged with the stream of the 2027 teaching
calendar it belongs to, so a visitor's covenant sits inside what the church is
preaching this year without the pool being a verse-per-sermon map.

## Layout

```
web/
  app/                       routes + route handlers (the API)
    api/covenants/route.ts         GET  pool + selection stats
    api/covenants/claim/route.ts   POST claim / re-roll / accept
    api/covenants/release/route.ts POST release this visitor's claim
    api/stats/route.ts             GET  lightweight counters
    api/health/route.ts            GET  dependency-free healthcheck
  components/                UI (covenant-flow.tsx is the client flow)
  lib/                       db.ts (libSQL), session.ts (visitor cookie),
                             covenant-seed.json (50 KJV prophetic anchors,
                             tagged by 2027 teaching stream),
                             pool-version.json (pool revision)
  public/                    logo, wallpapers, lottie animation, favicons
  scripts/db.mjs             seed / info / reset helpers
```

## Running locally

```bash
cd web
npm install
npm run dev            # http://localhost:3000
```

With no environment variables the app creates and seeds a local SQLite file at
`web/data/covenants.db`. Useful helpers:

```bash
npm run db:info        # row counts, series breakdown, pool version, holders
npm run db:seed        # sync the pool without touching existing selections
npm run db:reset       # clear every selection and re-sync the 50 scriptures
npm run typecheck      # tsc --noEmit
```

### Smoke test

Exercises every route handler over real HTTP (seed, claim, idempotent
re-claim, re-roll, accept, release, 25 concurrent visitors, rendered page):

```bash
npm run db:reset                       # the counter assertions expect an empty DB
npm run start                          # in one shell
BASE=http://127.0.0.1:3000 npm run smoke
```

## Deploying on Vercel (one project)

1. Import `sejoroajose/TTCG-Covenant`.
2. **Root Directory: `web`** (the app used to be root-level; it now lives in a
   subdirectory). Framework preset is detected as Next.js.
3. Deploy. It works with no environment variables.

### Persistence — read this

Vercel's filesystem is read-only apart from `/tmp`, and `/tmp` is per-instance
and ephemeral. So with no configuration the app falls back to
`file:/tmp/ttcg-covenants.db`: everything works, but a cold start re-seeds and
previous selections are gone.

For selections that survive deploys, point the app at a hosted libSQL (Turso)
database — SQLite over HTTP, free tier, no code change:

```bash
turso db create ttcg-covenants
turso db show ttcg-covenants --url        # -> TURSO_DATABASE_URL
turso db tokens create ttcg-covenants     # -> TURSO_AUTH_TOKEN
```

Set both as Vercel environment variables (`TURSO_DATABASE_URL`,
`TURSO_AUTH_TOKEN`) for Production *and* Preview, then redeploy. The schema and
the 50 scriptures are created automatically on the first request.

## The year and the pool

`lib/covenant-seed.json` holds the 50 anchors — King James text, five per
teaching stream, each tagged with the stream it belongs to. The ten streams are
The Gospel of the Kingdom, The Original Mandate, Seizing, Beholding, Mountains,
Grace, Gifts, Kingdom Economics, You Are the Light and The Glory.

The pool is deliberately **not** one scripture per sermon topic: a covenant
scripture is a positive prophecy to stand on for the year, so the sermon
calendar only decides which stream each anchor sits in (and every stream has
several).

`lib/pool-version.json` holds a revision string, and `lib/db.ts` compares it with
what is stored in `app_meta` on every cold start:

- same revision → nothing happens;
- different revision → the pool is re-synced (upserts, plus rows removed if they
  left the pool) **and all selections are cleared**, because a new covenant year
  starts fresh.

So changing the scriptures for 2028 is: edit `covenant-seed.json`, bump the
revision, deploy. The app migrates the live database by itself, including the
column change from the 2026 schema (`category` → `series`).

To change the year in the UI, the share image and the page metadata, update
`YEAR` in `components/covenant-flow.tsx` (and the title/description in
`app/layout.tsx`).

## What changed from the Vite + Express version

| Before | Now |
| --- | --- |
| `client/` Vite React SPA, `server/` Express on Render | `web/` Next.js App Router; UI and API in one Vercel project |
| Aiven PostgreSQL over a hardcoded SSL config | SQLite via libSQL (`lib/db.ts`), zero-config locally |
| `axios` calls to `https://ttcg-covenant-new.onrender.com` | same-origin `fetch` to `/api/*` |
| `server/seed.js` with a copy-pasted connection block | `lib/covenant-seed.json` (50 prophetic anchors tagged by teaching stream), synced automatically; `scripts/db.mjs` for manual runs |
| 46 loose "Promise" verses from mixed translations | 50 KJV prophetic anchors, five per 2027 teaching stream |
| `js-cookie` stored the chosen scripture in a cookie | an httpOnly session cookie, resolved server-side |
| The shuffle ignored "already selected" errors, so duplicates silently happened | duplicates are an explicit, documented behaviour; the server never errors |
| Logo, wallpapers and the book animation came from Cloudinary / lottie.host | all bundled under `public/`, same-origin — no CDN, and the canvas can never be tainted |
| The share image was composed ad hoc on click | composed into the on-screen preview, so what you download is exactly what you saw |

The old `client/` and `server/` directories are still in the repo as reference;
nothing in the tracked history was deleted.

## Behaviour

- Clicking the book claims a **random** scripture for that visitor; a
  `ttcg_sid` cookie ties the claim to the browser, so a refresh restores the
  revealed scripture instead of re-rolling it.
- Duplicates across visitors are allowed on purpose: several people may receive
  the same scripture, and the app never runs out of scriptures.
- "Start Again" releases the current claim and re-rolls; "Choose Another
  Scripture" does the same from the final step.
- The download/share image is composed client-side on a 1080x1080 canvas from
  the bundled same-origin wallpapers (no CDN, so the canvas is never tainted),
  and carries the teaching stream above the verse as well as the visitor's
  name.
- The reveal card shows which of the year's streams the scripture belongs to.
