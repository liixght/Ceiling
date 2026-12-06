# Changelog

## 3.7.1

- Show installation steps when the native install prompt is dismissed or unavailable.
- Hide the header Install button after the app is installed.
- Added DOM smoke coverage for the welcome screen and the in-app confirmation dialog.
- Clarified install instructions and bumped the service-worker cache to `ceiling-v19`.

## 3.7.0

- Added a first-visit landing screen: "Welcome to Ceiling", a short pitch, a prominent **Install Ceiling** button and a quiet **Use on browser instead** link.
- Install uses the native prompt where the browser offers one; otherwise it shows relevant installation steps, with iPhone Safari getting exact Add to Home Screen instructions.
- Shown only to brand-new visitors in a normal browser tab. It never appears inside the installed app, when saved data already exists, or again after the visitor installs or chooses the browser.
- The existing tutorial is unchanged and still starts right after the landing screen.
- Choice is remembered under `ceiling.welcome` (outside backups). The decision logic is `shouldShowWelcome` in `core.js`, with unit tests.
- Bumped the service-worker cache to `ceiling-v18`.

## 3.6.0

- Replaced every native `confirm()`/`alert()` with an in-app dialog (`askConfirm`): themed, labelled, stacks above open sheets, focuses the safe button, Esc or tapping outside cancels, destructive actions are styled as such.
- Invalid backup imports now show an in-app notice instead of a browser alert.
- Added an iOS "Add to Home Screen" hint (dismissible, remembered under `ceiling.ios-hint`), since iOS never fires `beforeinstallprompt`.
- Added a first-run "Start here" card while the budget is 0 and nothing is logged.
- Added `Content-Security-Policy`, `Referrer-Policy`, `Permissions-Policy` and `X-Frame-Options` headers in `vercel.json`.
- `npm run check` now fails if native dialogs return or the security headers disappear.
- Removed a duplicated reduced-motion rule and refreshed the package description.
- Bumped the service-worker cache to `ceiling-v17`.

## 3.5.3

- Keep the category switcher visible in Add expense in both planned and manual modes.
- Recalculate planned/manual mode whenever the selected category changes.
- Bumped the service-worker cache to `ceiling-v16`.

## 3.5.2

- Add expense now detects the active weekly plan for the selected day in both Weekly and Monthly views.
- Planned categories hide the amount/date form and Save button, and show the day's plan items with **Mark planned expense**.
- Restored explicit **Log something else** entry from the planner.
- Added a hard `[hidden]` style so hidden form sections cannot be shown by other CSS.
- Bumped the service-worker cache to `ceiling-v15`.

## 3.5.1

- Renamed `Set pay`/`Set Pay` to `Set Budget`.
- Simplified the user-facing tutorial.
- Removed `Not Set` from Add expense.
- Removed the `Planned` indicator behind categories in Add expense.
- Bumped the service-worker cache to `ceiling-v13`.

## 3.5.0

- Removed all checkboxes; toggles use themed `<button role="switch">` sliders, including repeat, rollover, as-default, and plan mode.
- Category rows are full-width buttons; removed per-category `+` quick-add. Category clicks open a non-full-screen Settings-style dialog.
- Category dialog shows name, week switcher, editable allocated amount, `Allocated / Planned / Spent / Left`, plan slider, and quick-add only in manual mode; no duplicated history.
- Removed `tab="category"`; global History remains separate.
- Restructured planning sheet with `fieldset` per day, `<legend>`, bordered item cards, visible separators, roomy forms, 44px+ targets.
- Locked planned dates to the selected day; `Mark planned expense` prefills matching date and allows editing actual amount only; added a mismatch guard.
- Unset optional money is `null`, displays `Not Set (-)`, forms are empty with `Not set`; explicit `0` is distinct; app budget shows `0`.
- Mobile-first iPhone 12 / iPhone 14 Pro layout: safe areas, `dvh`, no horizontal overflow, 16px inputs, touch sizing, standalone PWA preserved.
- Bumped the service-worker cache to `ceiling-v12`.

## 3.4.0

