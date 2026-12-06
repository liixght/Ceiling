import {
  KEY, WELCOME_KEY, shouldShowWelcome, uid, ym, todayStr, addDays, num, round2, validDate, parseAmount, parseLimit, defaults, normalize,
  catName, limitFor, sum, byCategory, status, shiftMonth, dateInMonth,
  daysLeft, materialize, insights, csvFor, exportEnvelope, parseBackup, mergeStates,
  weekStartFor, shiftPeriod, expensesForPeriod,
  periodLabel, defaultDateForPeriod, isWeekStart, payFor, carryIn, periodBudget, allocatedFor,
  allocationFor, unallocatedFor, decideRemainder, remainderDecision,
  planFor, planIsActive, planItemsFor, plannedExpenseFor, plannedFor, plannedForMonth, planItemsForPeriod,
  planItemById, dailyPlanMax, hasAllocation
} from './core.js';
import { THEMES, themeById, applyTheme, themeSwatches } from './themes.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const pctFmt = n => Number(n).toLocaleString('en-NG', { maximumFractionDigits: 1 });

const hadSavedData = (() => { try { return localStorage.getItem(KEY) !== null; } catch (_) { return false; } })();
let state = load();
let period = state.period;
const views = { month: ym(new Date()), week: weekStartFor(todayStr(), state.weekStart) };
let view = views[period];
let tab = 'budget';
let activeCat = null;
let search = '';
let historyLimit = 30;
let undoState = null;
let toastTimer = null;
let installEvent = null;
let updateWorker = null;

const dlg = $('#sheet');
const markDlg = $('#markdlg');
const closeDlg = () => dlg.close();
const confirmDlg = $('#confirmdlg');
const fmtText = n => `${state.currency}${round2(n).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

// In-app replacement for window.confirm/alert: stacks above any open dialog, focuses the safe button, Esc = cancel.
function askConfirm(message, { confirmLabel = 'Continue', danger = false, notice = false, title = '' } = {}) {
  return new Promise(resolve => {
    confirmDlg.setAttribute('aria-labelledby', 'confirm-title');
    confirmDlg.setAttribute('aria-describedby', 'confirm-msg');
    confirmDlg.innerHTML = `<form id="confirm-form" autocomplete="off">
      <h2 id="confirm-title"></h2>
      <p id="confirm-msg" class="confirm-msg"></p>
      <div class="actions">
        ${notice ? '' : '<button type="button" class="ghost" id="confirm-no">Cancel</button>'}
        <button type="button" class="${danger ? 'danger' : 'primary'}" id="confirm-yes"></button>
      </div></form>`;
    $('#confirm-title').textContent = title || (notice ? 'Heads up' : danger ? 'Are you sure?' : 'Please confirm');
    $('#confirm-msg').textContent = message;
    $('#confirm-yes').textContent = notice ? 'OK' : confirmLabel;
    let result = false;
    const finish = value => { result = value; if (confirmDlg.open) confirmDlg.close(); };
    $('#confirm-yes').onclick = () => finish(true);
    if (!notice) $('#confirm-no').onclick = () => finish(false);
    confirmDlg.addEventListener('close', () => resolve(result), { once: true });
    confirmDlg.onclick = e => { if (e.target === confirmDlg) finish(false); };
    confirmDlg.showModal();
    ($('#confirm-no') || $('#confirm-yes')).focus();
  });
}
const NOT_SET = '-';
const fmt = n => n === null || n === undefined || n === '' ? NOT_SET : `${esc(state.currency)}${round2(n).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const fmtAbs = n => n === null || n === undefined || n === '' ? NOT_SET : `${esc(state.currency)}${round2(Math.abs(n)).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const fmtSigned = e => `${e.type === 'refund' ? '+' : ''}${fmtAbs(e.amt)}`;
const fmtOptional = (value, set) => set ? fmt(value) : NOT_SET;
const hasOwn = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

function syncStateView() {
  period = state.period;
  views.week = weekStartFor(todayStr(), state.weekStart);
  view = views[period];
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw) return normalize(raw);
  } catch (_) { /* start clean on corrupt data */ }
  return defaults();
}

function persist(next) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); return true; }
  catch (_) {
    toast('Could not save on this device. Export a backup and free up storage.', 'Dismiss');
    return false;
  }
}

function commit(next, label = '') {
  if (!persist(next)) return false;
  if (label) undoState = clone(state);
  state = next;
  render();
  if (label) toast(label, 'Undo', undo);
  return true;
}

function commitReset(next, label = '') {
  if (!persist(next)) return false;
  if (label) undoState = clone(state);
  state = next;
  syncStateView();
  render();
  if (label) toast(label, 'Undo', undo);
  return true;
}

function commitPrefs(next, label = '') {
  if (!persist(next)) return false;
  if (label) undoState = clone(state);
  state = next;
  period = state.period;
  views.week = weekStartFor(todayStr(), state.weekStart);
  if (period === 'week' && !isWeekStart(view, state.weekStart)) view = views.week;
  if (period === 'month' && !/^\d{4}-\d{2}$/.test(view)) view = views.month;
  views[period] = view;
  render();
  if (label) toast(label, 'Undo', undo);
  return true;
}

function undo() {
  if (!undoState) return;
  const previous = undoState;
  undoState = null;
  commitReset(previous);
  toast('Change undone');
}

function toast(message, actionLabel = '', action = null) {
  const box = $('#toast');
  clearTimeout(toastTimer);
  box.innerHTML = `<span>${esc(message)}</span>${actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : ''}`;
  box.classList.add('on');
  if (action) {
    box.querySelector('button').onclick = () => { action(); box.classList.remove('on'); };
  }
  toastTimer = setTimeout(() => box.classList.remove('on'), action ? 9000 : 4000);
}

function needsBackup() {
  const m = state.meta;
  if (m.snoozedUntil && m.snoozedUntil >= todayStr()) return false;
  if (!m.lastExport) return state.expenses.length >= 5;
  const days = (Date.now() - new Date(`${m.lastExport}T00:00:00`).getTime()) / 86400000;
  return state.expenses.length > m.countAtExport && days > 30;
}

const IOS_HINT_KEY = 'ceiling.ios-hint';
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
function iosHintVisible() {
  try { return isIos() && !isStandalone() && !localStorage.getItem(IOS_HINT_KEY); } catch (_) { return false; }
}

function renderBanner() {
  const box = $('#banner');
  let html = '';
  let kind = '';
  if (updateWorker) {
    kind = 'update';
    html = '<span>A new version is ready.</span><button type="button" id="apply-update">Reload</button>';
  } else if (needsBackup()) {
    kind = 'backup';
    html = '<span>Back up your expenses before switching devices or domains.</span><span><button type="button" id="banner-exp">Export</button><button type="button" id="banner-later">Later</button></span>';
  } else if (iosHintVisible()) {
    kind = 'ios';
    html = '<span>Install Ceiling: tap the Share button, then “Add to Home Screen”.</span><button type="button" id="ios-hint-dismiss">Got it</button>';
  }
  box.innerHTML = html;
  box.classList.toggle('on', !!html);
  if (kind === 'update') $('#apply-update').onclick = () => updateWorker.postMessage({ type: 'SKIP_WAITING' });
  if (kind === 'ios') {
    $('#ios-hint-dismiss').onclick = () => {
      try { localStorage.setItem(IOS_HINT_KEY, '1'); } catch (_) { /* hint just returns next visit */ }
      renderBanner();
    };
  }
  if (kind === 'backup') {
    $('#banner-exp').onclick = () => exportData();
    $('#banner-later').onclick = () => {
      const d = new Date(); d.setDate(d.getDate() + 7);
      const next = { ...state, meta: { ...state.meta, snoozedUntil: `${ym(d)}-${String(d.getDate()).padStart(2, '0')}` } };
      if (persist(next)) state = next;
      renderBanner();
    };
  }
}

function render() {
  const current = period === 'week' ? weekStartFor(todayStr(), state.weekStart) : ym(new Date());
  $('#month').textContent = periodLabel(view, period);
  $('#month').setAttribute('aria-label', period === 'week' ? 'Jump to a week' : 'Jump to a month');
  $('#prev').setAttribute('aria-label', period === 'week' ? 'Previous week' : 'Previous month');
  $('#next').setAttribute('aria-label', period === 'week' ? 'Next week' : 'Next month');
  $('#today').hidden = view === current;
  $('#today').setAttribute('aria-label', period === 'week' ? 'Jump to current week' : 'Jump to current month');
  $('#search').placeholder = `Search notes or categories in this ${period}`;
  document.querySelectorAll('[data-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
  const ex = expensesForPeriod(state.expenses, view, period, state.weekStart);
  const listView = tab === 'history';
  $('#searchbar').classList.toggle('on', listView);
  $('#app').innerHTML = tab === 'budget' ? budgetHTML(ex) : listHTML(ex);
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('#app').setAttribute('aria-label', tab === 'budget' ? `${period} budget` : 'Expense history');
  renderBanner();
}

function budgetHTML(ex) {
  const spent = sum(ex);
  const pay = payFor(state, view, period, state.weekStart);
  const carry = carryIn(state, view, period, state.weekStart);
  const budget = round2(pay + carry);
  const allocated = allocatedFor(state, view, period);
  const unallocated = unallocatedFor(state, ex, view, period, state.weekStart);
  const decision = remainderDecision(state, view, period);
  const previous = shiftPeriod(view, -1, period, state.weekStart);
  const prevEx = expensesForPeriod(state.expenses, previous, period, state.weekStart);
  const left = round2(budget - spent);
  const by = byCategory(ex);
  const plannedTotal = period === 'week'
    ? round2(state.categories.reduce((total, c) => total + plannedFor(state, view, c.id), 0))
    : 0;
  const ins = insights(ex, prevEx, by);
  const dl = daysLeft(view, new Date(), period, state.weekStart);
  const pct = budget > 0 ? Math.max(0, Math.min((spent / budget) * 100, 100)) : 0;
  const hint = dl > 0 && left > 0 ? `<p class="sub">${fmt(left / dl)} a day for ${dl} more day${dl > 1 ? 's' : ''}</p>` : '';
  const extra = [];
  if (ins.delta !== null) extra.push(`<p class="sub">${ins.delta >= 0 ? 'Up' : 'Down'} ${pctFmt(Math.abs(ins.delta))}% vs last ${period}</p>`);
  if (ins.top) extra.push(`<p class="sub">Biggest: ${esc(catName(state, ins.top[0]))} ${fmt(ins.top[1])}</p>`);
  const hero = `<section class="hero">
    <p class="lbl">Budget this ${period}</p>
    <p class="num">${fmt(budget)}</p>
    <div class="bar"><i class="${status(spent, budget)}" style="width:${pct}%"></i></div>
    <p class="sub">Pay ${fmt(pay)}${carry > 0 ? ` + ${fmt(carry)} rolled over` : ''}</p>
    <p class="sub">${fmt(spent)} spent · ${fmt(allocated)} allocated · ${fmt(Math.max(0, left))} left</p>
    ${plannedTotal > 0 ? `<p class="sub">${fmt(plannedTotal)} planned this week</p>` : ''}
    ${hint}${extra.join('')}</section>`;
  const unallocWidth = budget > 0 ? Math.min(100, (unallocated / budget) * 100) : 0;
  const choice = decision
    ? `<p class="note">${decision.action === 'invest' ? 'Invested into savings' : 'Rolled over'}: <b>${fmt(decision.amount)}</b></p>`
    : unallocated > 0
      ? `<div class="choice"><span>Where should the remainder go?</span>
          <button type="button" data-act="invest" ${state.rollover ? '' : 'class="recommended"'}>Invest in savings</button>
          <button type="button" data-act="rollover" ${state.rollover ? 'class="recommended"' : ''}>Roll over</button></div>`
      : '';
  const unallocCard = `<section class="card unalloc">
    <div class="card-top"><span>Unallocated</span><b>${fmt(unallocated)}</b></div>
    <div class="bar"><i style="width:${unallocWidth}%"></i></div>
    <div class="actions compact">
      <button type="button" class="ghost" data-act="pay">Set Budget</button>
      <button type="button" class="ghost" data-act="allocate">Allocate</button>
    </div>${choice}</section>`;
  const rows = state.categories.map(c => {
    const s = round2(by[c.id] || 0);
    const lim = allocationFor(state, c.id, view, period);
    const planned = period === 'week' ? plannedFor(state, view, c.id) : 0;
    const monthPlanned = period === 'month' ? plannedForMonth(state, view, c.id, state.weekStart) : 0;
    const committed = round2(s + planned);
    const st = status(committed, lim);
    const width = lim > 0 ? Math.max(0, Math.min((committed / lim) * 100, 100)) : 0;
    const rightAmount = period === 'week' ? committed : s;
    const right = lim > 0
      ? (rightAmount > lim ? `<span class="left over">${fmt(rightAmount - lim)} over</span>` : `<span class="left">${fmt(lim - rightAmount)} left</span>`)
      : `<span class="left">${fmt(rightAmount)}</span>`;
    const plannedBadge = period === 'week' && planIsActive(state, view, c.id) ? '<span class="plan-badge">Planned</span>' : '';
    const meta = planned > 0
      ? `<p class="meta">${fmt(s)} spent · ${fmt(planned)} planned · ${fmt(Math.max(0, lim - committed))} left</p>`
      : period === 'month' && monthPlanned > 0
        ? `<p class="meta">${fmt(s)} spent · ${fmt(monthPlanned)} planned this month</p>`
        : lim > 0 ? `<p class="meta">${fmt(s)} of ${fmt(lim)} allocated</p>` : '';
    return `<div class="row"><button class="row-main" data-cat="${esc(c.id)}"><div class="top"><span class="name">${esc(c.name)} ${plannedBadge}</span>${right}</div>
      ${lim > 0 ? `<div class="bar"><i class="${st}" style="width:${width}%"></i></div>` : ''}${meta}</button></div>`;
  }).join('');
  const orphan = ex.filter(e => !state.categories.some(c => c.id === e.cat));
  const orph = orphan.length ? `<div class="row"><button class="row-main" data-cat="__none__"><div class="top"><span class="name">Uncategorised</span><span class="left">${fmt(sum(orphan))}</span></div></button></div>` : '';
  const none = state.categories.length ? '' : '<p class="empty">No categories yet. Open settings to add some.</p>';
  const firstRun = budget <= 0 && !state.expenses.length
    ? `<section class="card firstrun"><p class="firstrun-title">Start here</p>
        <ol class="firstrun-steps"><li>Tap <b>Set Budget</b> and enter what you were paid this ${period}.</li>
        <li>Tap <b>Allocate</b> to split it across your categories.</li>
        <li>Log spending with <b>+ Add expense</b>.</li></ol></section>`
    : '';
  return hero + firstRun + unallocCard + pieHTML(ex, by) + rows + orph + none;
}

function pieHTML(ex, by) {
  const colors = themeById(state.theme).chart;
  const entries = Object.entries(by).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const total = round2(entries.reduce((t, [, value]) => t + value, 0));
  if (!entries.length) return `<section class="chart"><h3>Spending mix</h3><p class="empty sm">No spending to chart this ${period}.</p></section>`;
  let cursor = 0;
  const stops = entries.map(([id, value], i) => {
    const from = cursor;
    cursor += (value / total) * 100;
    const to = i === entries.length - 1 ? 100 : cursor;
    return `${colors[i % colors.length]} ${from.toFixed(2)}% ${to.toFixed(2)}%`;
  });
  const legend = entries.map(([id, value], i) => `<li><i class="dot" style="background:${colors[i % colors.length]}"></i>
    <span>${esc(catName(state, id))}</span><b>${fmt(value)}</b><small>${pctFmt((value / total) * 100)}%</small></li>`).join('');
  return `<section class="chart"><div class="chart-head"><h3>Spending mix</h3><span>${fmt(total)}</span></div>
    <div class="pie" role="img" aria-label="Spending by category" style="background:conic-gradient(${stops.join(',')})"></div>
    <ul class="legend">${legend}</ul></section>`;
}

function listHTML(ex) {
  let items = ex;
  const q = search.trim().toLowerCase();
  if (q) items = items.filter(e => `${catName(state, e.cat)} ${e.note || ''} ${fmt(e.amt)} ${e.type === 'refund' ? 'refund' : ''}`.toLowerCase().includes(q));
  let plannedItems = planItemsForPeriod(state, view, period, state.weekStart)
    .filter(item => item.status !== 'bought')
    .map(item => ({ ...item, kind: 'plan', note: item.name, amt: item.amt }));
  if (q) plannedItems = plannedItems.filter(item => `${catName(state, item.cat)} ${item.name} ${fmt(item.amt)}`.toLowerCase().includes(q));
  const entries = [...items.map(e => ({ ...e, kind: 'expense' })), ...plannedItems]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date));
  const shown = entries.slice(0, historyLimit);
  let out = '';
  let last = '';
  for (const e of shown) {
    if (e.date !== last) {
      last = e.date;
      out += `<p class="day">${new Date(`${e.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>`;
    }
    if (e.kind === 'plan') {
      out += `<button class="item planned" data-plan-open="${esc(e.week)}" data-cat="${esc(e.cat)}"><span>${esc(catName(state, e.cat))}<small>${esc(e.name)}</small><small class="planned">Planned</small></span><b>${fmt(e.amt)}</b></button>`;
      continue;
    }
    const rec = e.recurringId ? state.recurring.find(r => r.id === e.recurringId) : null;
    const repeat = rec ? `<small>Repeats ${rec.freq === 'week' ? 'weekly' : 'monthly'}</small>` : '';
    out += `<button class="item" data-id="${esc(e.id)}"><span>${esc(catName(state, e.cat))}${e.note ? `<small>${esc(e.note)}</small>` : ''}${repeat}</span><b class="${e.type === 'refund' ? 'refund' : ''}">${fmtSigned(e)}</b></button>`;
  }
  if (entries.length > shown.length) out += `<button class="more" id="more">Show ${Math.min(30, entries.length - shown.length)} more of ${entries.length}</button>`;
  if (!entries.length) out = `<p class="empty">${q ? 'No matching expenses or plans.' : `Nothing logged or planned this ${period}. Tap Add expense to log your first one.`}</p>`;
  return out;
}

