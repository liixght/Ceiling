import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stub: enough to import the real app module and verify startup.
const nodes = new Map();
const makeNode = selector => {
  const listeners = {};
  return {
    selector,
    innerHTML: '', textContent: '', value: '', hidden: false, disabled: false,
    open: false, dataset: {}, attributes: {}, listeners,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    removeAttribute(k) { delete this.attributes[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    focus() {}, click() {}, after() {},
    showModal() { this.open = true; },
    close() {
      this.open = false;
      const handlers = listeners.close || [];
      listeners.close = [];
      handlers.forEach(fn => fn());
    },
    querySelector() { return makeNode('child'); },
    querySelectorAll() { return []; },
    elements: {}
  };
};
const node = selector => {
  if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
  return nodes.get(selector);
};
const tabs = ['budget', 'history'].map(tab => Object.assign(makeNode(`tab:${tab}`), { dataset: { tab } }));
const periods = ['month', 'week'].map(period => Object.assign(makeNode(`period:${period}`), { dataset: { period } }));

globalThis.document = {
  querySelector: node,
  querySelectorAll: sel => (sel === '.tab' ? tabs : sel === '[data-period]' ? periods : []),
  documentElement: { style: { setProperty() {} }, dataset: {} }
};
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
globalThis.location = { protocol: 'https:', search: '' };
const saved = JSON.stringify({
  v: 4, period: 'week', weekStart: 0, currency: '₦',
  categories: [{ id: 'food', name: 'Food', limit: 100 }],
  weeklyLimits: { food: 25 },
  income: { weeklyDefault: 100, monthlyDefault: 0, weekly: {}, monthly: {} },
  allocations: { week: {}, month: {} },
  remainders: {},
  expenses: [{ id: 'e', cat: 'food', amt: 5, date: '2026-11-29' }],
  recurring: [], monthLimits: {}, weekOverrides: {}, recurringSkips: {},
  rollover: false, meta: { lastExport: '2026-11-01', countAtExport: 1 }
});
globalThis.localStorage = { getItem: () => saved, setItem() {} };

test('app starts in the saved weekly view and renders weekly budget copy', async () => {
  await import('../app.js');
  assert.match(node('#month').textContent, /–/);
  assert.match(node('#app').innerHTML, /Budget this week/);
  assert.match(node('#app').innerHTML, /Unallocated/);
  assert.match(node('#app').innerHTML, /Spending mix/);
  assert.match(node('#app').innerHTML, /Food/);
  assert.equal(periods.find(p => p.dataset.period === 'week').getAttribute('aria-pressed'), 'true');
  assert.match(node('#sheet').innerHTML, /Welcome to Ceiling/);
  assert.match(node('#sheet').innerHTML, /◎ button/);
});

test('iOS install hint stays hidden outside iOS Safari', () => {
  assert.doesNotMatch(node('#banner').innerHTML, /Add to Home Screen/);
});

test('in-app confirm dialog resolves the chosen action', async () => {
  const { askConfirm } = await import('../app.js');
  const accepted = askConfirm('Delete this expense?', { confirmLabel: 'Delete', danger: true });
  assert.equal(node('#confirm-title').textContent, 'Are you sure?');
  assert.equal(node('#confirm-msg').textContent, 'Delete this expense?');
  assert.equal(node('#confirm-yes').textContent, 'Delete');
  node('#confirm-yes').onclick();
  assert.equal(await accepted, true);

  const cancelled = askConfirm('Continue?');
  node('#confirm-no').onclick();
  assert.equal(await cancelled, false);
});

test('welcome screen renders install and browser choices', async () => {
  const { openWelcome } = await import('../app.js');
  let started = false;
  openWelcome(() => { started = true; });
  const html = node('#welcomedlg').innerHTML;
  assert.match(html, /Welcome to Ceiling/);
  assert.match(html, /Install Ceiling/);
  assert.match(html, /Use on browser instead/);
  node('#welcome-browser').onclick();
  assert.equal(started, true);
});
