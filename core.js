// Ceiling core — pure logic only. No DOM, no localStorage, no side effects.
export const KEY = 'ceiling.v1';
export const APP = 'ceiling';
export const SCHEMA = 2;

export const uid = () => (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 10));
export const pad = n => String(n).padStart(2, '0');
export const ym = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const todayStr = () => { const d = new Date(); return `${ym(d)}-${pad(d.getDate())}`; };
export const num = (n, fallback = 0) => { const x = Number(n); return Number.isFinite(x) ? x : fallback; };
export const round2 = n => Math.round((num(n) + Number.EPSILON) * 100) / 100;

export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && ym(d) === s.slice(0, 7) && pad(d.getDate()) === s.slice(8, 10);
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
  if (s === '') return 0;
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
  return {
    app: APP, v: SCHEMA, currency: '₦',
    categories: [
      { id: 'food', name: 'Food', limit: 40000 },
      { id: 'transport', name: 'Transport', limit: 15000 },
      { id: 'fun', name: 'Entertainment', limit: 10000 },
      { id: 'data', name: 'Data and airtime', limit: 5000 },
      { id: 'other', name: 'Other', limit: 10000 }
    ],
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
    out.categories.push({ id, name, limit: limit === null ? 0 : limit });
  }
  const mappedCat = id => {
    const s = String(id ?? '');
    return catMap.has(s) ? catMap.get(s) : (catIds.has(s) ? s : '');
  };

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
    out.recurring.push({
      id, cat: mappedCat(r?.cat), amt,
      note: String(r?.note ?? '').trim().slice(0, 80),
      day: Math.min(31, Math.max(1, Math.round(num(r?.day, 1)))),
      startMonth
    });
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
      ...(e.recurringId && recMap.has(String(e.recurringId)) ? { recurringId: recMap.get(String(e.recurringId)) } : {})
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
      out.recurringSkips[id] = [...new Set(months.filter(m => /^\d{4}-\d{2}$/.test(m)))];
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

export function limitFor(state, catId, month) {
  const row = state.monthLimits?.[month];
  if (row && Object.prototype.hasOwnProperty.call(row, catId)) return num(row[catId]);
  return num(state.categories.find(c => c.id === catId)?.limit);
}
export const budgetFor = (state, month) => round2(state.categories.reduce((t, c) => t + limitFor(state, c.id, month), 0));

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
export const status = (spent, limit) => (limit > 0 ? (spent > limit ? 'over' : spent >= limit * 0.85 ? 'warn' : '') : '');

export const shiftMonth = (key, delta) => {
  const [y, m] = String(key).split('-').map(Number);
  return ym(new Date(y, m - 1 + delta, 1));
};
export const monthLength = key => { const [y, m] = String(key).split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const dateInMonth = (key, day) => `${key}-${pad(Math.min(Math.max(1, day), monthLength(key)))}`;
export function daysLeft(key, now = new Date()) {
  if (key !== ym(now)) return 0;
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
}

// Fill in monthly recurring entries up to (and including) `throughMonth`.
export function materialize(state, throughMonth = ym(new Date())) {
  if (!/^\d{4}-\d{2}$/.test(throughMonth)) return { state, changed: false };
  const seen = new Set(state.expenses.filter(e => e.recurringId).map(e => `${e.recurringId}|${e.date.slice(0, 7)}`));
  const added = [];
  for (const r of state.recurring) {
    if (r.startMonth > throughMonth) continue;
    let month = r.startMonth;
    for (let i = 0; month <= throughMonth && i < 120; i++, month = shiftMonth(month, 1)) {
      const key = `${r.id}|${month}`;
      if (seen.has(key) || (state.recurringSkips[r.id] || []).includes(month)) continue;
      added.push({ id: uid(), cat: r.cat, amt: r.amt, note: r.note, date: dateInMonth(month, r.day), type: 'expense', recurringId: r.id });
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
  for (const [m, row] of Object.entries(incoming.monthLimits || {})) {
    if (!out.monthLimits[m]) out.monthLimits[m] = {};
    for (const [cid, value] of Object.entries(row)) if (!Object.prototype.hasOwnProperty.call(out.monthLimits[m], cid)) out.monthLimits[m][cid] = value;
  }
  for (const [rid, months] of Object.entries(incoming.recurringSkips || {})) {
    out.recurringSkips[rid] = [...new Set([...(out.recurringSkips[rid] || []), ...months])];
  }
  return { state: out, counts };
}
