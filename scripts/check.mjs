import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => readFileSync(path.join(root, name), 'utf8');
const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };
const manifest = JSON.parse(read('manifest.webmanifest'));
check(manifest.name === 'Ceiling', 'manifest name must be Ceiling');
check(manifest.start_url === './index.html', 'manifest start_url must be ./index.html');
check(manifest.display === 'standalone', 'manifest display must be standalone');
check(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest needs at least two icons');
for (const icon of manifest.icons || []) check(existsSync(path.join(root, icon.src)), `missing icon: ${icon.src}`);
const sw = read('sw.js');
const assetsBlock = sw.match(/const\s+ASSETS\s*=\s*\[([^\]]*)\]/)?.[1] || '';
const assets = [...assetsBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);
check(assets.length >= 5, 'service worker ASSETS list looks empty');
for (const asset of assets) {
  const file = asset === './' ? 'index.html' : asset.replace(/^\.\//, '');
  check(existsSync(path.join(root, file)), `service worker caches missing asset: ${asset}`);
}
check(/ceiling-v\d+/.test(sw), 'service worker cache name must be versioned');
check(sw.includes('SKIP_WAITING'), 'service worker must handle update messages');
const html = read('index.html');
check(html.includes('<script type="module" src="app.js"></script>'), 'index.html must load app.js as a module');
check(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'index.html should not contain inline scripts');
check(html.includes('data-period="week"') && html.includes('data-period="month"'), 'period switch is missing from the shell');
check(html.indexOf('data-period="week"') < html.indexOf('data-period="month"'), 'weekly period must come first');
check(html.includes('id="markdlg"'), 'mark-planned confirmation dialog is missing');
check(!html.includes('type="checkbox"'), 'index must not contain checkboxes');
const app = read('app.js');
check(!app.includes('type="checkbox"') && !app.includes('type=checkbox'), 'app must not contain checkboxes');
check(!app.includes('role="checkbox"'), 'app must not use checkbox role');
check(!/income\[period\]/.test(app), 'pay dialog must use weekly/monthly income keys, not week/month');
check(!/r\.dataset\.id, amount/.test(app), 'allocation rows expose id directly, not via dataset');
check(/delete income\[incomeKey\]\[view\]/.test(app), 'clearing pay must use the mapped income key');
const vercel = JSON.parse(read('vercel.json'));
check(vercel.outputDirectory === '.', 'Vercel must serve files from the repository root');
check(
  (vercel.headers || []).some(h => h.source === '/sw.js' &&
    (h.headers || []).some(x => x.key === 'Cache-Control' && x.value.includes('must-revalidate'))),
  'Vercel must serve sw.js with a revalidation header'
);
const pkg = JSON.parse(read('package.json'));
check(pkg.scripts?.test === 'node --test', 'package.json needs the test script');
check(pkg.scripts?.check === 'node scripts/check.mjs', 'package.json needs the check script');
const themeData = read('themes.js');
check(/export const THEMES\s*=/.test(themeData), 'themes.js must export THEMES data');
check((themeData.match(/id: '/g) || []).length === 6, 'themes.js must define six themes');
check((themeData.match(/swatches: \[/g) || []).length === 6, 'each theme must define four signature swatches');
check(sw.includes("'./themes.js'"), 'service worker must cache themes.js');
check(app.includes("from './themes.js'"), 'app.js must import themes.js');
check(app.includes('function openTutorial') && app.includes('function openHelp'), 'tutorial/help dialogs are missing');
check(app.includes('◎ button'), 'tutorial must mention the current-period button');
check(/week start/i.test(app) && /currency/i.test(app), 'tutorial must list configurable defaults');
check(app.includes('class="switch"'), 'repeat control must use the custom switch');
const core = read('core.js');
check(!app.includes('4.33') && !core.includes('4.33'), 'weekly limits must not be auto-derived with ÷4.33');
check(!app.includes('monthlyToWeekly') && !core.includes('monthlyToWeekly'), 'monthly-to-weekly derivation must be removed');
check(core.includes("period: 'week'") && core.includes('plans: {}'), 'weekly default and plan store are missing');
check(core.includes('weeklyDefault: null') && core.includes('limit: null'), 'unset optional money must use null');
check(app.includes('function planHTML') && app.includes('function openCategoryDialog'), 'weekly category planner is missing');
check(app.includes('Mark planned expense') && app.includes('openMarkPlan'), 'mark-planned flow is missing');
check(app.includes('Log something else') && app.includes('Copy last week'), 'unplanned and copy-week planning actions are missing');
check(app.includes('This is a planned category') && app.includes('normal.hidden = isPlanned') && app.includes('plannedExpenseFor'), 'planned-category Add expense mode is missing');
check(/class="chips cat-picker"[\s\S]*?<div id="normal-fields">/.test(app), 'category switcher must stay outside the hideable normal fields');
check(app.includes('Unbought planned items will be deleted'), 'switch-to-manual warning is missing');
check(app.includes('Weekly planning'), 'help must document weekly planning');
check(app.includes('NOT_SET') && app.includes('Not Set (-)'), 'not-set display is missing');
check(app.includes('role="switch"'), 'custom sliders are missing');
check(!app.includes('data-addcat') && !app.includes('row-add'), 'category quick-add plus button must be removed');
check(!app.includes('tab=\'category\''), 'category history tab must be removed');
const css = read('styles.css');
check(css.includes('[hidden]{display:none!important}'), 'hidden sections must not be overridden by layout CSS');
check(css.includes('.theme-name{') && css.includes('.swatches i{'), 'theme picker styles are missing');
check(css.includes('.tut-step{') && css.includes('#helpdlg details{'), 'tutorial/help styles are missing');
check(css.includes('.settings-actions{position:sticky'), 'settings actions must stay visible');
check(css.includes('.switch .track::after{'), 'repeat switch styles are missing');
check(css.includes('.plan-summary{') || css.includes('.plan-days{'), 'weekly planner styles are missing');
check(css.includes('fieldset.plan-day') && css.includes('.plan-day'), 'structured planning sheet styles are missing');
check(!css.includes('input[type=checkbox]') && !css.includes('accent-color'), 'checkbox styles must be removed');
check(css.includes('safe-area-inset') && css.includes('100dvh') || css.includes('92dvh'), 'mobile PWA safe-area sizing is missing');
check(css.includes('min-height:44px') || css.includes('min-height:44'), 'touch targets are missing');
if (problems.length) {
  console.error('Checks failed:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(`Checks passed (${assets.length} cached assets, ${manifest.icons.length} icons).`);