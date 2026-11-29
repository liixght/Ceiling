# Changelog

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