- Added weekly per-category planning. **Weekly** is the default view and comes first; saved view choices are preserved.
- In Weekly view, allocated categories can switch to **Plan Out**. Lay out a day-by-day week with multiple items per day; `Allocated / Planned / Spent / Left` is shown; over-allocation warns but allows saving.
- Added **Mark planned expense** with editable amount/date, converting a plan into a real expense. **Log something else** allows unplanned spending with warnings and a same-day same-amount match check.
- Added dynamic daily max: allocation ÷ remaining days, then remaining ÷ unplanned days left.
- Added **Copy last week** per category, only when empty; copies name + amount to the same weekday; added bought plan history and switch-to-manual protection.
- Planning is weekly-only. Monthly view shows a read-only planned total and planned items in History. Plans are included in JSON backups; CSV remains actual expenses only.
- Weekly plans are added to the `plans` store. Planned items do not count as spent until marked bought.
- All default limits, pay values and allocations start at **0**. Removed ÷4.33 weekly-limit derivation; weekly and monthly limits are independent.
- Updated the tutorial and Help for weekly-first navigation, planning and zero defaults.
- Bumped the service-worker cache to `ceiling-v11`.

## 3.3.0

- Recurring entries now follow the active view: weekly in Weekly view and monthly in Monthly view.
- Replaced the repeat checkbox with a custom slide switch.
- Deleting one generated recurring entry skips only that date for weekly series (or that month for monthly series).
- Added normalization and materialization support for weekly recurring entries.
- Bumped the service-worker cache to `ceiling-v10`.

## 3.2.0

- Theme buttons now show four signature colors instead of every palette entry.
- Added **Forest Green**, a dark green theme matched to the app logo, and **Black & White**, a full monochrome dark theme.
- Moved the theme picker to the bottom of Settings so budgeting, pay and data controls come first.
- Made Settings' Cancel/Save actions a sticky bottom bar that stays visible while scrolling.
- Bumped the service-worker cache to `ceiling-v9`.

## 3.1.1

- Fixed the missing theme-picker, tutorial and help stylesheet rules; theme buttons now stack their labels and show all color swatches.
- Bumped the service-worker cache to `ceiling-v8`.

## 3.1.0

- Added four data-defined themes with swatch buttons and live preview; chart colors follow the active theme.
- Added a first-run tutorial, replayable from Settings, covering period navigation, the current-period button and configurable defaults.
- Added a full Help section in Settings for everything outside the tutorial.
- Added `themes.js` to the offline cache (`ceiling-v7`).

## 3.0.2

- Fixed Set Budget save/clear: period keys (`week`/`month`) are now mapped to income keys (`weekly`/`monthly`).
- Fixed Allocate save: allocation rows now read their category ID from the row object.
- Added static regression guards and bumped the service-worker cache to `ceiling-v6`.

## 3.0.1

- Split comma-separated declarations in hot render/normalize paths to avoid parser differences in Firefox-based browsers such as Zen.
- Bumped the service-worker cache to `ceiling-v5`.

## 3.0.0

- Added a pay ledger: exact weekly/monthly pay entries plus standing weekly/monthly defaults.
- Monthly budgets now come from the pay received in that month's weeks (weeks are assigned to their starting month), not from category limits.
- Money starts unallocated; per-period allocations assign it to categories and keep the remainder visible.
- Added Invest in savings / Roll over choices for the remainder, with the existing rollover setting as the default.
- Added a dependency-free spend-by-category donut chart with legend and percentages.
- Schema v4 migration; v1–v3 backups and stored data normalize automatically.

## 2.1.0

- Added a **Weekly / Monthly** view switch; both views share the same expense data.
- Configurable week start day (Sunday by default).
- Separate weekly limits: derived from monthly limits ÷ 4.33, editable globally or per week.
- Period-aware navigation, history, CSV export, rollover, insights and pace hints.
- Schema v3 migration; v1/v2 backups and stored data normalize automatically.
- Added a startup smoke test for the weekly view.

## 2.0.0

- Extracted pure logic into `core.js` and added `node:test` coverage.
- Hardened validation, escaping, ID sanitization and backup merge/replace.
- Added undo, backup reminders, per-month limits, recurring entries, refunds, category drill-down and search.
- Reworked the service worker with network-first navigation, versioned caching and an update prompt.
- Added PWA install shortcut, accessibility fixes, dark mode and safe-area support.