function ensureMonth(month) {
  const r = materialize(state, month);
  if (r.changed && persist(r.state)) state = r.state;
}

function ensureWeek(week) {
  const r = materialize(state, week.slice(0, 7), addDays(week, 6));
  if (r.changed && persist(r.state)) state = r.state;
}

function formatDayLabel(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function planHTML(catId, ex, week) {
  if (!catId) return '';
  const plan = planFor(state, week, catId);
  const active = plan?.active === true;
  if (!active) return '';
  const items = plan?.items || [];
  const allocation = allocationFor(state, catId, week, 'week');
  const spent = sum(ex.filter(e => e.cat === catId));
  const planned = plannedFor(state, week, catId);
  const max = dailyPlanMax(state, week, catId, allocation);
  const previous = shiftPeriod(week, -1, 'week', state.weekStart);
  const canCopy = !items.length && planItemsFor(state, previous, catId).length > 0;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).map(date => {
    const dayItems = items.filter(item => item.date === date);
    const dayTotal = round2(dayItems.reduce((total, item) => total + num(item.amt), 0));
    return `<fieldset class="plan-day"><legend>${esc(formatDayLabel(date))}</legend>
      <div class="plan-day-head"><span>${esc(date)}</span><b>${fmt(dayTotal)}</b></div>
      ${dayItems.length ? dayItems.map(item => `<article class="plan-item">
          <div class="plan-item-main"><span>${esc(item.name)}</span><small>${item.status === 'bought'
            ? `planned ${fmt(item.amt)} · paid ${fmt(item.actualAmt)}`
            : fmt(item.amt)}</small></div>
          <div class="plan-item-actions">${item.status === 'bought'
            ? '<span class="plan-status">Bought</span>'
            : `<button type="button" class="ghost" data-plan-mark="${esc(item.id)}" data-week="${esc(week)}" data-cat="${esc(catId)}">Mark</button>
               <button type="button" class="ghost" data-plan-edit="${esc(item.id)}" data-week="${esc(week)}" data-cat="${esc(catId)}">Edit</button>
               <button type="button" class="ghost danger" data-plan-del="${esc(item.id)}" data-week="${esc(week)}" data-cat="${esc(catId)}">Delete</button>`}</div>
        </article>`).join('') : '<p class="empty sm">No plans.</p>'}
      <button type="button" class="ghost plan-add" data-plan-add="${esc(date)}" data-week="${esc(week)}" data-cat="${esc(catId)}">+ Add item</button></fieldset>`;
  }).join('');
  return `<section class="plan-sheet"><h3>Planning sheet</h3>
    <p class="note" title="Remaining ÷ unplanned days left">About ${fmt(max.amount)} a day · ${fmt(max.remaining)} left · ${max.days} unplanned day${max.days === 1 ? '' : 's'} left</p>
    <div class="plan-actions">
      <button type="button" class="ghost" data-plan-copy="${esc(catId)}" data-week="${esc(week)}" ${canCopy ? '' : 'disabled'}>Copy last week</button>
      <button type="button" class="ghost" data-plan-manual="${esc(catId)}" data-week="${esc(week)}">Log something else</button>
    </div>
    <div class="plan-days">${days}</div></section>`;
}

