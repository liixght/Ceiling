import {
  KEY, uid, ym, todayStr, num, round2, validDate, parseAmount, parseLimit, defaults, normalize,
  catName, limitFor, budgetFor, signed, sum, byCategory, status, shiftMonth, dateInMonth,
  daysLeft, materialize, insights, csvFor, exportEnvelope, parseBackup, mergeStates,
  monthlyToWeekly, weekStartFor, weekRange, periodKeyFor, shiftPeriod, expensesForPeriod,
  periodLabel, defaultDateForPeriod, isWeekStart
} from './core.js';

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
  const budget = budgetFor(state, view, period, state.weekStart);
  const previous = shiftPeriod(view, -1, period, state.weekStart);
  const prevEx = expensesForPeriod(state.expenses, previous, period, state.weekStart);
  let base = budget;
  let carry = 0;
  if (state.rollover) {
    carry = Math.max(0, round2(budgetFor(state, previous, period, state.weekStart) - sum(prevEx)));
    base = round2(budget + carry);
  }
  const left = round2(base - spent);
  const by = byCategory(ex);
  const ins = insights(ex, prevEx, by);
  const dl = daysLeft(view, new Date(), period, state.weekStart);
  let hero;
  if (base > 0) {
    const pct = Math.max(0, Math.min((spent / base) * 100, 100));
    const hint = dl > 0 && left > 0 ? `<p class="sub">${fmt(left / dl)} a day for ${dl} more day${dl > 1 ? 's' : ''}</p>` : '';
    const extra = [];
    if (ins.delta !== null) extra.push(`<p class="sub">${ins.delta >= 0 ? 'Up' : 'Down'} ${pctFmt(Math.abs(ins.delta))}% vs last ${period}</p>`);
    if (ins.top) extra.push(`<p class="sub">Biggest: ${esc(catName(state, ins.top[0]))} ${fmt(ins.top[1])}</p>`);
    hero = `<section class="hero">
      <p class="lbl">${left >= 0 ? `Left this ${period}` : 'Over budget by'}</p>
      <p class="num ${left < 0 ? 'over' : ''}">${fmt(Math.abs(left))}</p>
      <div class="bar"><i class="${status(spent, base)}" style="width:${pct}%"></i></div>
      <p class="sub">${fmt(spent)} spent of ${fmt(base)}</p>${hint}${extra.join('')}</section>`;
  } else {
    hero = `<section class="hero"><p class="lbl">Spent this ${period}</p><p class="num">${fmt(spent)}</p>
      <p class="sub">Set ${period === 'week' ? 'weekly' : 'monthly'} limits in settings to see what is left.</p></section>`;
  }
  const rows = state.categories.map(c => {
    const s = round2(by[c.id] || 0), lim = limitFor(state, c.id, view, period, state.weekStart), st = status(s, lim);
    const right = lim > 0 ? (s > lim ? `<span class="left over">${fmt(s - lim)} over</span>` : `<span class="left">${fmt(lim - s)} left</span>`) : `<span class="left">${fmt(s)}</span>`;
    return `<div class="row"><button class="row-main" data-cat="${esc(c.id)}"><div class="top"><span class="name">${esc(c.name)}</span>${right}</div>
      ${lim > 0 ? `<div class="bar"><i class="${st}" style="width:${Math.max(0, Math.min((s / lim) * 100, 100))}%"></i></div><p class="meta">${fmt(s)} of ${fmt(lim)}</p>` : ''}</button>
      <button class="row-add" data-addcat="${esc(c.id)}" aria-label="Add ${esc(c.name)} expense">+</button></div>`;
  }).join('');
  const orphan = ex.filter(e => !state.categories.some(c => c.id === e.cat));
  const orph = orphan.length ? `<div class="row"><button class="row-main" data-cat="__none__"><div class="top"><span class="name">Uncategorised</span><span class="left">${fmt(sum(orphan))}</span></div></button>
    <button class="row-add" data-addcat="" aria-label="Add uncategorised expense">+</button></div>` : '';
  const none = state.categories.length ? '' : '<p class="empty">No categories yet. Open settings to add some.</p>';
  return hero + rows + orph + none;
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
  let out = '', last = '';
  for (const e of shown) {
    if (e.date !== last) {
      last = e.date;
      out += `<p class="day">${new Date(`${e.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>`;
    }
    const repeat = e.recurringId ? '<small>Repeats monthly</small>' : '';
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

function openExpense(id, preCat) {
  const e = id ? state.expenses.find(x => x.id === id) : null;
  const cat = e ? e.cat : (preCat === undefined || preCat === null ? (state.categories[0] || {}).id || '' : preCat === '__none__' ? '' : preCat);
  const date = e ? e.date : defaultDateForPeriod(view, period, state.weekStart);
  const type = e?.type === 'refund' ? 'refund' : 'expense';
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
    ${e ? '' : '<label class="field"><span>Repeat every month from this date</span><input name="repeat" type="checkbox"></label>'}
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
      next.recurringSkips = { ...state.recurringSkips, [e.recurringId]: [...(state.recurringSkips[e.recurringId] || []), e.date.slice(0, 7)] };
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
        next.recurring = [...state.recurring, { id: uid(), cat: rec.cat, amt: rec.amt, note: rec.note, day: Number(dateValue.slice(8, 10)), startMonth: dateValue.slice(0, 7) }];
      }
      if (commit(next, d.get('repeat') ? 'Added — repeats monthly' : 'Expense added')) closeDlg();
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
    period: state.period, weekStart: state.weekStart,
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
      <label class="field"><span>${draft.period === 'week' ? 'Weekly limits for' : 'Monthly limits for'}</span><select name="scope" id="scope">${scopeOptions(draft.period, draft.weekStart)}</select></label>
      <h3>${draft.period === 'week' ? 'Weekly limits' : 'Monthly limits'}</h3>
      <div>${draft.cats.map(c => `<div class="crow" data-id="${esc(c.id)}">
        <input class="n" aria-label="Category name" maxlength="24" value="${esc(c.name)}">
        <input class="l" aria-label="${draft.period === 'week' ? 'Weekly' : 'Monthly'} limit" inputmode="decimal" placeholder="0" value="${esc(String(c.limit ?? ''))}">
        <button type="button" class="x" aria-label="Remove ${esc(c.name)}">&times;</button></div>`).join('')}</div>
      <button type="button" class="ghost" id="addcat">Add category</button>
      ${draft.period === 'week' ? '<button type="button" class="ghost" id="reset-weekly">Derive weekly limits from monthly ÷ 4.33</button>' : ''}
      <label class="field"><span>Roll unused budget into next ${draft.period}</span><input name="rollover" type="checkbox" ${draft.rollover ? 'checked' : ''}></label>
      <h3>Recurring</h3>
      ${state.recurring.length ? state.recurring.map(r => `<div class="listrow"><span>${esc(catName(state, r.cat))} · ${fmt(r.amt)} · day ${r.day}</span><button type="button" data-delrec="${esc(r.id)}" aria-label="Remove recurring entry">&times;</button></div>`).join('') : '<p class="note">Tick “Repeat every month” when adding an expense.</p>'}
      <h3>Data</h3>
      <div class="actions" style="margin-top:0;justify-content:flex-start">
        <button type="button" class="ghost" id="exp">Export</button>
        <button type="button" class="ghost" id="csv">CSV (this ${draft.period})</button>
        <button type="button" class="ghost" id="imp">Import</button>
        <button type="button" class="danger" id="wipe" style="margin-right:0">Erase all</button>
      </div>
      <p class="note">Everything stays on this device. Export a backup now and then.</p>
      <div class="actions"><button type="button" class="ghost" id="cancel">Cancel</button><button class="primary">Save</button></div>
    </form>`;
    $('#scope').value = scope;
    $('#cancel').onclick = closeDlg;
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
        period: draft.period, weekStart: draft.weekStart,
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
  if (period === 'month') ensureMonth(view);
  render();
});
$('#add').onclick = () => openExpense();
$('#gear').onclick = openSettings;
$('#month').onclick = openPeriodPicker;
$('#prev').onclick = () => { view = shiftPeriod(view, -1, period, state.weekStart); if (period === 'month') ensureMonth(view); historyLimit = 30; render(); };
$('#next').onclick = () => { view = shiftPeriod(view, 1, period, state.weekStart); if (period === 'month') ensureMonth(view); historyLimit = 30; render(); };
$('#today').onclick = () => { view = period === 'week' ? weekStartFor(todayStr(), state.weekStart) : ym(new Date()); render(); };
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

ensureMonth(ym(new Date()));
render();
if (new URLSearchParams(location.search).get('action') === 'add') openExpense();
