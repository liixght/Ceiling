# Ceiling

A tiny, offline-first budget tracker for personal use. No account, no backend, no dependencies — just static files.

## Run it

Serve the folder over `localhost` or HTTPS (a service worker needs a secure context):

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Then use the browser's "Install app" option if available. **Weekly** comes first and is selected by default; **Monthly** remains available. Your saved view is preserved.

## First visit and installing

- New visitors in a browser tab see a landing screen that encourages installing Ceiling as an app, with a quiet "Use on browser instead" option. It is skipped inside the installed app, when data already exists, and after a choice has been made (`ceiling.welcome`).
- If the native install prompt is dismissed or unavailable, the landing screen shows manual install steps; iPhone Safari gets exact Add to Home Screen instructions.
- Installed apps can keep separate storage from the browser (notably on iPhone), which is why installing first is encouraged. Export a backup before switching.

## Themes, tutorial and help

- Six themes live in `themes.js`: Mono + Blue, Pink / Purple / Red, Midnight Teal, Sand + Clay, Forest Green and Black & White. Settings shows each as a button with its four signature colors; the donut and charts follow the active theme.
- The first launch opens a short tutorial. Replay it from **Settings → Guide**. It covers Weekly-first navigation, ‹ / › movement, the ◎ current-period button, pay/allocation basics, weekly planning and all configurable defaults.
- **Settings → Help** holds the rest: editing expenses, search, insights, week/month rules, backups, install and updates.

## Weekly and monthly views

- **Weekly view** is the default and groups expenses into 7-day periods. **Monthly view** uses calendar months.
- The week start day is configurable in Settings (**Sunday** by default — pick your payday if it is always the same weekday).
- Navigation (‹ / ›), the period picker, History, category drill-down, CSV export, insights and the daily-pace hint all follow the selected period.
- Recurring entries follow the active view: weekly in Weekly view and monthly in Monthly view. Deleting one generated entry skips only that date or month, not the whole series.

## Weekly planning

- **Weekly view only.** Tap a category, allocate money first, then choose **Plan Out**.
- Build a day-by-day sheet for the configured week. Multiple items per day are allowed, e.g. breakfast, lunch and dinner.
- Shows **Allocated / Planned / Spent / Left**. `Left = allocation − unbought planned − actual spent`.
- **Daily max** starts as `allocation ÷ remaining days`. Once days are planned or bought, it becomes `remaining ÷ unplanned days left`.
- Plans are a forecast, not spending. They do not affect unallocated money or charts until **Mark** creates the real expense. **Mark planned expense** opens editable amount with readonly planned date; planned and paid amounts are shown.
- **Log something else** allows unplanned spending in a planned category. It warns and allows; a same-day same-amount match offers to mark the plan item bought.
- Add expense keeps the category switcher visible; changing category switches between the day’s plan and the normal amount form.
- Switching to manual deletes unbought items after confirmation; bought items stay as history.
- **Copy last week** is per category, only when empty, copies name + amount, maps the same weekday, resets to planned.
- Couldn’t buy an item? Delete it.
- **Monthly view** shows a read-only planned total and planned items in History. Plans are weekly-only; Add expense still finds the active weekly plan for the selected day.

## Pay, allocations and unallocated money

- The budget is no longer guessed from category limits. Use **Set Budget** to record the exact amount you were paid for the current week/month. A standing weekly/monthly default fills periods you haven't logged yet.
- In **Monthly view**, the budget is the sum of that month's weekly pay entries (a week counts toward the month containing its start date), unless you set an explicit monthly pay amount.
- Money starts **unallocated**. Use **Allocate** to assign part or all of it to categories; the unallocated remainder stays visible as a number and bar. Spending in allocated categories doesn't reduce unallocated money; uncategorised/unallocated spending does.
- Category limits in Settings are optional targets. "Use my limits as targets" fills the allocation form from them, but nothing is allocated until you save. Weekly and monthly limits are independent; **nothing is auto-derived**.
- Unset optional money shows **Not Set (-)**, forms use **Not set**, and explicit `0` is distinct. The app budget shows `0` until pay/limits/allocations are set; nothing is auto-derived.
- When a remainder exists, choose **Invest in savings** or **Roll over**. The existing rollover setting decides the default if you don't choose; an explicit choice always wins. Rolled-over money is added to the next period's budget.
- A dependency-free **spending mix donut** shows actual spend by category (refunds netted out), with a legend and percentages.

## Data and portability

- Data lives in `localStorage` under **`ceiling.v1`**, scoped to the **origin** (scheme + host + port), not the URL path. Changing domain, `http` → `https`, or port loses access unless you export first.
- Backups are JSON envelopes with `app`, `schemaVersion` and `exportedAt` (schema **v4**). Weekly plans are included in JSON backups. Imports can **replace** everything or **merge** new records by ID. Legacy v1–v3 backups are accepted and normalized on import.
- CSV exports actual expenses only; planned items are not CSV rows.
- Export regularly — Settings → Export. A banner reminds you after enough new expenses or after 30 days.
- "Erase all" requires typing `ERASE`. Deletes and imports offer a short Undo.

## Development

```sh
npm test        # node:test unit + startup smoke tests
npm run check   # validates manifest, service-worker assets and static structure
```

`core.js` holds pure logic (dates, periods, limits, validation, merge) with no DOM. `app.js` owns rendering and events. `sw.js` caches static assets and serves navigations network-first so updates are not stuck behind a stale cache.

When you change `index.html`, `app.js`, `core.js`, `themes.js`, `styles.css`, the manifest or icons, **bump `CACHE` in `sw.js`** so clients pick up the new files.

## Structure

| File | Purpose |
|---|---|
| `index.html` | App shell |
| `app.js` | UI, state, event handlers |
| `core.js` | Pure, testable logic |
| `styles.css` | CSS variables and mobile layout |
| `themes.js` | Theme color data and generic application |
| `sw.js` | Offline cache + update handling |
| `manifest.webmanifest` | PWA metadata |
| `tests/` | `node:test` suites |
| `scripts/check.mjs` | Static consistency checks |

## Known limits

- No server-side sync; use Export/Import (merge) to move between devices.
- Recurring entries are materialized locally as you open periods; they are not a server-side schedule.
- Browser storage can be evicted; `navigator.storage.persist()` is requested but best-effort.
