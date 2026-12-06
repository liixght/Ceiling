// Ceiling core — pure logic only. No DOM, no localStorage, no side effects.
import { DEFAULT_THEME, THEME_IDS } from './themes.js';

export const KEY = 'ceiling.v1';
export const APP = 'ceiling';
export const SCHEMA = 4;
export const WELCOME_KEY = 'ceiling.welcome';

// The landing screen is for brand-new visitors in a plain browser tab only:
// never inside the installed app, never when data already exists, never after a choice was made.
export const shouldShowWelcome = ({ standalone = false, hasSavedData = false, flag = null } = {}) =>
  !standalone && !hasSavedData && !flag;

export const uid = () => (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 10));
export const pad = n => String(n).padStart(2, '0');
export const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const todayStr = () => { const d = new Date(); return `${ym(d)}-${pad(d.getDate())}`; };
export const num = (n, fallback = 0) => { const x = Number(n); return Number.isFinite(x) ? x : fallback; };
export const round2 = n => Math.round((num(n) + Number.EPSILON) * 100) / 100;
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj || {}, key);

export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && ym(d) === s.slice(0, 7) && pad(d.getDate()) === s.slice(8, 10);
}

// Date strings are compared lexically, so helpers use UTC to avoid DST drift.
export function addDays(s, delta) {
  const [y, m, d] = String(s).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
export function weekStartFor(dateStr, weekStart = 0) {
  if (!validDate(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(dateStr, -((day - weekStart + 7) % 7));
}
export const isWeekStart = (key, weekStart = 0) => validDate(key) && weekStartFor(key, weekStart) === key;
export const weekRange = key => ({ start: key, end: addDays(key, 6) });

export function periodRange(key, period = 'month') {
  if (period === 'week') return weekRange(key);
  return { start: `${key}-01`, end: `${key}-${pad(monthLength(key))}` };
}
export function periodKeyFor(dateStr, period = 'month', weekStart = 0) {
  return period === 'week' ? weekStartFor(dateStr, weekStart) : String(dateStr).slice(0, 7);
}
export function shiftPeriod(key, delta, period = 'month', weekStart = 0) {
  return period === 'week' ? addDays(key, delta * 7) : shiftMonth(key, delta);
}
export function expensesForPeriod(expenses, key, period = 'month', weekStart = 0) {
  const { start, end } = periodRange(key, period, weekStart);
  if (!start || !end) return [];
  return (expenses || []).filter(e => e && typeof e.date === 'string' && e.date >= start && e.date <= end);
}
export function periodLabel(key, period = 'month') {
  if (period === 'month') return new Date(`${key}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const { start, end } = weekRange(key);
  const short = s => new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${short(start)} – ${short(end)}, ${end.slice(0, 4)}`;
}
export function defaultDateForPeriod(view, period = 'month', weekStart = 0, now = new Date()) {
  const today = `${ym(now)}-${pad(now.getDate())}`;
  if (period === 'week') return weekStartFor(today, weekStart) === view ? today : view;
  return ym(now) === view ? today : `${view}-01`;
}
export const periodTag = (period, key) => `${period}:${key}`;
export const validPeriodKey = (period, key) =>
  period === 'week' ? validDate(key) : /^\d{4}-\d{2}$/.test(String(key));

// Weeks are assigned to the month containing their start date.
export function weeksInMonth(month, weekStart = 0) {
  if (!/^\d{4}-\d{2}$/.test(String(month))) return [];
  const end = `${month}-${pad(monthLength(month))}`;
  const weeks = new Set();
  for (let day = `${month}-01`; day <= end; day = addDays(day, 1)) {
    const start = weekStartFor(day, weekStart);
    if (start) weeks.add(start);
  }
  return [...weeks].sort();
}

const DECIMAL = /^(?:\d{1,9}(?:\.\d{1,2})?|\.\d{1,2})$/;
export function parseAmount(raw) {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? round2(n) : null;
}
export function parseLimit(raw) {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (s === '') return null;
  if (!DECIMAL.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

const safeId = (value, used, prefix) => {
  let id = String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!id || used.has(id)) id = `${prefix}${uid()}`;
  while (used.has(id)) id = `${prefix}${uid()}`;
  used.add(id);
  return id;
};

export function defaults() {
  const categories = [
    { id: 'food', name: 'Food', limit: null },
    { id: 'transport', name: 'Transport', limit: null },
    { id: 'fun', name: 'Entertainment', limit: null },
    { id: 'data', name: 'Data and airtime', limit: null },
    { id: 'other', name: 'Other', limit: null }
  ];
  return {
    app: APP, v: SCHEMA, currency: '₦',
    categories,
    period: 'week', weekStart: 0,
    theme: DEFAULT_THEME, tutorialDone: false,
    weeklyLimits: Object.fromEntries(categories.map(c => [c.id, null])),
    weekOverrides: {},
    income: { weeklyDefault: null, monthlyDefault: null, weekly: {}, monthly: {} },
    allocations: { week: {}, month: {} },
    remainders: {},
    plans: {},
    expenses: [], recurring: [], monthLimits: {}, recurringSkips: {}, rollover: false,
    meta: { lastExport: null, countAtExport: 0, snoozedUntil: null, createdAt: new Date().toISOString() }
  };
}

// One sanitizer for stored data, imported backups, and legacy records.
export function normalize(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

  out.currency = typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim().slice(0, 4) : out.currency;
  out.rollover = raw.rollover === true;
  out.period = raw.period === 'month' ? 'month' : 'week';
  out.weekStart = Number.isInteger(raw.weekStart) && raw.weekStart >= 0 && raw.weekStart <= 6 ? raw.weekStart : 0;
  out.theme = THEME_IDS.includes(raw.theme) ? raw.theme : out.theme;
  out.tutorialDone = raw.tutorialDone === true;

  const limitOrNull = value => { const parsed = parseLimit(value); return parsed === null ? null : parsed; };
  const moneyMap = (source, validKey) => {
    const clean = {};
    if (source && typeof source === 'object' && !Array.isArray(source)) {
      for (const [key, value] of Object.entries(source)) {
        if (!validKey(key)) continue;
        const amount = parseLimit(value);
        if (amount !== null) clean[key] = amount;
      }
    }
    return clean;
  };
  const rawIncome = raw.income && typeof raw.income === 'object' ? raw.income : {};
  out.income = {
    weeklyDefault: limitOrNull(rawIncome.weeklyDefault),
    monthlyDefault: limitOrNull(rawIncome.monthlyDefault),
    weekly: moneyMap(rawIncome.weekly, key => validDate(key)),
    monthly: moneyMap(rawIncome.monthly, key => /^\d{4}-\d{2}$/.test(key))
  };

  const catIds = new Set();
  const catMap = new Map();
  out.categories = [];
  for (const c of (Array.isArray(raw.categories) ? raw.categories : [])) {
    const name = String(c?.name ?? '').trim().slice(0, 24);
    if (!name) continue;
    const previous = c?.id == null ? null : String(c.id);
    const id = safeId(previous, catIds, 'c');
    if (previous) catMap.set(previous, id);
    const limit = parseLimit(c?.limit);
    out.categories.push({ id, name, limit });
  }
  const mappedCat = id => {
    const s = String(id ?? '');
    return catMap.has(s) ? catMap.get(s) : (catIds.has(s) ? s : '');
  };

  out.weeklyLimits = Object.fromEntries(out.categories.map(c => [c.id, null]));
  if (raw.weeklyLimits && typeof raw.weeklyLimits === 'object' && !Array.isArray(raw.weeklyLimits)) {
    for (const [cid, value] of Object.entries(raw.weeklyLimits)) {
      const id = mappedCat(cid);
      const limit = parseLimit(value);
      if (id && has(out.weeklyLimits, id)) out.weeklyLimits[id] = limit;
    }
  }
  out.weekOverrides = {};
  if (raw.weekOverrides && typeof raw.weekOverrides === 'object' && !Array.isArray(raw.weekOverrides)) {
    for (const [key, row] of Object.entries(raw.weekOverrides)) {
      if (!isWeekStart(key, out.weekStart) || !row || typeof row !== 'object') continue;
      const clean = {};
      for (const [cid, value] of Object.entries(row)) {
        const id = mappedCat(cid);
        const limit = parseLimit(value);
        if (id && limit !== null) clean[id] = limit;
      }
      if (Object.keys(clean).length) out.weekOverrides[key] = clean;
    }
  }

  const validBucketKey = (p, key) => p === 'week' ? isWeekStart(key, out.weekStart) : /^\d{4}-\d{2}$/.test(String(key));
  out.allocations = { week: {}, month: {} };
  for (const p of ['week', 'month']) {
    const source = raw.allocations?.[p];
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const [key, row] of Object.entries(source)) {
      if (!validBucketKey(p, key) || !row || typeof row !== 'object') continue;
      const clean = {};
      for (const [cid, value] of Object.entries(row)) {
        const id = mappedCat(cid);
        const amount = parseLimit(value);
        if (id && amount !== null) clean[id] = amount;
      }
      if (Object.keys(clean).length) out.allocations[p][key] = clean;
    }
  }
  out.remainders = {};
  if (raw.remainders && typeof raw.remainders === 'object' && !Array.isArray(raw.remainders)) {
    for (const [tag, row] of Object.entries(raw.remainders)) {
      const split = String(tag).indexOf(':');
      if (split < 0) continue;
      const p = tag.slice(0, split);
      const key = tag.slice(split + 1);
      if (!['week', 'month'].includes(p) || !validBucketKey(p, key) || !row || typeof row !== 'object') continue;
      const action = row.action === 'invest' || row.action === 'rollover' ? row.action : '';
      const amount = parseLimit(row.amount);
      if (action && amount !== null && amount > 0) {
        out.remainders[periodTag(p, key)] = {
          action, amount,
          at: typeof row.at === 'string' ? row.at.slice(0, 40) : null
        };
      }
    }
  }

  const recIds = new Set();
  const recMap = new Map();
  out.recurring = [];
  for (const r of (Array.isArray(raw.recurring) ? raw.recurring : [])) {
    const amt = parseAmount(r?.amt);
    if (amt === null) continue;
    const previous = r?.id == null ? null : String(r.id);
    const id = safeId(previous, recIds, 'r');
    if (previous) recMap.set(previous, id);
    const startMonth = /^\d{4}-\d{2}$/.test(String(r?.startMonth ?? '')) ? String(r.startMonth) : ym(new Date());
    const day = Math.min(31, Math.max(1, Math.round(num(r?.day, 1))));
    const freq = r?.freq === 'week' ? 'week' : 'month';
    const startDate = validDate(r?.startDate) ? String(r.startDate) : dateInMonth(startMonth, day);
    out.recurring.push({
      id, cat: mappedCat(r?.cat), amt,
      note: String(r?.note ?? '').trim().slice(0, 80),
      freq, day, startMonth, startDate
    });
  }

  out.plans = {};
  if (raw.plans && typeof raw.plans === 'object' && !Array.isArray(raw.plans)) {
    for (const [week, row] of Object.entries(raw.plans)) {
      if (!validDate(week) || !row || typeof row !== 'object' || Array.isArray(row)) continue;
      const cleanRow = {};
      for (const [cid, plan] of Object.entries(row)) {
        const id = mappedCat(cid);
        if (!id || !plan || typeof plan !== 'object') continue;
        const itemIds = new Set();
        const items = [];
        for (const item of (Array.isArray(plan.items) ? plan.items : [])) {
          const amt = parseAmount(item?.amt);
          const name = String(item?.name ?? '').trim().slice(0, 80);
          if (amt === null || !name) continue;
          const date = validDate(item?.date) ? String(item.date) : week;
          const bought = item?.status === 'bought' && parseAmount(item?.actualAmt) !== null;
          items.push({
            id: safeId(item?.id, itemIds, 'p'),
            name, amt, date,
            status: bought ? 'bought' : 'planned',
            ...(bought ? {
              actualAmt: parseAmount(item.actualAmt),
              actualDate: validDate(item?.actualDate) ? String(item.actualDate) : date,
              ...(item?.expenseId ? { expenseId: String(item.expenseId).slice(0, 64) } : {})
            } : {})
          });
        }
        if (plan.active !== true && !items.length) continue;
        cleanRow[id] = { active: plan.active === true, items };
      }
      if (Object.keys(cleanRow).length) out.plans[week] = cleanRow;
    }
  }

  const expIds = new Set();
  out.expenses = [];
  for (const e of (Array.isArray(raw.expenses) ? raw.expenses : [])) {
    if (!e || typeof e !== 'object' || !validDate(e.date)) continue;
    const amt = parseAmount(e.amt);
    if (amt === null) continue;
    out.expenses.push({
      id: safeId(e.id, expIds, 'e'),
      cat: mappedCat(e.cat),
      amt,
      note: String(e.note ?? '').trim().slice(0, 80),
      date: String(e.date),
      type: e.type === 'refund' ? 'refund' : 'expense',
      ...(e.recurringId && recMap.has(String(e.recurringId)) ? { recurringId: recMap.get(String(e.recurringId)) } : {}),
      ...(e.planId ? { planId: String(e.planId).slice(0, 64) } : {})
    });
  }

  if (raw.monthLimits && typeof raw.monthLimits === 'object' && !Array.isArray(raw.monthLimits)) {
    for (const [m, row] of Object.entries(raw.monthLimits)) {
      if (!/^\d{4}-\d{2}$/.test(m) || !row || typeof row !== 'object') continue;
      const clean = {};
      for (const [cid, value] of Object.entries(row)) {
        const id = mappedCat(cid);
        const limit = parseLimit(value);
        if (id && limit !== null) clean[id] = limit;
      }
      if (Object.keys(clean).length) out.monthLimits[m] = clean;
    }
  }

  if (raw.recurringSkips && typeof raw.recurringSkips === 'object') {
    for (const [rid, months] of Object.entries(raw.recurringSkips)) {
      const id = recMap.get(rid) || (recIds.has(rid) ? rid : null);
      if (!id || !Array.isArray(months)) continue;
      out.recurringSkips[id] = [...new Set(months.filter(m => /^\d{4}-\d{2}(-\d{2})?$/.test(m)))];
    }
  }

  const meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
  out.meta = {
    lastExport: validDate(meta.lastExport) ? meta.lastExport : null,
    countAtExport: Math.max(0, Math.round(num(meta.countAtExport))),
    snoozedUntil: validDate(meta.snoozedUntil) ? meta.snoozedUntil : null,
    createdAt: typeof meta.createdAt === 'string' ? meta.createdAt.slice(0, 40) : out.meta.createdAt
  };
  return out;
}

export const catName = (state, id) => (state.categories.find(c => c.id === id) || { name: 'Uncategorised' }).name;

export function limitFor(state, catId, key, period = 'month', weekStart = 0) {
  if (period === 'week') {
    const row = state.weekOverrides?.[key];
    if (row && has(row, catId)) return num(row[catId]);
    if (!state.weeklyLimits || !has(state.weeklyLimits, catId)) return null;
    const value = state.weeklyLimits[catId];
    return value === null || value === undefined ? null : num(value);
  }
  const row = state.monthLimits?.[key];
  if (row && has(row, catId)) return num(row[catId]);
  return num(state.categories.find(c => c.id === catId)?.limit);
}
export const budgetFor = (state, key, period = 'month', weekStart = 0) =>
  round2(state.categories.reduce((t, c) => t + limitFor(state, c.id, key, period, weekStart), 0));

// Money actually available for a period: logged pay (with defaults) + any rolled-over remainder.
export function payFor(state, key, period = 'month', weekStart = 0) {
  const income = state.income || {};
  if (period === 'week') {
    const weekly = income.weekly || {};
    return round2(has(weekly, key) ? num(weekly[key]) : num(income.weeklyDefault));
  }
  const monthly = income.monthly || {};
  if (has(monthly, key)) return round2(num(monthly[key]));
  const weekly = income.weekly || {};
  const weeks = weeksInMonth(key, weekStart);
  const fromWeeks = round2(weeks.reduce((total, week) =>
    total + (has(weekly, week) ? num(weekly[week]) : num(income.weeklyDefault)), 0));
  if (fromWeeks > 0 || !num(income.monthlyDefault)) return fromWeeks;
  return round2(num(income.monthlyDefault));
}
export function carryIn(state, key, period = 'month', weekStart = 0) {
  const previous = shiftPeriod(key, -1, period, weekStart);
  const decision = state.remainders?.[periodTag(period, previous)];
  if (decision?.action === 'rollover') return round2(num(decision.amount));
  if (decision?.action === 'invest') return 0;
  // No explicit choice yet: honour the existing rollover preference for one period.
  if (!state.rollover) return 0;
  const previousExpenses = expensesForPeriod(state.expenses, previous, period, weekStart);
  return unallocatedFor(state, previousExpenses, previous, period, weekStart, false);
}
export const periodBudget = (state, key, period = 'month', weekStart = 0) =>
  round2(payFor(state, key, period, weekStart) + carryIn(state, key, period, weekStart));

export function allocationFor(state, catId, key, period = 'month') {
  const row = state.allocations?.[period]?.[key];
  return row && has(row, catId) ? round2(num(row[catId])) : 0;
}
export const hasAllocation = (state, catId, key, period = 'month') =>
  !!state.allocations?.[period]?.[key] && has(state.allocations[period][key], catId) &&
  state.allocations[period][key][catId] !== null && state.allocations[period][key][catId] !== undefined;
export const allocatedFor = (state, key, period = 'month', categories = state.categories) =>
  round2(categories.reduce((total, c) => total + allocationFor(state, c.id, key, period), 0));

export function unallocatedFor(state, expenses, key, period = 'month', weekStart = 0, includeCarry = true) {
  const row = state.allocations?.[period]?.[key] || {};
  const spentWithoutAllocation = round2((expenses || []).reduce((total, e) => {
    const cat = e?.cat || '';
    return has(row, cat) && num(row[cat]) > 0 ? total : total + signed(e);
  }, 0));
  const budget = includeCarry ? periodBudget(state, key, period, weekStart) : payFor(state, key, period, weekStart);
  return round2(Math.max(0, budget - allocatedFor(state, key, period) - spentWithoutAllocation));
}
export function decideRemainder(state, key, period, action, expenses = state.expenses, weekStart = 0) {
  if (action !== 'invest' && action !== 'rollover') return state;
  const amount = unallocatedFor(state, expenses, key, period, weekStart);
  return {
    ...state,
    remainders: {
      ...(state.remainders || {}),
      [periodTag(period, key)]: { action, amount, at: new Date().toISOString() }
    }
  };
}
export const remainderDecision = (state, key, period = 'month') => state.remainders?.[periodTag(period, key)] || null;

export const signed = e => (e?.type === 'refund' ? -round2(num(e.amt)) : round2(num(e.amt)));
export const sum = expenses => round2((expenses || []).reduce((t, e) => t + signed(e), 0));
export function byCategory(expenses) {
  const by = Object.create(null);
  for (const e of expenses || []) {
    const key = e.cat || '';
    by[key] = round2(num(by[key]) + signed(e));
  }
  return by;
}

export const planFor = (state, week, catId) => state.plans?.[week]?.[catId] || null;
export const planIsActive = (state, week, catId) => planFor(state, week, catId)?.active === true;
export function planItemsFor(state, week, catId, date = null) {
  const plan = planFor(state, week, catId);
  return (plan?.items || []).filter(item => !date || item.date === date);
}
export function plannedExpenseFor(state, date, catId, weekStart = 0) {
  if (!validDate(date) || !catId) return { active: false, week: '', items: [] };
  const week = weekStartFor(date, weekStart);
  const active = planIsActive(state, week, catId);
  return { active, week, items: active ? planItemsFor(state, week, catId, date) : [] };
}
export const plannedFor = (state, week, catId) => round2(planItemsFor(state, week, catId)
  .filter(item => item.status !== 'bought')
  .reduce((total, item) => total + num(item.amt), 0));
export const plannedForMonth = (state, month, catId, weekStart = 0) =>
  round2(planItemsForPeriod(state, month, 'month', weekStart)
    .filter(item => item.cat === catId && item.status !== 'bought')
    .reduce((total, item) => total + num(item.amt), 0));
export function planItemsForWeek(state, week) {
  const out = [];
  for (const [cat, plan] of Object.entries(state.plans?.[week] || {})) {
    for (const item of (plan.items || [])) out.push({ ...item, cat, week });
  }
  return out;
}
export function planItemsForPeriod(state, key, period = 'week', weekStart = 0) {
  const weeks = period === 'week' ? [key] : weeksInMonth(key, weekStart);
  const { start, end } = periodRange(key, period);
  return weeks.flatMap(week => planItemsForWeek(state, week))
    .filter(item => item.date >= start && item.date <= end);
}
export function planItemById(state, id) {
  for (const [week, row] of Object.entries(state.plans || {})) {
    for (const [cat, plan] of Object.entries(row || {})) {
      const item = (plan.items || []).find(x => x.id === id);
      if (item) return { week, cat, plan, item };
    }
  }
  return null;
}
export function dailyPlanMax(state, week, catId, allocation, now = new Date()) {
  const today = `${ym(now)}-${pad(now.getDate())}`;
  const end = addDays(week, 6);
  const start = week > today ? week : today;
  const items = planItemsFor(state, week, catId);
  const spent = expensesForPeriod(state.expenses, week, 'week', state.weekStart).filter(e => e.cat === catId);
  const remaining = round2(num(allocation) - plannedFor(state, week, catId) - sum(spent));
  if (start > end) return { amount: 0, remaining, days: 0 };
  let days = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (!items.some(item => item.date === date) && !spent.some(e => e.date === date)) days++;
  }
  return { amount: days > 0 ? round2(Math.max(0, remaining) / days) : 0, remaining, days };
}

export const status = (spent, limit) => (limit > 0 ? (spent > limit ? 'over' : spent >= limit * 0.85 ? 'warn' : '') : '');

export const shiftMonth = (key, delta) => {
  const [y, m] = String(key).split('-').map(Number);
  return ym(new Date(y, m - 1 + delta, 1));
};
export const monthLength = key => { const [y, m] = String(key).split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const dateInMonth = (key, day) => `${key}-${pad(Math.min(Math.max(1, day), monthLength(key)))}`;
export function daysLeft(key, now = new Date(), period = 'month', weekStart = 0) {
  const today = `${ym(now)}-${pad(now.getDate())}`;
  if (period === 'week') {
    const { start, end } = weekRange(key);
    if (today < start || today > end) return 0;
    const [y1, m1, d1] = today.split('-').map(Number);
    const [y2, m2, d2] = end.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
  }
  if (key !== ym(now)) return 0;
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
}

// Fill in monthly and weekly recurring entries up to `throughMonth`/`throughDate`.
export function materialize(state, throughMonth = ym(new Date()), throughDate = null) {
  if (!/^\d{4}-\d{2}$/.test(throughMonth)) return { state, changed: false };
  const end = validDate(throughDate) ? String(throughDate) : dateInMonth(throughMonth, 31);
  const seen = new Set(state.expenses.filter(e => e.recurringId).map(e => `${e.recurringId}|${e.date}`));
  const added = [];
  for (const r of state.recurring) {
    const skips = state.recurringSkips[r.id] || [];
    if (r.freq === 'week') {
      const start = validDate(r.startDate) ? r.startDate : dateInMonth(r.startMonth, r.day);
      if (start > end) continue;
      for (let date = start, i = 0; date <= end && i < 520; i++, date = addDays(date, 7)) {
        const key = `${r.id}|${date}`;
        if (seen.has(key) || skips.includes(date)) continue;
        added.push({ id: uid(), cat: r.cat, amt: r.amt, note: r.note, date, type: 'expense', recurringId: r.id });
        seen.add(key);
      }
      continue;
    }
    if (r.startMonth > throughMonth) continue;
    let month = r.startMonth;
    for (let i = 0; month <= throughMonth && i < 120; i++, month = shiftMonth(month, 1)) {
      const date = dateInMonth(month, r.day);
      const key = `${r.id}|${date}`;
      if (seen.has(key) || skips.includes(month) || skips.includes(date)) continue;
      added.push({ id: uid(), cat: r.cat, amt: r.amt, note: r.note, date, type: 'expense', recurringId: r.id });
      seen.add(key);
    }
  }
  return added.length ? { state: { ...state, expenses: [...state.expenses, ...added] }, changed: true } : { state, changed: false };
}

export function insights(expenses, previous, by) {
  const spent = sum(expenses);
  const prior = sum(previous);
  const top = Object.entries(by).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0] || null;
  return { top, delta: prior > 0 ? round2(((spent - prior) / prior) * 100) : null };
}

export function csvFor(expenses, state) {
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const lines = ['Date,Category,Type,Amount,Note'];
  for (const e of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    lines.push([q(e.date), q(catName(state, e.cat)), q(e.type === 'refund' ? 'Refund' : 'Expense'), q(round2(e.amt).toFixed(2)), q(e.note || '')].join(','));
  }
  return lines.join('\r\n');
}

export const exportEnvelope = (state, at = new Date()) => ({
  app: APP, schemaVersion: SCHEMA, exportedAt: at.toISOString(), data: state
});

export function parseBackup(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid backup');
  if (parsed.app && parsed.app !== APP) throw new Error('Wrong app');
  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (!Array.isArray(data.categories) || !Array.isArray(data.expenses)) throw new Error('Invalid backup');
  return {
    state: normalize(data),
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    schemaVersion: num(parsed.schemaVersion ?? data.v ?? 1, 1)
  };
}

export function mergeStates(current, incoming) {
  const out = normalize(current);
  const counts = { categories: 0, expenses: 0, recurring: 0 };
  const catIds = new Set(out.categories.map(c => c.id));
  for (const c of incoming.categories) {
    if (catIds.has(c.id)) continue;
    out.categories.push({ ...c }); catIds.add(c.id); counts.categories++;
  }
  const expIds = new Set(out.expenses.map(e => e.id));
  for (const e of incoming.expenses) {
    if (expIds.has(e.id)) continue;
    out.expenses.push({ ...e }); expIds.add(e.id); counts.expenses++;
  }
  const recIds = new Set(out.recurring.map(r => r.id));
  for (const r of incoming.recurring) {
    if (recIds.has(r.id)) continue;
    out.recurring.push({ ...r }); recIds.add(r.id); counts.recurring++;
  }
  for (const [week, row] of Object.entries(incoming.plans || {})) {
    if (!out.plans[week]) out.plans[week] = {};
    for (const [cid, plan] of Object.entries(row || {})) {
      if (!out.plans[week][cid]) {
        out.plans[week][cid] = { active: plan.active === true, items: (plan.items || []).map(item => ({ ...item })) };
        continue;
      }
      const itemIds = new Set(out.plans[week][cid].items.map(item => item.id));
      for (const item of (plan.items || [])) {
        if (itemIds.has(item.id)) continue;
        out.plans[week][cid].items.push({ ...item });
        itemIds.add(item.id);
      }
      if (plan.active === true) out.plans[week][cid].active = true;
    }
  }
  for (const [m, row] of Object.entries(incoming.monthLimits || {})) {
    if (!out.monthLimits[m]) out.monthLimits[m] = {};
    for (const [cid, value] of Object.entries(row)) if (!Object.prototype.hasOwnProperty.call(out.monthLimits[m], cid)) out.monthLimits[m][cid] = value;
  }
  for (const [rid, months] of Object.entries(incoming.recurringSkips || {})) {
    out.recurringSkips[rid] = [...new Set([...(out.recurringSkips[rid] || []), ...months])];
  }
  for (const [cid, limit] of Object.entries(incoming.weeklyLimits || {})) {
    if (!has(out.weeklyLimits, cid)) out.weeklyLimits[cid] = limit;
  }
  for (const [key, row] of Object.entries(incoming.weekOverrides || {})) {
    if (!out.weekOverrides[key]) out.weekOverrides[key] = {};
    for (const [cid, limit] of Object.entries(row)) if (!has(out.weekOverrides[key], cid)) out.weekOverrides[key][cid] = limit;
  }
  for (const scope of ['weekly', 'monthly']) {
    if (!num(out.income[`${scope}Default`])) out.income[`${scope}Default`] = num(incoming.income?.[`${scope}Default`]);
    for (const [key, amount] of Object.entries(incoming.income?.[scope] || {})) {
      if (!has(out.income[scope], key)) out.income[scope][key] = amount;
    }
  }
  for (const p of ['week', 'month']) {
    for (const [key, row] of Object.entries(incoming.allocations?.[p] || {})) {
      if (!out.allocations[p][key]) out.allocations[p][key] = {};
      for (const [cid, amount] of Object.entries(row)) if (!has(out.allocations[p][key], cid)) out.allocations[p][key][cid] = amount;
    }
  }
  for (const [tag, decision] of Object.entries(incoming.remainders || {})) {
    if (!has(out.remainders, tag)) out.remainders[tag] = { ...decision };
  }
  return { state: out, counts };
}