async function switchPlanOn(week, catId) {
  const allocation = allocationFor(state, catId, week, 'week');
  if (allocation <= 0) return;
  const spent = sum(expensesForPeriod(state.expenses, week, 'week', state.weekStart).filter(e => e.cat === catId));
  if (spent > 0 && !(await askConfirm(`${catName(state, catId)} already has ${fmtText(spent)} spent this week. It will count against the plan. Continue?`))) return;
  const existing = planFor(state, week, catId) || { active: false, items: [] };
  const plans = clone(state.plans || {});
  plans[week] = { ...(plans[week] || {}), [catId]: { active: true, items: existing.items || [] } };
  commit({ ...state, plans }, 'Plan week enabled');
}

async function switchPlanOff(week, catId) {
  const plan = planFor(state, week, catId);
  if (!plan) return;
  const unbought = plan.items.filter(item => item.status !== 'bought').length;
  if (unbought && !(await askConfirm('Unbought planned items will be deleted. Bought items stay as history.', { confirmLabel: 'Delete items', danger: true }))) return;
  const plans = clone(state.plans || {});
  const row = { ...(plans[week] || {}) };
  const items = plan.items.filter(item => item.status === 'bought');
  if (items.length) row[catId] = { active: false, items };
  else delete row[catId];
  plans[week] = row;
  if (!Object.keys(row).length) delete plans[week];
  commit({ ...state, plans }, 'Plan week disabled');
}

function openPlanItem(week, catId, itemId = null, date = null) {
  const plan = planFor(state, week, catId) || { active: true, items: [] };
  const item = itemId ? plan.items.find(x => x.id === itemId) : null;
  if (item?.status === 'bought') return;
  const allocation = allocationFor(state, catId, week, 'week');
  const itemDate = item?.date || date || week;
  if (dlg.open) dlg.close();
  dlg.innerHTML = `<form id="plan-form" autocomplete="off">
    <h2 id="dlg-title">${item ? 'Edit planned item' : 'Add planned item'}</h2>
    <label class="field">Name<input name="name" maxlength="80" required value="${esc(item?.name || '')}"></label>
    <label class="field">Amount<input name="amt" inputmode="decimal" required value="${esc(String(item?.amt ?? ''))}"></label>
    <label class="field">Date<input name="date" type="date" required readonly value="${esc(itemDate)}"></label>
    <p class="err" id="err" role="alert"></p>
    <div class="actions"><button type="button" class="ghost" id="cancel">Cancel</button><button class="primary">Save</button></div></form>`;
  const form = $('#plan-form');
  $('#cancel').onclick = () => { closeDlg(); openCategoryDialog(catId, week); };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const d = new FormData(form);
    const name = String(d.get('name') || '').trim().slice(0, 80);
    const amt = parseAmount(d.get('amt'));
    const dateValue = String(d.get('date') || '');
    const err = $('#err');
    if (!name) { err.textContent = 'Enter what you plan to buy.'; return; }
    if (amt === null) { err.textContent = 'Enter a positive amount with at most 2 decimals.'; return; }
    if (!validDate(dateValue)) { err.textContent = 'Enter a valid date.'; return; }
    const currentPlanned = plannedFor(state, week, catId);
    const base = currentPlanned - (item ? num(item.amt) : 0);
    const spent = sum(expensesForPeriod(state.expenses, week, 'week', state.weekStart).filter(e => e.cat === catId));
    if (base + spent + amt > allocation && !(await askConfirm(`This will put ${catName(state, catId)} over its ${fmtText(allocation)} allocation.`, { confirmLabel: 'Save anyway' }))) return;
    const items = [...(plan.items || [])];
    if (itemId) {
      const idx = items.findIndex(x => x.id === itemId);
      if (idx >= 0) items[idx] = { ...items[idx], name, amt, date: dateValue };
    } else {
      items.push({ id: uid(), name, amt, date: dateValue, status: 'planned' });
    }
    const plans = clone(state.plans || {});
    plans[week] = { ...(plans[week] || {}), [catId]: { active: true, items } };
    if (commit({ ...state, plans }, item ? 'Plan updated' : 'Plan added')) { closeDlg(); openCategoryDialog(catId, week); }
  };
  dlg.showModal();
  form.elements.name.focus();
}

function openMarkPlan(week, catId, itemId) {
  const found = planItemById(state, itemId);
  if (!found || found.item.status === 'bought') return;
  const { item } = found;
  markDlg.innerHTML = `<form id="mark-form" autocomplete="off">
    <h2 id="mark-title">Mark planned expense</h2>
    <p class="note">${esc(item.name)} · planned ${fmt(item.amt)}</p>
    <label class="field">Amount<input name="amt" inputmode="decimal" required value="${esc(String(item.amt))}"></label>
    <label class="field">Planned date<input name="date" type="date" required readonly value="${esc(item.date)}"></label>
    <p class="err" id="mark-err" role="alert"></p>
    <div class="actions"><button type="button" class="ghost" id="mark-cancel">Cancel</button><button class="primary">Mark as bought</button></div></form>`;
  const form = $('#mark-form');
  $('#mark-cancel').onclick = () => markDlg.close();
  form.onsubmit = async ev => {
    ev.preventDefault();
    const d = new FormData(form);
    const amt = parseAmount(d.get('amt'));
    const dateValue = String(d.get('date') || '');
    const err = $('#mark-err');
    if (amt === null) { err.textContent = 'Enter a positive amount with at most 2 decimals.'; return; }
    if (dateValue !== item.date) { err.textContent = 'Date cannot differ from the planned day.'; return; }
    const allocation = allocationFor(state, found.cat, found.week, 'week');
    const currentPlanned = plannedFor(state, found.week, found.cat);
    const spent = sum(expensesForPeriod(state.expenses, found.week, 'week', state.weekStart).filter(e => e.cat === found.cat));
    const committed = round2(currentPlanned - num(item.amt) + spent + amt);
    if (committed > allocation && !(await askConfirm(`This will put ${catName(state, found.cat)} over its ${fmtText(allocation)} allocation.`, { confirmLabel: 'Mark as bought' }))) return;
    const expenseId = uid();
    const plans = clone(state.plans || {});
    const plan = plans[found.week]?.[found.cat];
    if (plan) {
      plan.items = plan.items.map(x => x.id === itemId
        ? { ...x, status: 'bought', actualAmt: amt, actualDate: dateValue, expenseId }
        : x);
    }
    const expense = { id: expenseId, cat: found.cat, amt, note: item.name, date: item.date, type: 'expense', planId: itemId };
    if (commit({ ...state, expenses: [...state.expenses, expense], plans }, 'Marked bought')) {
      markDlg.close();
      openCategoryDialog(found.cat, found.week);
    }
  };
  markDlg.showModal();
  form.elements.amt.focus();
}

async function copyLastWeek(week, catId) {
  const previous = shiftPeriod(week, -1, 'week', state.weekStart);
  const current = planFor(state, week, catId);
  if (current?.items?.length) return;
  const prev = planFor(state, previous, catId);
  if (!prev?.items?.length) return;
  if (!(await askConfirm('Copy last week’s items as planned? Only name and amount are copied.', { confirmLabel: 'Copy' }))) return;
  const items = prev.items.map(item => {
    const offsetMs = new Date(`${item.date}T00:00:00`) - new Date(`${previous}T00:00:00`);
    const offset = Math.max(0, Math.min(6, Math.round(offsetMs / 86400000)));
    return { id: uid(), name: item.name, amt: item.amt, date: addDays(week, offset), status: 'planned' };
  });
  const plans = clone(state.plans || {});
  plans[week] = { ...(plans[week] || {}), [catId]: { active: true, items } };
  commit({ ...state, plans }, 'Copied last week');
}

