import {
  KEY, uid, ym, todayStr, addDays, num, round2, validDate, parseAmount, parseLimit, defaults, normalize,
  catName, limitFor, sum, byCategory, status, shiftMonth, dateInMonth,
  daysLeft, materialize, insights, csvFor, exportEnvelope, parseBackup, mergeStates,
  monthlyToWeekly, weekStartFor, shiftPeriod, expensesForPeriod,
  periodLabel, defaultDateForPeriod, isWeekStart, payFor, carryIn, periodBudget, allocatedFor,
  allocationFor, unallocatedFor, decideRemainder, remainderDecision
} from './core.js';
import { THEMES, themeById, applyTheme, themeSwatches } from './themes.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const pctFmt = n => Number(n).toLocaleString('en-NG', { maximumFractionDigits: 1 });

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
const closeDlg = () => dlg.close();
const fmt = n => `${esc(state.currency)}${round2(n).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const fmtAbs = n => `${esc(state.currency)}${round2(Math.abs(n)).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const fmtSigned = e => `${e.type === 'refund' ? '+' : ''}${fmtAbs(e.amt)}`;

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

function renderBanner() {
  const box = $('#banner');
  let html = '';
  if (updateWorker) {
    html = '<span>A new version is ready.</span><button type="button" id="apply-update">Reload</button>';
  } else if (needsBackup()) {
    html = '<span>Back up your expenses before switching devices or domains.</span><span><button type="button" id="banner-exp">Export</button><button type="button" id="banner-later">Later</button></span>';
  }
  box.innerHTML = html;
  box.classList.toggle('on', !!html);
  if (updateWorker) $('#apply-update').onclick = () => updateWorker.postMessage({ type: 'SKIP_WAITING' });
  if (html && !updateWorker) {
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
  const listView = tab === 'history' || tab === 'category';
  $('#searchbar').classList.toggle('on', listView);
  $('#app').innerHTML = tab === 'budget' ? budgetHTML(ex) : listHTML(ex, tab === 'category');
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('#app').setAttribute('aria-label', tab === 'budget' ? `${period} budget` : tab === 'history' ? 'Expense history' : `Expenses in ${catName(state, activeCat)}`);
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
      <button type="button" class="ghost" data-act="pay">Set pay</button>
      <button type="button" class="ghost" data-act="allocate">Allocate</button>
    </div>${choice}</section>`;
  const rows = state.categories.map(c => {
    const s = round2(by[c.id] || 0);
    const lim = allocationFor(state, c.id, view, period);
    const st = status(s, lim);
    const right = lim > 0 ? (s > lim ? `<span class="left over">${fmt(s - lim)} over</span>` : `<span class="left">${fmt(lim - s)} left</span>`) : `<span class="left">${fmt(s)}</span>`;
    return `<div class="row"><button class="row-main" data-cat="${esc(c.id)}"><div class="top"><span class="name">${esc(c.name)}</span>${right}</div>
      ${lim > 0 ? `<div class="bar"><i class="${st}" style="width:${Math.max(0, Math.min((s / lim) * 100, 100))}%"></i></div><p class="meta">${fmt(s)} of ${fmt(lim)} allocated</p>` : ''}</button>
      <button class="row-add" data-addcat="${esc(c.id)}" aria-label="Add ${esc(c.name)} expense">+</button></div>`;
  }).join('');
  const orphan = ex.filter(e => !state.categories.some(c => c.id === e.cat));
  const orph = orphan.length ? `<div class="row"><button class="row-main" data-cat="__none__"><div class="top"><span class="name">Uncategorised</span><span class="left">${fmt(sum(orphan))}</span></div></button>
    <button class="row-add" data-addcat="" aria-label="Add uncategorised expense">+</button></div>` : '';
  const none = state.categories.length ? '' : '<p class="empty">No categories yet. Open settings to add some.</p>';
  return hero + unallocCard + pieHTML(ex, by) + rows + orph + none;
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

function listHTML(ex, isCategory) {
  let items = ex;
  if (isCategory) {
    items = items.filter(e => activeCat === '' ? !state.categories.some(c => c.id === e.cat) : e.cat === activeCat);
  }
  const q = search.trim().toLowerCase();
  if (q) items = items.filter(e => `${catName(state, e.cat)} ${e.note || ''} ${fmt(e.amt)} ${e.type === 'refund' ? 'refund' : ''}`.toLowerCase().includes(q));
  items = [...items].reverse().sort((a, b) => b.date.localeCompare(a.date));
  const shown = items.slice(0, historyLimit);
  const head = isCategory ? `<div class="viewhead"><button class="icon" id="back" aria-label="Back to budget">&#8249;</button><h2>${esc(activeCat === '' ? 'Uncategorised' : catName(state, activeCat))}</h2></div>` : '';
  let out = '';
  let last = '';
  for (const e of shown) {
    if (e.date !== last) {
      last = e.date;
      out += `<p class="day">${new Date(`${e.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>`;
    }
    const rec = e.recurringId ? state.recurring.find(r => r.id === e.recurringId) : null;
    const repeat = rec ? `<small>Repeats ${rec.freq === 'week' ? 'weekly' : 'monthly'}</small>` : '';
    out += `<button class="item" data-id="${esc(e.id)}"><span>${esc(catName(state, e.cat))}${e.note ? `<small>${esc(e.note)}</small>` : ''}${repeat}</span><b class="${e.type === 'refund' ? 'refund' : ''}">${fmtSigned(e)}</b></button>`;
  }
  if (items.length > shown.length) out += `<button class="more" id="more">Show ${Math.min(30, items.length - shown.length)} more of ${items.length}</button>`;
  if (!items.length) out = `<p class="empty">${q ? 'No matching expenses.' : isCategory ? `Nothing logged here this ${period}.` : `Nothing logged this ${period}. Tap Add expense to log your first one.`}</p>`;
  return head + out;
}

function ensureMonth(month) {
  const r = materialize(state, month);
  if (r.changed && persist(r.state)) state = r.state;
}

function ensureWeek(week) {
  const r = materialize(state, week.slice(0, 7), addDays(week, 6));
  if (r.changed && persist(r.state)) state = r.state;
}

function openExpense(id, preCat) {
  const e = id ? state.expenses.find(x => x.id === id) : null;
  const cat = e ? e.cat : (preCat === undefined || preCat === null ? (state.categories[0] || {}).id || '' : preCat === '__none__' ? '' : preCat);
  const date = e ? e.date : defaultDateForPeriod(view, period, state.weekStart);
  const type = e?.type === 'refund' ? 'refund' : 'expense';
  const repeatUnit = view === 'week' ? 'week' : 'month';
  dlg.innerHTML = `<form id="f" autocomplete="off">
    <h2 id="dlg-title">${e ? 'Edit expense' : 'Add expense'}</h2>
    <label class="big"><span aria-hidden="true">${esc(state.currency)}</span><input name="amt" aria-label="Amount" inputmode="decimal" placeholder="0" required value="${e ? esc(String(e.amt)) : ''}"></label>
    <p class="err" id="err" role="alert"></p>
    <div class="seg" role="radiogroup" aria-label="Entry type">
      <label class="chip"><input type="radio" name="type" value="expense" ${type === 'expense' ? 'checked' : ''}><span>Expense</span></label>
      <label class="chip"><input type="radio" name="type" value="refund" ${type === 'refund' ? 'checked' : ''}><span>Refund</span></label>
    </div>
    <div class="chips" role="radiogroup" aria-label="Category">
      <label class="chip"><input type="radio" name="cat" value="" ${cat === '' ? 'checked' : ''}><span>Uncategorised</span></label>
      ${state.categories.map(c => `<label class="chip"><input type="radio" name="cat" value="${esc(c.id)}" ${c.id === cat ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}
    </div>
    <input name="note" placeholder="Note (optional)" maxlength="80" aria-label="Note" value="${esc(e?.note || '')}">
    <input name="date" type="date" aria-label="Date" required value="${esc(date)}">
    ${e ? '' : `<label class="switch-row"><span>Repeat every ${repeatUnit} from this date</span><span class="switch"><input name="repeat" type="checkbox" role="switch"><span class="track"></span></span></label>`}
    <div class="actions">
      ${e ? '<button type="button" class="danger" id="del">Delete</button>' : ''}
      <button type="button" class="ghost" id="cancel">Cancel</button>
      <button class="primary">Save</button>
    </div></form>`;
  const f = $('#f');
  const amt = f.elements.amt;
  const err = () => $('#err');
  $('#cancel').onclick = closeDlg;
  if (e) $('#del').onclick = () => {
    if (!confirm('Delete this expense?')) return;
    const next = { ...state, expenses: state.expenses.filter(x => x.id !== e.id) };
    if (e.recurringId) {
      const rec = state.recurring.find(r => r.id === e.recurringId);
      const skip = rec?.freq === 'week' ? e.date : e.date.slice(0, 7);
      next.recurringSkips = { ...state.recurringSkips, [e.recurringId]: [...new Set([...(state.recurringSkips[e.recurringId] || []), skip])] };
    }
    if (commit(next, 'Expense deleted')) closeDlg();
  };
  f.onsubmit = ev => {
    ev.preventDefault();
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
      f.elements.date.setAttribute('aria-invalid', 'true'); f.elements.date.focus(); return;
    }
    const rec = {
      cat: String(d.get('cat') || ''), amt: amount,
      note: String(d.get('note') || '').trim().slice(0, 80), date: dateValue,
      type: d.get('type') === 'refund' ? 'refund' : 'expense'
    };
    if (e) {
      if (commit({ ...state, expenses: state.expenses.map(x => x.id === e.id ? { ...x, ...rec } : x) }, 'Expense saved')) closeDlg();
    } else {
      const next = { ...state, expenses: [...state.expenses, { id: uid(), ...rec }] };
      if (d.get('repeat')) {
        next.recurring = [...state.recurring, {
          id: uid(), cat: rec.cat, amt: rec.amt, note: rec.note,
          freq: repeatUnit, day: Number(dateValue.slice(8, 10)),
          startMonth: dateValue.slice(0, 7), startDate: dateValue
        }];
      }
      if (commit(next, d.get('repeat') ? `Added — repeats ${repeatUnit}ly` : 'Expense added')) closeDlg();
    }
  };
  dlg.showModal();
  if (!e) amt.focus();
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
  dlg.innerHTML = `<form id="p" autocomplete="off">
    <h2 id="dlg-title">Pay for this ${label}</h2>
    <p class="note">Enter exactly what you were paid. Defaults fill ${label}s you haven't logged yet.</p>
    <label class="big"><span aria-hidden="true">${esc(state.currency)}</span><input name="amt" aria-label="Pay amount" inputmode="decimal" placeholder="0" value="${current ? esc(String(current)) : ''}"></label>
    <p class="err" id="err" role="alert"></p>
    <label class="field"><span>Also use this as the default for future ${label}s</span><input name="asDefault" type="checkbox"></label>
    <div class="actions">
      <button type="button" class="ghost" id="clearpay">Clear this ${label}</button>
      <button type="button" class="ghost" id="cancel">Cancel</button>
      <button class="primary">Save pay</button>
    </div></form>`;
  const form = $('#p');
  const err = $('#err');
  $('#cancel').onclick = closeDlg;
  $('#clearpay').onclick = () => {
    if (!confirm(`Clear the recorded pay for this ${label} and use the default?`)) return;
    const income = clone(state.income);
    delete income[incomeKey][view];
    if (commit({ ...state, income }, 'Pay cleared')) closeDlg();
  };
  form.onsubmit = ev => {
    ev.preventDefault();
    err.textContent = '';
    const d = new FormData(form);
    const amount = parseLimit(d.get('amt'));
    if (amount === null) { err.textContent = 'Enter 0 or a positive amount with at most 2 decimals.'; form.elements.amt.focus(); return; }
    const income = clone(state.income);
    if (d.get('asDefault')) {
      income[defaultKey] = amount;
      delete income[incomeKey][view];
    } else {
      income[incomeKey][view] = amount;
    }
    if (commit({ ...state, income }, d.get('asDefault') ? 'Default pay saved' : 'Pay saved')) closeDlg();
  };
  dlg.showModal();
  form.elements.amt.focus();
}

function openAllocate() {
  const key = view;
  const budget = periodBudget(state, key, period, state.weekStart);
  let cats = state.categories.map(c => ({ id: c.id, name: c.name, amount: allocationFor(state, c.id, key, period) }));
  const draw = () => {
    dlg.innerHTML = `<form id="a" autocomplete="off">
      <h2 id="dlg-title">Allocate this ${period}</h2>
      <p class="note">Budget: <b>${fmt(budget)}</b>. Unallocated: <b id="alloc-left"></b></p>
      <p class="err" id="err" role="alert"></p>
      <div>${cats.map(c => `<div class="crow" data-id="${esc(c.id)}">
        <span>${esc(c.name)}</span>
        <input class="a" aria-label="Allocate to ${esc(c.name)}" inputmode="decimal" placeholder="0" value="${esc(String(c.amount))}">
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
      cats = state.categories.map(c => ({ id: c.id, name: c.name, amount: 0 }));
      draw();
    };
    form.onsubmit = ev => {
      ev.preventDefault();
      const nextCats = [];
      for (const r of rows()) {
        const amount = parseLimit(r.input.value);
        if (amount === null) { $('#err').textContent = 'Use 0 or positive amounts with at most 2 decimals.'; return; }
        nextCats.push({ id: r.id, amount });
      }
      const row = Object.fromEntries(nextCats.map(c => [c.id, c.amount]));
      const allocations = clone(state.allocations);
      if (Object.values(row).some(v => v > 0)) allocations[period][key] = row;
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
      draft.rollover = form.elements.rollover.checked;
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
      <label class="field"><span>Default view</span><select name="period" id="period-set"><option value="month" ${draft.period === 'month' ? 'selected' : ''}>Monthly</option><option value="week" ${draft.period === 'week' ? 'selected' : ''}>Weekly</option></select></label>
      <label class="field"><span>Week starts on</span><select name="weekStart" id="weekstart">${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((name, i) => `<option value="${i}" ${draft.weekStart === i ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
      <h3>Pay defaults</h3>
      <label class="field">Weekly pay default<input name="weeklyDefault" inputmode="decimal" placeholder="0" value="${esc(String(draft.weeklyDefault))}"></label>
      <label class="field">Monthly pay default<input name="monthlyDefault" inputmode="decimal" placeholder="0" value="${esc(String(draft.monthlyDefault))}"></label>
      <p class="note">Exact pay for a ${draft.period} can be set from the “Set pay” button on the budget screen. A monthly default is used only when no weekly pay/default exists.</p>
      <label class="field"><span>${draft.period === 'week' ? 'Weekly limits for' : 'Monthly limits for'}</span><select name="scope" id="scope">${scopeOptions(draft.period, draft.weekStart)}</select></label>
      <h3>${draft.period === 'week' ? 'Weekly limits' : 'Monthly limits'}</h3>
      <div>${draft.cats.map(c => `<div class="crow" data-id="${esc(c.id)}">
        <input class="n" aria-label="Category name" maxlength="24" value="${esc(c.name)}">
        <input class="l" aria-label="${draft.period === 'week' ? 'Weekly' : 'Monthly'} limit" inputmode="decimal" placeholder="0" value="${esc(String(c.limit ?? ''))}">
        <button type="button" class="x" aria-label="Remove ${esc(c.name)}">&times;</button></div>`).join('')}</div>
      <button type="button" class="ghost" id="addcat">Add category</button>
      ${draft.period === 'week' ? '<button type="button" class="ghost" id="reset-weekly">Derive weekly limits from monthly ÷ 4.33</button>' : ''}
      <label class="field"><span>Default: roll unused budget into next ${draft.period} (you can still choose Invest in each period)</span><input name="rollover" type="checkbox" ${draft.rollover ? 'checked' : ''}></label>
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
    if ($('#reset-weekly')) $('#reset-weekly').onclick = () => {
      sync();
      draft.weeklyLimits = Object.fromEntries(state.categories.map(c => [c.id, monthlyToWeekly(c.limit)]));
      draft.cats = draft.cats.map(c => ({ ...c, limit: monthlyToWeekly(state.categories.find(x => x.id === c.id)?.limit) }));
      draw();
    };
    $('#addcat').onclick = () => {
      sync(); draft.cats.push({ id: uid(), name: '', limit: '' }); draw();
      const names = dlg.querySelectorAll('.crow .n'); names[names.length - 1].focus();
    };
    dlg.querySelectorAll('.crow .x').forEach(b => b.onclick = () => {
      sync();
      const id = b.parentElement.dataset.id;
      const used = state.expenses.filter(e => e.cat === id).length;
      if (used && !confirm(`${used} expense${used > 1 ? 's' : ''} use this category and will show as Uncategorised. Remove it?`)) return;
      draft.cats = draft.cats.filter(c => c.id !== id); draw();
    });
    dlg.querySelectorAll('[data-delrec]').forEach(b => b.onclick = () => {
      if (!confirm('Stop this recurring entry? Existing expenses stay.')) return;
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
      const weeklyDefault = parseLimit(draft.weeklyDefault);
      const monthlyDefault = parseLimit(draft.monthlyDefault);
      if (weeklyDefault === null || monthlyDefault === null) {
        $('#serr').textContent = 'Pay defaults must be 0 or positive numbers with at most 2 decimals.'; return;
      }
      const cats = [];
      for (const c of draft.cats) {
        const name = String(c.name || '').trim().slice(0, 24);
        if (!name) continue;
        const limit = parseLimit(c.limit);
        if (limit === null) { $('#serr').textContent = 'Limits must be 0 or positive numbers with at most 2 decimals.'; return; }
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
    title: 'Find your period',
    body: '<p>Switch between <b>Monthly</b> and <b>Weekly</b> under the header. Use <b>‹ / ›</b> to move, tap the month label to jump, and tap the <b>◎ button</b> to return to the current month or week.</p>'
  },
  {
    title: 'Fund the period',
    body: '<p><b>Set pay</b> records the exact amount you were paid. <b>Allocate</b> assigns part of it to categories — money starts unallocated and the remainder stays visible. Choose <b>Invest</b> or <b>Roll over</b> for anything left.</p>'
  },
  {
    title: 'Make it yours',
    body: '<p>Settings holds the defaults you can change: week start (Sunday), currency (₦), category names and limits, standing weekly/monthly pay, default view, rollover preference and theme. Replay this guide there; full details live in <b>Help</b>.</p>'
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
    <details open><summary>Logging expenses</summary><p>Tap <b>+ Add expense</b> to log one. Tap any row in History to edit or delete it. Mark a refund to subtract it; use the repeat switch for a standing entry. It repeats weekly in Weekly view and monthly in Monthly view.</p></details>
    <details><summary>Browsing</summary><p>The <b>History</b> tab lists entries. Search filters notes and category names. Tap a category on the budget screen to drill into it; use <b>Show more</b> for older entries.</p></details>
    <details><summary>Reading the numbers</summary><p>The hero shows pay plus any rollover, daily pace and the change from the previous period. The donut shows actual spend by category, with refunds netted out and percentages in the legend.</p></details>
    <details><summary>Weeks and months</summary><p>Week start is set in Settings (Sunday by default). A week that crosses a month boundary counts toward the month containing its start date. Weekly limits derived from monthly limits use ÷ 4.33 as a target, not a rule.</p></details>
    <details><summary>Data and devices</summary><p>Settings → Export makes a JSON backup; Import can merge or replace. CSV exports the current period. Erase all requires typing <b>ERASE</b>. Data is stored on this device and this origin only, so export before changing domain, scheme or port.</p></details>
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
  catch (_) { alert('That file is not a valid Ceiling backup.'); }
};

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
  if (e.target.closest('#back')) { tab = 'budget'; activeCat = null; render(); return; }
  if (e.target.closest('#more')) { historyLimit += 30; render(); return; }
  const add = e.target.closest('[data-addcat]');
  if (add) { openExpense(null, add.dataset.addcat); return; }
  const row = e.target.closest('[data-cat]');
  if (row) {
    activeCat = row.dataset.cat === '__none__' ? '' : row.dataset.cat;
    tab = 'category'; historyLimit = 30; render(); return;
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
render();
if (!state.tutorialDone) openTutorial();
else if (new URLSearchParams(location.search).get('action') === 'add') openExpense();
