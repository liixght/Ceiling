# Ceiling

A tiny, offline-first budget tracker for personal use. No account, no backend, no dependencies — just static files.

## Run it

Serve the folder over `localhost` or HTTPS (a service worker needs a secure context):

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Then use the browser's "Install app" option if available. A **Weekly / Monthly** switch sits under the header.

## Weekly and monthly views

- **Monthly view** is the original behaviour: calendar months, monthly limits, monthly recurring entries.
- **Weekly view** groups expenses into 7-day periods. The week start day is configurable in Settings (**Sunday** by default — pick your payday if it is always the same weekday).
- **Weekly limits are separate** from monthly limits. Existing data is migrated automatically: each weekly limit starts as the matching monthly limit ÷ 4.33. You can edit the default weekly limits, or override them for a specific week from Settings → "Weekly limits for". The "Derive weekly limits from monthly ÷ 4.33" button resets the defaults without touching monthly limits.
- Navigation (‹ / ›), the period picker, History, category drill-down, CSV export, rollover, insights and the daily-pace hint all follow the selected period.
- The app remembers your last period and week-start choice. Recurring entries are still monthly; weekly recurring entries are not part of this version.

## Data and portability

- Data lives in `localStorage` under **`ceiling.v1`**, scoped to the **origin** (scheme + host + port), not the URL path. Changing domain, `http` → `https`, or port loses access unless you export first.
- Backups are JSON envelopes with `app`, `schemaVersion` and `exportedAt` (schema **v3**). Imports can **replace** everything or **merge** new records by ID. Legacy v1/v2 backups are accepted and normalized on import.
- Export regularly — Settings → Export. A banner reminds you after enough new expenses or after 30 days.
- "Erase all" requires typing `ERASE`. Deletes and imports offer a short Undo.

## Development

```sh
npm test        # node:test unit + startup smoke tests
npm run check   # validates manifest, service-worker assets and static structure
```

`core.js` holds pure logic (dates, periods, limits, validation, merge) with no DOM. `app.js` owns rendering and events. `sw.js` caches static assets and serves navigations network-first so updates are not stuck behind a stale cache.

When you change `index.html`, `app.js`, `core.js`, `styles.css`, the manifest or icons, **bump `CACHE` in `sw.js`** so clients pick up the new files.

## Structure

| File | Purpose |
|---|---|
| `index.html` | App shell |
| `app.js` | UI, state, event handlers |
| `core.js` | Pure, testable logic |
| `styles.css` | Theme, light/dark, mobile layout |
| `sw.js` | Offline cache + update handling |
| `manifest.webmanifest` | PWA metadata |
| `tests/` | `node:test` suites |
| `scripts/check.mjs` | Static consistency checks |

## Known limits

- No server-side sync; use Export/Import (merge) to move between devices.
- Weekly limits derived from monthly are approximate (÷ 4.33).
- Recurring entries are monthly only.
- Browser storage can be evicted; `navigator.storage.persist()` is requested but best-effort.