function openExpense(id, preCat, forceManual = false) {
  const e = id ? state.expenses.find(x => x.id === id) : null;
  let manualOverride = forceManual;
  const cat = e ? e.cat : (preCat === undefined || preCat === null ? (state.categories[0] || {}).id || '' : preCat === '__none__' ? '' : preCat);
  const date = e ? e.date : defaultDateForPeriod(view, period, state.weekStart);
  const type = e?.type === 'refund' ? 'refund' : 'expense';
  dlg.innerHTML = `<form id="f" autocomplete="off" noValidate>
    <h2 id="dlg-title">${e ? 'Edit expense' : 'Add expense'}</h2>
    <p class="err" id="err" role="alert"></p>
    <div class="chips cat-picker" role="radiogroup" aria-label="Category">
      <label class="chip" data-cat-id=""><input type="radio" name="cat" value="" ${cat === '' ? 'checked' : ''}><span>Uncategorised</span></label>
      ${state.categories.map(c => `<label class="chip" data-cat-id="${esc(c.id)}"><input type="radio" name="cat" value="${esc(c.id)}" ${c.id === cat ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}
    </div>
    <div id="normal-fields">
      <label class="big"><span aria-hidden="true">${esc(state.currency)}</span><input name="amt" aria-label="Amount" inputmode="decimal" required value="${e ? esc(String(e.amt)) : ''}"></label>
      <div class="seg" role="radiogroup" aria-label="Entry type">
        <label class="chip"><input type="radio" name="type" value="expense" ${type === 'expense' ? 'checked' : ''}><span>Expense</span></label>
        <label class="chip"><input type="radio" name="type" value="refund" ${type === 'refund' ? 'checked' : ''}><span>Refund</span></label>
      </div>
      <input name="note" placeholder="Note (optional)" maxlength="80" aria-label="Note" value="${esc(e?.note || '')}">
      <label class="field">Date<input name="date" type="date" aria-label="Date" required value="${esc(date)}"${e?.planId ? ' readonly' : ''}></label>
    </div>
    <div id="planned-fields" hidden>
      <p class="note" id="planned-head" aria-live="polite"></p>
      <div id="planned-list"></div>
      <button type="button" class="ghost" id="log-else">Log something else</button>
    </div>
    <div id="plan-warning" class="warnbox" hidden></div>
    <div class="actions">
      ${e ? '<button type="button" class="danger" id="del">Delete</button>' : ''}
      <button type="button" class="ghost" id="cancel">Cancel</button>
      <button class="primary" id="save">Save</button>
    </div></form>`;
  const f = $('#f');
  const amt = f.elements.amt;
  const err = () => $('#err');
  const normal = $('#normal-fields');
  const plannedBox = $('#planned-fields');
  const plannedHead = $('#planned-head');
  const plannedList = $('#planned-list');
  const saveButton = $('#save');
  const warnBox = $('#plan-warning');
  const dateInput = f.elements.date;
  $('#cancel').onclick = closeDlg;

  const selectedCat = () => f.querySelector('input[name=cat]:checked')?.value ?? '';
  const selectedPlan = () => plannedExpenseFor(state, dateInput.value, selectedCat(), state.weekStart);
  const weekForDate = () => weekStartFor(dateInput.value, state.weekStart);
  const plannedMode = () => !e && !manualOverride && selectedPlan().active;
  const showPlanned = () => {
    const isPlanned = plannedMode();
    normal.hidden = isPlanned;
    plannedBox.hidden = !isPlanned;
    saveButton.hidden = isPlanned;
    warnBox.hidden = true;
    if (!isPlanned) return;
    const catId = selectedCat();
    const items = selectedPlan().items;
    plannedHead.textContent = `This is a planned category · ${catName(state, catId)} planned for ${formatDayLabel(dateInput.value)}`;
    plannedList.innerHTML = items.length
      ? items.map(item => `<div class="plan-item"><div class="plan-item-main"><span>${esc(item.name)}</span><small>${fmt(item.amt)}${item.status === 'bought' ? ` · paid ${fmt(item.actualAmt)}` : ''}</small></div>${item.status === 'bought' ? '<span class="plan-status">Bought</span>' : `<button type="button" class="ghost" data-mark-plan="${esc(item.id)}">Mark planned expense</button>`}</div>`).join('')
      : '<p class="empty sm">Nothing planned for this day.</p>';
  };
  const showPlanWarning = match => {
    warnBox.hidden = false;
    warnBox.innerHTML = `<p>${match
      ? `This matches <b>${esc(match.name)}</b> — ${fmt(match.amt)}. If you bought it, mark it as bought instead so it isn’t counted twice.`
      : 'This is outside the weekly plan for this category. It will still count against the allocation.'}</p>
      <div class="actions compact">
        ${match ? `<button type="button" class="primary" id="warn-mark">Mark ${esc(match.name)}</button>` : ''}
        <button type="button" class="ghost" id="warn-log">Log anyway</button>
        <button type="button" class="ghost" id="warn-cancel">Cancel</button>
      </div>`;
    $('#warn-log').onclick = () => { warnBox.hidden = true; saveExpense(true); };
    $('#warn-cancel').onclick = () => { warnBox.hidden = true; };
    if (match) $('#warn-mark').onclick = () => { warnBox.hidden = true; openMarkPlan(weekForDate(), selectedCat(), match.id); };
  };
  const saveExpense = force => {
    if (plannedMode()) return;
    err().textContent = '';
    amt.removeAttribute('aria-invalid');
    const d = new FormData(f);
    const amount = parseAmount(d.get('amt'));
    if (amount === null) {
      err().textContent = 'Enter a positive amount with at most 2 decimals.';
      amt.setAttribute('aria-invalid', 'true'); amt.focus(); return;
    }
    const dateValue = String(d.get('date') || '');
    if (!validDate(dateValue)) {
      err().textContent = 'Enter a valid date.';
      dateInput.setAttribute('aria-invalid', 'true'); dateInput.focus(); return;
    }
    const rec = {
      cat: String(d.get('cat') || ''), amt: amount,
      note: String(d.get('note') || '').trim().slice(0, 80), date: dateValue,
      type: d.get('type') === 'refund' ? 'refund' : 'expense'
    };
    const weekForExpense = weekStartFor(dateValue, state.weekStart);
    const manualPlanned = !e && manualOverride && planIsActive(state, weekForExpense, rec.cat);
    if (manualPlanned && !force) {
      const match = planItemsFor(state, weekForExpense, rec.cat, dateValue)
        .find(item => item.status !== 'bought' && item.amt === rec.amt);
      showPlanWarning(match);
      return;
    }
    if (e) {
      const updated = { ...e, ...rec };
      let next = { ...state, expenses: state.expenses.map(x => x.id === e.id ? updated : x) };
      if (e.planId) {
        const plans = clone(state.plans || {});
        const found = planItemById(state, e.planId);
        if (found && plans[found.week]?.[found.cat]) {
          const plan = plans[found.week][found.cat];
          plan.items = plan.items.map(item => item.id === e.planId
            ? { ...item, actualAmt: updated.amt, actualDate: updated.date }
            : item);
        }
        next.plans = plans;
      }
      if (commit(next, 'Expense saved')) closeDlg();
    } else {
      const next = { ...state, expenses: [...state.expenses, { id: uid(), ...rec }] };
      if (commit(next, 'Expense added')) closeDlg();
    }
  };

  if (e) $('#del').onclick = async () => {
    if (!(await askConfirm('Delete this expense?', { confirmLabel: 'Delete', danger: true }))) return;
    const next = { ...state, expenses: state.expenses.filter(x => x.id !== e.id) };
    if (e.planId) {
      const plans = clone(state.plans || {});
      const found = planItemById(state, e.planId);
      if (found && plans[found.week]?.[found.cat]) {
        const plan = plans[found.week][found.cat];
        plan.items = plan.items.map(item => item.id === e.planId
          ? { id: item.id, name: item.name, amt: item.amt, date: item.date, status: 'planned' }
          : item);
      }
      next.plans = plans;
    }
    if (e.recurringId) {
      const rec = state.recurring.find(r => r.id === e.recurringId);
      const skip = rec?.freq === 'week' ? e.date : e.date.slice(0, 7);
      next.recurringSkips = { ...state.recurringSkips, [e.recurringId]: [...new Set([...(state.recurringSkips[e.recurringId] || []), skip])] };
    }
    if (commit(next, 'Expense deleted')) closeDlg();
  };

  $('#log-else').onclick = () => { manualOverride = true; warnBox.hidden = true; showPlanned(); amt.focus(); };
  plannedList.onclick = ev => {
    const b = ev.target.closest('[data-mark-plan]');
    if (b) openMarkPlan(weekForDate(), selectedCat(), b.dataset.markPlan);
  };
  f.addEventListener('change', ev => {
    if (ev.target?.name === 'cat') manualOverride = false;
    showPlanned();
  });
  f.addEventListener('input', ev => { if (ev.target === dateInput) showPlanned(); });
  f.onsubmit = ev => { ev.preventDefault(); saveExpense(false); };
  dlg.showModal();
  showPlanned();
  if (!e && !plannedMode()) amt.focus();
}

function openPeriodPicker() {
  const isWeek = period === 'week';
  dlg.innerHTML = `<form id="m" autocomplete="off">
    <h2 id="dlg-title">Go to ${isWeek ? 'week' : 'month'}</h2>
    <label class="field">${isWeek ? 'Any date in the week' : 'Month'}<input name="m" type="${isWeek ? 'date' : 'month'}" required value="${esc(view)}"></label>
    <p class="err" id="err" role="alert"></p>
    <div class="actions"><button type="button" class="ghost" id="cancel">Cancel</button><button class="primary">Go</button></div>
  </form>`;
  $('#cancel').onclick = closeDlg;
  $('#m').onsubmit = ev => {
    ev.preventDefault();
    const value = String(new FormData($('#m')).get('m') || '');
    if (isWeek) {
      if (!validDate(value)) { $('#err').textContent = 'Enter a valid date.'; return; }
      view = weekStartFor(value, state.weekStart);
      ensureWeek(view);
    } else {
      if (!/^\d{4}-\d{2}$/.test(value)) { $('#err').textContent = 'Use YYYY-MM.'; return; }
      view = value;
      ensureMonth(view);
    }
    views[period] = view; activeCat = null; historyLimit = 30;
    closeDlg(); render();
  };
  dlg.showModal();
}

function openPay() {
  const label = period === 'week' ? 'week' : 'month';
  const incomeKey = period === 'week' ? 'weekly' : 'monthly';
  const defaultKey = period === 'week' ? 'weeklyDefault' : 'monthlyDefault';
  const current = payFor(state, view, period, state.weekStart);
  const hasExplicit = hasOwn(state.income?.[incomeKey], view);
  const hasDefault = state.income?.[defaultKey] !== null && state.income?.[defaultKey] !== undefined;
  const hasValue = hasExplicit || hasDefault;
  const shownValue = hasExplicit ? state.income[incomeKey][view] : hasDefault ? current : '';
  dlg.innerHTML = `<form id="p" autocomplete="off">
    <h2 id="dlg-title">Set Budget</h2>
    <p class="note">Enter exactly what you were paid. Not set falls back to the default; the app budget shows 0 if both are unset.</p>
    <label class="big"><span aria-hidden="true">${esc(state.currency)}</span><input name="amt" aria-label="Budget amount" inputmode="decimal" placeholder="Not set" value="${shownValue === null || shownValue === undefined || shownValue === '' ? '' : esc(String(shownValue))}"></label>
    <p class="err" id="err" role="alert"></p>
    <label class="switch-row"><span>Also use this as the default for future ${label}s</span><button type="button" class="switch" role="switch" aria-checked="false" id="as-default-switch" aria-label="Use as default"><span class="track"></span></button><input type="hidden" name="asDefault" value="0"></label>
    <div class="actions">
      <button type="button" class="ghost" id="clearpay">Clear this ${label}</button>
      <button type="button" class="ghost" id="cancel">Cancel</button>
      <button class="primary">Save budget</button>
    </div></form>`;
  const form = $('#p');
  const err = $('#err');
  $('#cancel').onclick = closeDlg;
  $('#as-default-switch').onclick = () => {
    const sw = $('#as-default-switch');
    const on = sw.getAttribute('aria-checked') === 'true';
    sw.setAttribute('aria-checked', String(!on));
    sw.classList.toggle('on', !on);
    form.querySelector('input[name=asDefault]').value = on ? '0' : '1';
  };
  $('#clearpay').onclick = async () => {
    if (!(await askConfirm(`Clear the recorded pay for this ${label} and use the default?`, { confirmLabel: 'Clear', danger: true }))) return;
    const income = clone(state.income);
    delete income[incomeKey][view];
    if (commit({ ...state, income }, 'Budget cleared')) closeDlg();
  };
  form.onsubmit = ev => {
    ev.preventDefault();
    err.textContent = '';
    const d = new FormData(form);
    const raw = String(d.get('amt') || '').trim();
    const amount = raw === '' ? null : parseLimit(raw);
    if (raw !== '' && amount === null) { err.textContent = 'Enter 0 or a positive amount with at most 2 decimals.'; form.elements.amt.focus(); return; }
    const income = clone(state.income);
    const asDefault = d.get('asDefault') === '1';
    if (asDefault) {
      income[defaultKey] = amount;
      delete income[incomeKey][view];
    } else if (amount === null) {
      delete income[incomeKey][view];
    } else {
      income[incomeKey][view] = amount;
    }
    if (commit({ ...state, income }, asDefault ? 'Default budget saved' : 'Budget saved')) closeDlg();
  };
  dlg.showModal();
  form.elements.amt.focus();
}

function openAllocate() {
  const key = view;
  const budget = periodBudget(state, key, period, state.weekStart);
  let cats = state.categories.map(c => ({
    id: c.id, name: c.name,
    amount: hasAllocation(state, c.id, key, period) ? allocationFor(state, c.id, key, period) : null
  }));
  const draw = () => {
    dlg.innerHTML = `<form id="a" autocomplete="off">
      <h2 id="dlg-title">Allocate this ${period}</h2>
      <p class="note">Budget: <b>${fmt(budget)}</b>. Unallocated: <b id="alloc-left"></b></p>
      <p class="err" id="err" role="alert"></p>
      <div>${cats.map(c => `<div class="crow" data-id="${esc(c.id)}">
        <span>${esc(c.name)}</span>
        <input class="a" aria-label="Allocate to ${esc(c.name)}" inputmode="decimal" placeholder="Not set" value="${c.amount === null || c.amount === undefined ? '' : esc(String(c.amount))}">
      </div>`).join('')}</div>
      <div class="actions">
        <button type="button" class="ghost" id="use-limits">Use my limits as targets</button>
        <button type="button" class="ghost" id="clearalloc">Clear</button>
        <button type="button" class="ghost" id="cancel">Cancel</button>
        <button class="primary">Save</button>
      </div></form>`;
    const form = $('#a');
    const rows = () => [...dlg.querySelectorAll('.crow')].map(r => ({ id: r.dataset.id, input: r.querySelector('.a') }));
    const refresh = () => {
      const used = rows().reduce((total, r) => total + num(parseLimit(r.input.value)), 0);
      $('#alloc-left').textContent = fmt(Math.max(0, round2(budget - used)));
    };
    rows().forEach(r => r.input.addEventListener('input', refresh));
    refresh();
    $('#cancel').onclick = closeDlg;
    $('#use-limits').onclick = () => {
      cats = state.categories.map(c => ({ id: c.id, name: c.name, amount: limitFor(state, c.id, key, period, state.weekStart) }));
      draw();
    };
    $('#clearalloc').onclick = () => {
      cats = state.categories.map(c => ({ id: c.id, name: c.name, amount: null }));
      draw();
    };
    form.onsubmit = ev => {
      ev.preventDefault();
      const nextCats = [];
      for (const r of rows()) {
        const raw = r.input.value.trim();
        const amount = raw === '' ? null : parseLimit(raw);
        if (raw !== '' && amount === null) { $('#err').textContent = 'Use 0 or positive amounts with at most 2 decimals.'; return; }
        nextCats.push({ id: r.id, amount });
      }
      const row = Object.fromEntries(nextCats.filter(c => c.amount !== null).map(c => [c.id, c.amount]));
      const allocations = clone(state.allocations);
      if (nextCats.some(c => c.amount !== null)) allocations[period][key] = row;
      else delete allocations[period][key];
      if (commit({ ...state, allocations }, 'Allocations saved')) closeDlg();
    };
  };
  draw();
  dlg.showModal();
}

function scopeOptions(selectedPeriod = period, weekStart = state.weekStart) {
  if (selectedPeriod === 'week') {
    const weeks = new Set([weekStartFor(todayStr(), weekStart)]);
    state.expenses.forEach(e => { const w = weekStartFor(e.date, weekStart); if (w) weeks.add(w); });
    return ['<option value="default">Default (all weeks)</option>',
      ...[...weeks].sort().reverse().slice(0, 26).map(w => `<option value="${w}">${esc(periodLabel(w, 'week'))}</option>`)].join('');
  }
  const months = new Set([ym(new Date())]);
  state.expenses.forEach(e => months.add(e.date.slice(0, 7)));
  return ['<option value="default">Default (all months)</option>',
    ...[...months].sort().reverse().slice(0, 24).map(m => `<option value="${m}">${esc(periodLabel(m, 'month'))}</option>`)].join('');
}

function openSettings() {
  let scope = 'default';
  const draft = {
    currency: state.currency, rollover: state.rollover,
    period: state.period, weekStart: state.weekStart, theme: state.theme,
    weeklyDefault: state.income.weeklyDefault, monthlyDefault: state.income.monthlyDefault,
    weeklyLimits: { ...state.weeklyLimits }, weekOverrides: clone(state.weekOverrides),
    cats: state.categories.map(c => ({ ...c, limit: limitFor(state, c.id, view, period, state.weekStart) }))
  };
  const sync = () => {
    const form = $('#s');
    if (form) {
      draft.currency = form.elements.cur.value;
      draft.rollover = form.elements.rollover.value === '1';
      draft.period = form.elements.period.value;
      draft.weekStart = Number(form.elements.weekStart.value);
      draft.theme = dlg.querySelector('.theme.on')?.dataset.theme || state.theme;
      draft.weeklyDefault = form.elements.weeklyDefault.value;
      draft.monthlyDefault = form.elements.monthlyDefault.value;
    }
    const rows = [...dlg.querySelectorAll('.crow')];
    if (rows.length) draft.cats = rows.map(r => ({ id: r.dataset.id, name: r.querySelector('.n').value, limit: r.querySelector('.l').value }));
  };
  const reloadCats = () => {
    draft.cats = state.categories.map(c => ({
      ...c,
      name: draft.cats.find(x => x.id === c.id)?.name ?? c.name,
      limit: limitFor(state, c.id, view, draft.period, draft.weekStart)
    }));
  };
  const draw = () => {
    dlg.innerHTML = `<form id="s" autocomplete="off">
      <h2 id="dlg-title">Settings</h2>
      <p class="err" id="serr" role="alert"></p>
      <label class="field">Currency symbol<input name="cur" maxlength="4" value="${esc(draft.currency)}"></label>
      <label class="field"><span>Default view</span><select name="period" id="period-set"><option value="week" ${draft.period === 'week' ? 'selected' : ''}>Weekly</option><option value="month" ${draft.period === 'month' ? 'selected' : ''}>Monthly</option></select></label>
      <label class="field"><span>Week starts on</span><select name="weekStart" id="weekstart">${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((name, i) => `<option value="${i}" ${draft.weekStart === i ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
      <h3>Pay defaults</h3>
      <label class="field">Weekly pay default<input name="weeklyDefault" inputmode="decimal" placeholder="Not set" value="${draft.weeklyDefault === null || draft.weeklyDefault === undefined ? '' : esc(String(draft.weeklyDefault))}"></label>
      <label class="field">Monthly pay default<input name="monthlyDefault" inputmode="decimal" placeholder="Not set" value="${draft.monthlyDefault === null || draft.monthlyDefault === undefined ? '' : esc(String(draft.monthlyDefault))}"></label>
      <p class="note">Exact pay for a ${draft.period} can be set from the “Set Budget” button on the budget screen. A monthly default is used only when no weekly pay/default exists.</p>
      <label class="field"><span>${draft.period === 'week' ? 'Weekly limits for' : 'Monthly limits for'}</span><select name="scope" id="scope">${scopeOptions(draft.period, draft.weekStart)}</select></label>
      <h3>${draft.period === 'week' ? 'Weekly limits' : 'Monthly limits'}</h3>
      <div>${draft.cats.map(c => `<div class="crow" data-id="${esc(c.id)}">
        <input class="n" aria-label="Category name" maxlength="24" value="${esc(c.name)}">
        <input class="l" aria-label="${draft.period === 'week' ? 'Weekly' : 'Monthly'} limit" inputmode="decimal" placeholder="Not set" value="${c.limit === null || c.limit === undefined ? '' : esc(String(c.limit))}">
        <button type="button" class="x" aria-label="Remove ${esc(c.name)}">&times;</button></div>`).join('')}</div>
      <button type="button" class="ghost" id="addcat">Add category</button>
      <label class="switch-row"><span>Default: roll unused budget into next ${draft.period} (you can still choose Invest in each period)</span><button type="button" class="switch${draft.rollover ? ' on' : ''}" role="switch" aria-checked="${draft.rollover}" id="rollover-switch" aria-label="Roll unused budget"><span class="track"></span></button><input type="hidden" name="rollover" value="${draft.rollover ? '1' : '0'}"></label>
      <h3>Recurring</h3>
      ${state.recurring.length ? state.recurring.map(r => {
        const when = r.freq === 'week'
          ? `weekly on ${new Date(`${r.startDate}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}`
          : `monthly on day ${r.day}`;
        return `<div class="listrow"><span>${esc(catName(state, r.cat))} · ${fmt(r.amt)} · ${when}</span><button type="button" data-delrec="${esc(r.id)}" aria-label="Remove recurring entry">&times;</button></div>`;
      }).join('') : '<p class="note">Use the repeat switch when adding an expense.</p>'}
      <h3>Guide</h3>
      <div class="actions" style="margin-top:0;justify-content:flex-start">
        <button type="button" class="ghost" id="replay-tut">Replay tutorial</button>
        <button type="button" class="ghost" id="help">Help</button>
      </div>
      <h3>Data</h3>
      <div class="actions" style="margin-top:0;justify-content:flex-start">
        <button type="button" class="ghost" id="exp">Export</button>
        <button type="button" class="ghost" id="csv">CSV (this ${draft.period})</button>
        <button type="button" class="ghost" id="imp">Import</button>
        <button type="button" class="danger" id="wipe" style="margin-right:0">Erase all</button>
      </div>
      <p class="note">Everything stays on this device. Export a backup now and then.</p>
      <h3>Theme</h3>
      <div class="themes">${THEMES.map(t => {
        const on = draft.theme === t.id;
        return `<button type="button" class="theme${on ? ' on' : ''}" data-theme="${esc(t.id)}" aria-pressed="${on}">
          <span class="theme-name">${esc(t.name)}</span>
          <span class="theme-note">${esc(t.note)}</span>
          <span class="swatches" aria-label="${esc(t.name)} colors">${themeSwatches(t).map(([label, color]) => `<i title="${esc(label)}: ${esc(color)}" style="--swatch:${esc(color)}"></i>`).join('')}</span>
        </button>`;
      }).join('')}</div>
      <div class="actions settings-actions"><button type="button" class="ghost" id="cancel">Cancel</button><button class="primary">Save</button></div>
    </form>`;
    $('#scope').value = scope;
    $('#cancel').onclick = closeDlg;
    dlg.addEventListener('close', () => applyTheme(document.documentElement, state.theme), { once: true });
    dlg.querySelectorAll('.theme').forEach(b => b.onclick = () => {
      sync();
      draft.theme = b.dataset.theme;
      applyTheme(document.documentElement, draft.theme);
      dlg.querySelectorAll('.theme').forEach(x => {
        const on = x.dataset.theme === draft.theme;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
    });
    $('#rollover-switch').onclick = () => {
      const sw = $('#rollover-switch');
      const on = sw.getAttribute('aria-checked') === 'true';
      sw.setAttribute('aria-checked', String(!on));
      sw.classList.toggle('on', !on);
      dlg.querySelector('input[name=rollover]').value = on ? '0' : '1';
      draft.rollover = !on;
    };
    $('#replay-tut').onclick = () => { sync(); closeDlg(); openTutorial(); };
    $('#help').onclick = () => { sync(); closeDlg(); openHelp(); };
    $('#period-set').onchange = ev => { sync(); draft.period = ev.target.value; scope = 'default'; reloadCats(); draw(); };
    $('#weekstart').onchange = ev => {
      sync();
      draft.weekStart = Number(ev.target.value);
      views.week = weekStartFor(todayStr(), draft.weekStart);
      scope = 'default'; reloadCats(); draw();
    };
    $('#scope').onchange = ev => { sync(); scope = ev.target.value; reloadCats(); draw(); };
    $('#addcat').onclick = () => {
      sync(); draft.cats.push({ id: uid(), name: '', limit: null }); draw();
      const names = dlg.querySelectorAll('.crow .n'); names[names.length - 1].focus();
    };
    dlg.querySelectorAll('.crow .x').forEach(b => b.onclick = async () => {
      sync();
      const id = b.parentElement.dataset.id;
      const used = state.expenses.filter(e => e.cat === id).length;
      if (used && !(await askConfirm(`${used} expense${used > 1 ? 's' : ''} use this category and will show as Uncategorised.`, { confirmLabel: 'Remove', danger: true }))) return;
      draft.cats = draft.cats.filter(c => c.id !== id); draw();
    });
    dlg.querySelectorAll('[data-delrec]').forEach(b => b.onclick = async () => {
      if (!(await askConfirm('Stop this recurring entry? Existing expenses stay.', { confirmLabel: 'Stop it', danger: true }))) return;
      const id = b.dataset.delrec;
      const skips = { ...state.recurringSkips }; delete skips[id];
      if (commit({ ...state, recurring: state.recurring.filter(r => r.id !== id), recurringSkips: skips }, 'Recurring entry removed')) { closeDlg(); openSettings(); }
    });
    $('#exp').onclick = () => exportData();
    $('#csv').onclick = () => {
      const ex = expensesForPeriod(state.expenses, view, period, state.weekStart);
      download(new Blob([csvFor(ex, state)], { type: 'text/csv;charset=utf-8' }), `ceiling-${view}.csv`);
      toast('CSV exported');
    };
    $('#imp').onclick = () => { closeDlg(); $('#file').click(); };
    $('#wipe').onclick = () => {
      if ($('#wipe-box')) return;
      const box = document.createElement('div');
      box.id = 'wipe-box';
      box.innerHTML = '<p class="note">Type ERASE to confirm.</p><input id="wipe-text" aria-label="Type ERASE to confirm"><button type="button" class="danger" id="wipe-go" disabled>Erase everything</button>';
      $('#wipe').after(box);
      $('#wipe-text').oninput = () => { $('#wipe-go').disabled = $('#wipe-text').value.trim() !== 'ERASE'; };
      $('#wipe-go').onclick = () => { if (commitReset(defaults(), 'Everything erased')) closeDlg(); };
    };
    $('#s').onsubmit = ev => {
      ev.preventDefault(); sync();
      $('#serr').textContent = '';
      const currency = String(draft.currency || '').trim().slice(0, 4) || '₦';
      const weeklyRaw = String(draft.weeklyDefault ?? '').trim();
      const monthlyRaw = String(draft.monthlyDefault ?? '').trim();
      const weeklyDefault = weeklyRaw === '' ? null : parseLimit(weeklyRaw);
      const monthlyDefault = monthlyRaw === '' ? null : parseLimit(monthlyRaw);
      if ((weeklyRaw !== '' && weeklyDefault === null) || (monthlyRaw !== '' && monthlyDefault === null)) {
        $('#serr').textContent = 'Pay defaults must be not set, 0 or positive numbers with at most 2 decimals.'; return;
      }
      const cats = [];
      for (const c of draft.cats) {
        const name = String(c.name || '').trim().slice(0, 24);
        if (!name) continue;
        const rawLimit = String(c.limit ?? '').trim();
        const limit = rawLimit === '' ? null : parseLimit(rawLimit);
        if (rawLimit !== '' && limit === null) { $('#serr').textContent = 'Limits must be not set, 0 or positive numbers with at most 2 decimals.'; return; }
        cats.push({ id: c.id, name, limit });
      }
      const ids = new Set(cats.map(c => c.id));
      const next = {
        ...state, currency, categories: cats, rollover: !!draft.rollover,
        period: draft.period, weekStart: draft.weekStart, theme: draft.theme,
        income: { ...state.income, weeklyDefault, monthlyDefault },
        monthLimits: { ...state.monthLimits },
        weeklyLimits: Object.fromEntries(Object.entries(draft.weeklyLimits).filter(([id]) => ids.has(id))),
        weekOverrides: clone(draft.weekOverrides)
      };
      for (const key of Object.keys(next.monthLimits)) {
        for (const id of Object.keys(next.monthLimits[key])) if (!ids.has(id)) delete next.monthLimits[key][id];
      }
      for (const key of Object.keys(next.weekOverrides)) {
        for (const id of Object.keys(next.weekOverrides[key])) if (!ids.has(id)) delete next.weekOverrides[key][id];
      }
      const values = Object.fromEntries(cats.map(c => [c.id, c.limit]));
      if (draft.period === 'week') {
        if (scope === 'default') Object.assign(next.weeklyLimits, values);
        else next.weekOverrides[scope] = { ...(next.weekOverrides[scope] || {}), ...values };
      } else if (scope !== 'default') {
        next.monthLimits[scope] = { ...(next.monthLimits[scope] || {}), ...values };
      }
      if (commitPrefs(next, 'Settings saved')) closeDlg();
    };
  };
  draw();
  dlg.showModal();
}

const TUTORIAL_STEPS = [
  {
    title: 'Pick a week or month',
    body: '<p><b>Weekly</b> comes first and is selected by default. <b>Monthly</b> is still there if you want it.</p><p>Use <b>‹ / ›</b> to move back or forward. Tap the date label to jump. Tap the <b>◎ button</b> to return to the current week or month.</p>'
  },
  {
    title: 'Set your budget',
    body: '<p><b>Set Budget</b> records exactly what you were paid. <b>Allocate</b> splits money between categories.</p><p>Money starts <b>unallocated</b>, and anything left over stays visible. Choose <b>Invest in savings</b> or <b>Roll over</b> for the remainder.</p><p>Optional money that is not set shows <b>Not Set (-)</b>. The total budget shows <b>0</b> until you set it.</p>'
  },
  {
    title: 'Plan a weekly category',
    body: '<p>This is <b>Weekly view</b> only. Tap a category, choose how much money is allocated, then turn on <b>Plan mode</b> with the slider.</p><p>Add things to each day. You can add several items to one day. The app shows what is left and what fits each day.</p><p><b>Mark</b> checks off something planned. It lets you change the amount first. <b>Log something else</b> adds anything unplanned. Manual logging still works.</p>'
  },
  {
    title: 'Change your defaults',
    body: '<p>Settings lets you choose: <b>default view</b>, <b>week starts on</b>, <b>currency symbol</b>, <b>category names</b>, <b>weekly and monthly limits</b>, <b>weekly pay default</b>, <b>monthly pay default</b>, <b>roll unused money over</b>, <b>recurring entries</b>, and <b>theme</b>.</p><p>You can also change pay, allocation, and limits for a specific period. Full details are in <b>Help</b>.</p>'
  }
];

function openTutorial() {
  let step = 0;
  dlg.addEventListener('close', () => {
    if (state.tutorialDone) return;
    const next = { ...state, tutorialDone: true };
    if (persist(next)) state = next;
  }, { once: true });
  const draw = () => {
    const current = TUTORIAL_STEPS[step];
    dlg.innerHTML = `<form id="tut" autocomplete="off">
      <h2 id="dlg-title">Welcome to Ceiling</h2>
      <p class="note">Step ${step + 1} of ${TUTORIAL_STEPS.length}</p>
      <div class="tut-step"><h3>${esc(current.title)}</h3>${current.body}</div>
      <div class="actions">
        <button type="button" class="ghost" id="tut-help">Help</button>
        ${step ? '<button type="button" class="ghost" id="tut-back">Back</button>' : ''}
        <button type="button" class="primary" id="tut-next">${step === TUTORIAL_STEPS.length - 1 ? 'Done' : 'Next'}</button>
      </div>
    </form>`;
    $('#tut-help').onclick = () => { closeDlg(); openHelp(); };
    if ($('#tut-back')) $('#tut-back').onclick = () => { step--; draw(); };
    $('#tut-next').onclick = () => {
      if (step === TUTORIAL_STEPS.length - 1) closeDlg();
      else { step++; draw(); }
    };
  };
  draw();
  dlg.showModal();
}

function openHelp() {
  dlg.innerHTML = `<form id="helpdlg" autocomplete="off">
    <h2 id="dlg-title">Help</h2>
    <p class="note">Anything not in the quick tutorial is here.</p>
    <details open><summary>Logging expenses</summary><p>Tap <b>+ Add expense</b> to log one. Tap any row in History to edit or delete it. Mark a refund to subtract it. Manual logging is always allowed; planned categories show today’s plan first and allow unplanned entries with a warning.</p></details>
    <details open><summary>Weekly planning</summary><p>Only in <b>Weekly</b> view, tap a category and turn on <b>Plan mode</b> with the slider. The category dialog is not full-screen; it shows name, week switcher, editable allocated amount, planned/spent/left, plan slider, and quick-add in manual mode. No history is duplicated. You must allocate money to the category first. Add name + amount items to any day; breakfast, lunch and dinner can be separate. <b>Allocated / Planned / Spent / Left</b> shows what fits. The daily max starts as allocation ÷ remaining days, then becomes remaining ÷ unplanned days left as days are planned or bought. <b>Mark</b> opens editable amount with readonly planned date and creates the real expense; planned + spent warns over budget but allows it. <b>Log something else</b> lets unplanned spending in, with an outside-plan warning and a same-day same-amount match check. Switching to manual deletes unbought items after confirmation; bought items stay. <b>Copy last week</b> is per category, only when empty, copies name + amount onto the same weekday. Plans are weekly-only and not a repeating series. Monthly view shows a read-only planned total and planned items in History.</p></details>
    <details><summary>Browsing</summary><p>The <b>History</b> tab lists entries. Search filters notes and category names. Tap a category on the budget screen to drill into it; use <b>Show more</b> for older entries. Planned items appear with a <b>Planned</b> badge and are not actual spending.</p></details>
    <details><summary>Reading the numbers</summary><p>The hero shows pay plus any rollover, daily pace and the change from the previous period. The donut shows actual spend by category, with refunds netted out and percentages in the legend. Plans are shown separately and only count as spent after being marked bought.</p></details>
    <details><summary>Weeks and months</summary><p>Weekly is the default view. Week start is set in Settings (Sunday by default). A week that crosses a month boundary counts toward the month containing its start date. Weekly and monthly limits are independent, start at 0 and are not derived from each other.</p></details>
    <details><summary>Data and devices</summary><p>Settings → Export makes a JSON backup including weekly plans; Import can merge or replace. CSV exports actual expenses in the current period only. Erase all requires typing <b>ERASE</b>. Data is stored on this device and this origin only, so export before changing domain, scheme or port.</p></details>
    <details><summary>Install and updates</summary><p>Use the <b>Install</b> button when your browser offers it. The app works offline. When a new version is ready, a banner offers <b>Reload</b>.</p></details>
    <div class="actions"><button type="button" class="ghost" id="help-tut">Tutorial</button><button type="button" class="primary" id="help-close">Close</button></div>
  </form>`;
  $('#help-close').onclick = closeDlg;
  $('#help-tut').onclick = () => { closeDlg(); openTutorial(); };
  dlg.showModal();
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportData() {
  download(new Blob([JSON.stringify(exportEnvelope(state), null, 2)], { type: 'application/json' }), `ceiling-backup-${todayStr()}.json`);
  const next = { ...state, meta: { ...state.meta, lastExport: todayStr(), countAtExport: state.expenses.length, snoozedUntil: null } };
  if (persist(next)) state = next;
  renderBanner();
  toast('Backup exported');
}

function openImportPreview(parsed) {
  const d = parsed.state;
  dlg.innerHTML = `<form id="prevform">
    <h2 id="dlg-title">Import backup</h2>
    <p class="note">${parsed.exportedAt ? `Exported ${esc(String(parsed.exportedAt).slice(0, 10))}. ` : ''}Schema v${esc(String(parsed.schemaVersion))}.</p>
    <div class="listrow"><span>Categories</span><b>${d.categories.length}</b></div>
    <div class="listrow"><span>Expenses</span><b>${d.expenses.length}</b></div>
    <div class="listrow"><span>Recurring entries</span><b>${d.recurring.length}</b></div>
    <p class="note">Merge keeps existing records and adds new ones by ID. Replace overwrites everything on this device.</p>
    <div class="actions"><button type="button" class="ghost" id="cancel">Cancel</button><button type="button" class="ghost" id="domerge">Merge</button><button type="button" class="primary" id="doreplace">Replace</button></div>
  </form>`;
  $('#cancel').onclick = closeDlg;
  $('#domerge').onclick = () => {
    const merged = mergeStates(state, d);
    if (commit(merged.state, `Merged ${merged.counts.expenses} new expenses`)) closeDlg();
  };
  $('#doreplace').onclick = () => { if (commitReset(normalize(d), 'Backup restored')) closeDlg(); };
  dlg.showModal();
}

$('#file').onchange = async ev => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  try { openImportPreview(parseBackup(await f.text())); }
  catch (_) { await askConfirm('That file is not a valid Ceiling backup.', { notice: true, title: 'Import failed' }); }
};

function setAllocation(key, p, catId, amount) {
  const allocations = clone(state.allocations);
  const row = { ...(allocations[p]?.[key] || {}) };
  if (amount === null || amount === undefined) delete row[catId];
  else row[catId] = amount;
  if (Object.keys(row).length) allocations[p][key] = row;
  else delete allocations[p][key];
  return commit({ ...state, allocations }, 'Allocated amount saved');
}

function openCategoryDialog(catId, initialWeek = null) {
  const cat = state.categories.find(c => c.id === catId);
  if (!cat) return;
  let categoryWeek = initialWeek || (period === 'week' ? view : weekStartFor(todayStr(), state.weekStart));
  const draw = () => {
    const categoryPeriod = period === 'week' ? 'week' : 'month';
    const categoryKey = period === 'week' ? categoryWeek : view;
    const allocated = allocationFor(state, catId, categoryKey, categoryPeriod);
    const hasAllocated = hasAllocation(state, catId, categoryKey, categoryPeriod);
    const weeklyAllocated = allocationFor(state, catId, categoryWeek, 'week');
    const hasWeeklyAllocated = hasAllocation(state, catId, categoryWeek, 'week');
    const ex = expensesForPeriod(state.expenses, categoryKey, categoryPeriod, state.weekStart);
    const spent = sum(ex.filter(e => e.cat === catId));
    const planned = period === 'week' ? plannedFor(state, categoryWeek, catId) : plannedForMonth(state, categoryKey, catId, state.weekStart);
    const left = round2(num(allocated) - planned - spent);
    const active = period === 'week' && planIsActive(state, categoryWeek, catId);
    const canPlan = period === 'week' && hasWeeklyAllocated && weeklyAllocated > 0;
    const allocatedValue = hasAllocated ? allocated : '';
    const allocatedDisplay = fmtOptional(allocated, hasAllocated);
    dlg.innerHTML = `<form id="cat-form" autocomplete="off">
      <h2 id="dlg-title">${esc(cat.name)}</h2>
      ${period === 'week' ? `<div class="cat-week" role="group" aria-label="Week switcher">
        <button type="button" class="icon" id="cat-prev" aria-label="Previous week">‹</button>
        <span id="cat-week-label">${esc(periodLabel(categoryWeek, 'week'))}</span>
        <button type="button" class="icon" id="cat-next" aria-label="Next week">›</button>
      </div>` : `<p class="note">${esc(periodLabel(categoryKey, 'month'))}</p>`}
      <label class="field">Allocated amount<input name="allocation" inputmode="decimal" placeholder="Not set" value="${esc(String(allocatedValue))}"></label>
      <section class="cat-summary" aria-label="Category summary">
        <span><b>${allocatedDisplay}</b> allocated</span>
        <span><b>${fmt(planned)}</b> planned</span>
        <span><b>${fmt(spent)}</b> spent</span>
        <span><b class="${left < 0 ? 'over' : ''}">${fmt(left)}</b> left</span>
      </section>
      <label class="switch-row"><span>Plan mode</span><button type="button" class="switch${active ? ' on' : ''}" role="switch" aria-checked="${active}" id="plan-mode-switch" aria-label="Plan mode" ${canPlan ? '' : 'disabled'}><span class="track"></span></button></label>
      ${!canPlan ? `<p class="note">${period === 'week' ? 'Set an allocated amount greater than 0 to enable plan mode.' : 'Plan mode is only available in Weekly view.'}</p>` : ''}
      ${active ? planHTML(catId, ex, categoryWeek) : ''}
      ${!active && period === 'week' ? `<button type="button" class="ghost" id="quick-add" data-quick-add="${esc(catId)}">Add expense to ${esc(cat.name)}</button>` : ''}
      <div class="actions settings-actions">
        <button type="button" class="ghost" id="cancel">Close</button>
        <button type="submit" class="primary" id="save-allocation">Save</button>
      </div></form>`;
    const form = $('#cat-form');
    $('#cancel').onclick = closeDlg;
    if ($('#cat-prev')) $('#cat-prev').onclick = () => { categoryWeek = addDays(categoryWeek, -7); draw(); };
    if ($('#cat-next')) $('#cat-next').onclick = () => { categoryWeek = addDays(categoryWeek, 7); draw(); };
    const applyAllocation = () => {
      const raw = form.elements.allocation.value.trim();
      const amount = raw === '' ? null : parseLimit(raw);
      if (raw !== '' && amount === null) return false;
      const p = period === 'week' ? 'week' : 'month';
      const key = period === 'week' ? categoryWeek : view;
      setAllocation(key, p, catId, amount);
      return true;
    };
    form.onsubmit = ev => { ev.preventDefault(); if (applyAllocation()) closeDlg(); };
    if ($('#quick-add')) $('#quick-add').onclick = () => { closeDlg(); openExpense(null, catId, true); };
    if ($('#plan-mode-switch')) $('#plan-mode-switch').onclick = async () => {
      if (!applyAllocation()) return;
      if (active) await switchPlanOff(categoryWeek, catId);
      else await switchPlanOn(categoryWeek, catId);
      draw();
    };
    dlg.querySelectorAll('[data-plan-add]').forEach(b => b.onclick = () => openPlanItem(b.dataset.week, b.dataset.cat, null, b.dataset.planAdd));
    dlg.querySelectorAll('[data-plan-edit]').forEach(b => b.onclick = () => openPlanItem(b.dataset.week, b.dataset.cat, b.dataset.planEdit));
    dlg.querySelectorAll('[data-plan-mark]').forEach(b => b.onclick = () => openMarkPlan(b.dataset.week, b.dataset.cat, b.dataset.planMark));
    dlg.querySelectorAll('[data-plan-copy]').forEach(b => b.onclick = async () => { await copyLastWeek(b.dataset.week, b.dataset.cat); draw(); });
    dlg.querySelectorAll('[data-plan-manual]').forEach(b => b.onclick = () => { closeDlg(); openExpense(null, b.dataset.cat, true); });
    dlg.querySelectorAll('[data-plan-del]').forEach(b => b.onclick = async () => {
      if (!(await askConfirm('Delete this planned item?', { confirmLabel: 'Delete', danger: true }))) return;
      const plans = clone(state.plans || {});
      const week = b.dataset.week;
      const cat = b.dataset.cat;
      const plan = planFor(state, week, cat);
      if (plans[week]?.[cat]) plans[week][cat].items = plan.items.filter(item => item.id !== b.dataset.planDel);
      commit({ ...state, plans }, 'Plan item deleted');
      draw();
    });
  };
  if (dlg.open) dlg.close();
  draw();
  dlg.showModal();
}

$('#app').addEventListener('click', e => {
  const action = e.target.closest('[data-act]');
  if (action) {
    const name = action.dataset.act;
    if (name === 'pay') openPay();
    if (name === 'allocate') openAllocate();
    if (name === 'invest' || name === 'rollover') {
      const ex = expensesForPeriod(state.expenses, view, period, state.weekStart);
      const next = decideRemainder(state, view, period, name, ex, state.weekStart);
      commit(next, name === 'invest' ? 'Remainder invested' : 'Remainder rolled over');
    }
    return;
  }
  if (e.target.closest('#more')) { historyLimit += 30; render(); return; }
  const planOpen = e.target.closest('[data-plan-open]');
  if (planOpen) {
    const nextView = planOpen.dataset.planOpen;
    const next = { ...state, period: 'week' };
    if (persist(next)) state = next;
    period = 'week';
    view = nextView;
    views.week = nextView;
    historyLimit = 30;
    render();
    openCategoryDialog(planOpen.dataset.cat, nextView);
    return;
  }
  const row = e.target.closest('[data-cat]');
  if (row) {
    if (row.dataset.cat === '__none__') return;
    openCategoryDialog(row.dataset.cat);
    return;
  }
  const item = e.target.closest('[data-id]');
  if (item) openExpense(item.dataset.id);
});

$('#search').addEventListener('input', e => { search = e.target.value; historyLimit = 30; render(); });
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { tab = b.dataset.tab; activeCat = null; historyLimit = 30; render(); });
document.querySelectorAll('[data-period]').forEach(b => b.onclick = () => {
  const next = b.dataset.period;
  if (next === period) return;
  views[period] = view;
  period = next;
  view = views[period] || (period === 'week' ? weekStartFor(todayStr(), state.weekStart) : ym(new Date()));
  activeCat = null; historyLimit = 30;
  if (period === 'month') ensureMonth(view); else ensureWeek(view);
  render();
});
$('#add').onclick = () => openExpense();
$('#gear').onclick = openSettings;
$('#month').onclick = openPeriodPicker;
$('#prev').onclick = () => { view = shiftPeriod(view, -1, period, state.weekStart); if (period === 'month') ensureMonth(view); else ensureWeek(view); historyLimit = 30; render(); };
$('#next').onclick = () => { view = shiftPeriod(view, 1, period, state.weekStart); if (period === 'month') ensureMonth(view); else ensureWeek(view); historyLimit = 30; render(); };
$('#today').onclick = () => { view = period === 'week' ? weekStartFor(todayStr(), state.weekStart) : ym(new Date()); if (period === 'month') ensureMonth(view); else ensureWeek(view); render(); };
dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); installEvent = e; $('#install').hidden = false;
});
$('#install').onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  $('#install').hidden = true; installEvent = null;
};

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          updateWorker = worker; renderBanner();
        }
      });
    });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updateWorker) location.reload(); });
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

applyTheme(document.documentElement, state.theme);
ensureMonth(ym(new Date()));
ensureWeek(weekStartFor(todayStr(), state.weekStart));
const readWelcomeFlag = () => { try { return localStorage.getItem(WELCOME_KEY); } catch (_) { return null; } };
const writeWelcomeFlag = value => { try { localStorage.setItem(WELCOME_KEY, value); } catch (_) { /* choice just won't be remembered */ } };

function openWelcome(done) {
  const w = $('#welcomedlg');
  const ios = isIos();
  const finish = choice => { writeWelcomeFlag(choice); if (w.open) w.close(); done(); };
  const steps = ios
    ? '<ol><li>Tap the <b>Share</b> button in Safari.</li><li>Scroll and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>, then open Ceiling from your home screen.</li></ol>'
    : '<p>Open your browser menu and choose <b>Install app</b> or <b>Add to Home Screen</b>, then open Ceiling from there.</p>';
  const showDone = () => {
    $('#welcome-install').hidden = true;
    $('#welcome-steps').hidden = true;
    $('#welcome-why').hidden = true;
    const ok = $('#welcome-done');
    ok.hidden = false;
    ok.setAttribute('tabindex', '-1');
    ok.focus();
  };
  const showSteps = () => {
    $('#welcome-steps').hidden = false;
    $('#welcome-why').hidden = true;
    $('#welcome-steps').scrollIntoView?.({ block: 'center' });
  };
  w.innerHTML = `<div class="welcome">
    <img class="welcome-logo" src="icon-192.png" alt="" width="84" height="84">
    <h1 id="welcome-title">Welcome to Ceiling</h1>
    <p class="welcome-tag">The budget tracker that tells you what you can spend this week, before you spend it.</p>
    <ul class="welcome-points">
      <li><span aria-hidden="true">💸</span><div>Set your pay and split it across categories.</div></li>
      <li><span aria-hidden="true">📅</span><div>Plan your week day by day and see what is left.</div></li>
      <li><span aria-hidden="true">🔒</span><div>No account, no ads. Your data stays on your device and works offline.</div></li>
    </ul>
    <button type="button" class="welcome-cta" id="welcome-install">Install Ceiling</button>
    <p class="welcome-why" id="welcome-why">Ceiling works best as an app: it opens instantly and keeps everything in one place, so you do not lose your data by starting in a browser tab.</p>
    <div class="welcome-steps" id="welcome-steps" hidden>${steps}</div>
    <p class="welcome-done" id="welcome-done" hidden>Installed. Open Ceiling from your home screen or app list to get started. You can close this tab.</p>
    <button type="button" class="welcome-skip" id="welcome-browser">Use on browser instead</button>
    <p class="welcome-fine">Your data stays in this browser. If you install later, it may not carry over, so export a backup first.</p>
  </div>`;
  w.addEventListener('cancel', ev => ev.preventDefault());
  $('#welcome-browser').onclick = () => finish('browser');
  $('#welcome-install').onclick = async () => {
    if (installEvent) {
      try {
        installEvent.prompt();
        const choice = await installEvent.userChoice;
        if (choice && choice.outcome === 'accepted') {
          installEvent = null; $('#install').hidden = true;
          writeWelcomeFlag('installed'); showDone();
          return;
        }
      } catch (_) { /* fall back to the manual steps below */ }
      installEvent = null; $('#install').hidden = true;
    }
    showSteps();
  };
  welcomeInstalled = () => { if (w.open) showDone(); };
  w.showModal();
}
let welcomeInstalled = () => {};
window.addEventListener('appinstalled', () => { installEvent = null; $('#install').hidden = true; writeWelcomeFlag('installed'); welcomeInstalled(); });

const startApp = () => {
  if (!state.tutorialDone) openTutorial();
  else if (new URLSearchParams(location.search).get('action') === 'add') openExpense();
};
render();
if (shouldShowWelcome({ standalone: isStandalone(), hasSavedData: hadSavedData, flag: readWelcomeFlag() })) openWelcome(startApp);
else startApp();

export { askConfirm, openWelcome };
