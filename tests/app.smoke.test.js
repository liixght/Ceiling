import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stub: enough to import the real app module and verify startup.
const nodes = new Map();
const makeNode = selector => ({
  selector,
  innerHTML: '', textContent: '', value: '', hidden: false, disabled: false,
  dataset: {}, attributes: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute(k, v) { this.attributes[k] = String(v); },
  getAttribute(k) { return this.attributes[k] ?? null; },
  removeAttribute(k) { delete this.attributes[k]; },
  addEventListener() {},
  focus() {}, click() {}, after() {}, showModal() {}, close() {},
  querySelector() { return makeNode('child'); },
  querySelectorAll() { return []; },
  elements: {}
});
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
