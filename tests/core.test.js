import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults, normalize, parseAmount, parseLimit, validDate, round2, sum, byCategory,
  signed, status, limitFor, budgetFor, shiftMonth, dateInMonth, materialize,
  insights, csvFor, exportEnvelope, parseBackup, mergeStates,
  weekStartFor, weekRange, shiftPeriod, expensesForPeriod, periodRange, daysLeft,
  defaultDateForPeriod, isWeekStart, monthlyToWeekly
} from '../core.js';

test('defaults are v3 with monthly and weekly settings', () => {
  const d = defaults();
  assert.equal(d.v, 3);
  assert.equal(d.categories.length, 5);
  assert.deepEqual(d.expenses, []);
  assert.deepEqual(d.recurring, []);
  assert.equal(d.rollover, false);
  assert.equal(d.period, 'month');
  assert.equal(d.weekStart, 0);
  assert.equal(d.weeklyLimits.food, monthlyToWeekly(40000));
  assert.deepEqual(d.weekOverrides, {});
});

test('normalize rejects corrupt records instead of crashing later', () => {
  const s = normalize({
    currency: '₦',
    categories: [{ id: 'food', name: 'Food', limit: 100 }],
    expenses: [{}, { id: 'e1', cat: 'food', amt: 10, date: '2026-13-45' }, { id: 'e2', cat: 'food', amt: 12, date: '2026-11-03' }, null]
  });
  assert.equal(s.expenses.length, 1);
  assert.equal(s.expenses[0].date, '2026-11-03');
  assert.equal(sum(s.expenses), 12);
});

test('normalize strips unsafe ids and remaps references', () => {
  const s = normalize({
    categories: [{ id: 'a" onmouseover="bad', name: 'A', limit: 5 }],
    expenses: [{ id: '<img>', cat: 'a" onmouseover="bad', amt: 3, date: '2026-11-01' }],
    recurring: [{ id: 'rec-id', cat: 'a" onmouseover="bad', amt: 3, day: 2, startMonth: '2026-11' }]
  });
  assert.match(s.categories[0].id, /^[A-Za-z0-9_-]+$/);
  assert.equal(s.expenses[0].cat, s.categories[0].id);
  assert.equal(s.recurring[0].cat, s.categories[0].id);
  assert.equal(s.expenses[0].id, s.expenses[0].id.replace(/[^A-Za-z0-9_-]/g, ''));
});

test('normalize deduplicates ids', () => {
  const s = normalize({
    categories: [],
    expenses: [
      { id: 'same', cat: '', amt: 1, date: '2026-11-01' },
      { id: 'same', cat: '', amt: 2, date: '2026-11-02' }
    ]
  });
  assert.notEqual(s.expenses[0].id, s.expenses[1].id);
});

test('parseAmount is strict and finite', () => {
  assert.equal(parseAmount('12,000'), 12000);
  assert.equal(parseAmount('0.5'), 0.5);
  assert.equal(parseAmount('Infinity'), null);
  assert.equal(parseAmount('12abc'), null);
  assert.equal(parseAmount('1.2.3'), null);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount(''), null);
});

test('parseLimit clamps to non-negative and finite', () => {
  assert.equal(parseLimit(''), 0);
  assert.equal(parseLimit('-5000'), null);
  assert.equal(parseLimit('1,000.50'), 1000.5);
  assert.equal(parseLimit('1.234'), null);
});

test('validDate rejects calendar-invalid dates', () => {
  assert.equal(validDate('2026-13-45'), false);
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2026-02-28'), true);
  assert.equal(validDate('2024-02-29'), true);
});

test('money math is numeric, signed and rounded', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(sum([{ amt: '10' }, { amt: 20 }]), 30);
  assert.equal(sum([{ amt: undefined }]), 0);
  assert.equal(signed({ amt: 5, type: 'refund' }), -5);
  assert.equal(sum([{ amt: 10 }, { amt: 3, type: 'refund' }]), 7);
});

test('byCategory is prototype-safe', () => {
  const by = byCategory([{ cat: '__proto__', amt: 5 }, { cat: '__proto__', amt: 2, type: 'refund' }]);
  assert.equal(by['__proto__'], 3);
  assert.equal(Object.getPrototypeOf(by), null);
});

test('status thresholds', () => {
  assert.equal(status(100, 100), 'warn');
  assert.equal(status(86, 100), 'warn');
  assert.equal(status(101, 100), 'over');
  assert.equal(status(50, 0), '');
});

test('month overrides and rollover inputs', () => {
  const s = normalize({
    categories: [{ id: 'a', name: 'A', limit: 100 }],
    monthLimits: { '2026-11': { a: 60 } }
  });
  assert.equal(limitFor(s, 'a', '2026-11'), 60);
  assert.equal(limitFor(s, 'a', '2026-12'), 100);
  assert.equal(budgetFor(s, '2026-11'), 60);
  assert.equal(budgetFor(s, '2026-12'), 100);
});

test('month helpers handle year boundaries and short months', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(dateInMonth('2026-02', 31), '2026-02-28');
  assert.equal(dateInMonth('2024-02', 31), '2024-02-29');
});

test('weeks start on the configured weekday, Sunday by default', () => {
  assert.equal(weekStartFor('2026-11-29', 0), '2026-11-29');
  assert.equal(weekStartFor('2026-11-29', 1), '2026-11-23');
  assert.deepEqual(weekRange('2026-11-29'), { start: '2026-11-29', end: '2026-12-05' });
  assert.equal(isWeekStart('2026-11-25', 0), false);
  assert.equal(isWeekStart('2026-11-29', 0), true);
  assert.equal(shiftPeriod('2026-11-29', -1, 'week', 0), '2026-11-22');
  assert.equal(shiftPeriod('2026-11', -1, 'month'), '2026-10');
});

test('period filtering uses inclusive date ranges across month boundaries', () => {
  const expenses = [
    { date: '2026-11-28' }, { date: '2026-11-29' }, { date: '2026-12-05' }, { date: '2026-12-06' }
  ];
  assert.deepEqual(expensesForPeriod(expenses, '2026-11-29', 'week', 0).map(e => e.date), ['2026-11-29', '2026-12-05']);
  assert.deepEqual(periodRange('2026-11', 'month'), { start: '2026-11-01', end: '2026-11-30' });
  assert.equal(daysLeft('2026-11-29', new Date(2026, 10, 29), 'week', 0), 7);
  assert.equal(daysLeft('2026-11-22', new Date(2026, 10, 29), 'week', 0), 0);
  assert.equal(daysLeft('2026-11', new Date(2026, 10, 29), 'month', 0), 2);
});

test('weekly limits are separate from monthly limits and support per-week overrides', () => {
  const s = normalize({
    categories: [{ id: 'a', name: 'A', limit: 100 }],
    weeklyLimits: { a: 50 },
    weekOverrides: { '2026-11-29': { a: 70 } },
    period: 'week', weekStart: 0
  });
  assert.equal(s.period, 'week');
  assert.equal(limitFor(s, 'a', '2026-12-06', 'week', 0), 50);
  assert.equal(limitFor(s, 'a', '2026-11-29', 'week', 0), 70);
  assert.equal(limitFor(s, 'a', '2026-11', 'month'), 100);
  assert.equal(budgetFor(s, '2026-12-06', 'week', 0), 50);
});

test('v2 data migrates to derived weekly limits and validates week overrides', () => {
  const s = normalize({
    v: 2,
    categories: [{ id: 'a', name: 'A', limit: 100 }],
    weekOverrides: { '2026-11-25': { a: 10 }, '2026-11-29': { a: 20 } }
  });
  assert.equal(s.v, 3);
  assert.equal(s.weeklyLimits.a, monthlyToWeekly(100));
  assert.deepEqual(s.weekOverrides, { '2026-11-29': { a: 20 } });
  assert.equal(defaultDateForPeriod('2026-11-29', 'week', 0, new Date(2026, 10, 29)), '2026-11-29');
  assert.equal(defaultDateForPeriod('2026-11-22', 'week', 0, new Date(2026, 10, 29)), '2026-11-22');
});

test('materialize fills months once and honours skips', () => {
  const base = normalize({
    categories: [{ id: 'a', name: 'A', limit: 0 }],
    recurring: [{ id: 'r', cat: 'a', amt: 5, day: 31, startMonth: '2026-01' }],
    recurringSkips: { r: ['2026-02'] }
  });
  const first = materialize(base, '2026-03');
  assert.equal(first.state.expenses.length, 2);
  assert.deepEqual(first.state.expenses.map(e => e.date), ['2026-01-31', '2026-03-31']);
  const second = materialize(first.state, '2026-03');
  assert.equal(second.changed, false);
});

test('insights pick top category and month delta', () => {
  const ex = [{ cat: 'a', amt: 10 }, { cat: 'b', amt: 4 }];
  const prev = [{ amt: 7 }];
  const result = insights(ex, prev, byCategory(ex));
  assert.deepEqual(result.top, ['a', 10]);
  assert.equal(result.delta, round2((14 - 7) / 7 * 100));
});

test('CSV escapes quotes and signs', () => {
  const s = normalize({ categories: [{ id: 'a', name: 'A "B"', limit: 0 }] });
  const csv = csvFor([{ date: '2026-11-01', cat: 'a', amt: 2, note: 'hi, "there"', type: 'expense' }], s);
  assert.match(csv, /"A ""B"""/);
  assert.match(csv, /"hi, ""there"""/);
});

test('backup envelope round-trips and legacy imports still work', () => {
  const s = normalize({ categories: [{ id: 'a', name: 'A', limit: 1 }], expenses: [{ id: 'e', cat: 'a', amt: 2, date: '2026-11-01' }] });
  const parsed = parseBackup(JSON.stringify(exportEnvelope(s)));
  assert.equal(parsed.state.expenses.length, 1);
  assert.equal(parsed.schemaVersion, 3);
  const legacy = parseBackup(JSON.stringify({ categories: [], expenses: [{ id: 'e', amt: 1, date: '2026-11-01' }] }));
  assert.equal(legacy.state.expenses.length, 1);
  assert.throws(() => parseBackup('{"app":"other","categories":[],"expenses":[]}'));
  assert.throws(() => parseBackup('not json'));
});

test('merge adds new records by id and keeps existing ones', () => {
  const current = normalize({
    categories: [{ id: 'a', name: 'Old', limit: 10 }],
    expenses: [{ id: 'e1', cat: 'a', amt: 5, date: '2026-11-01' }]
  });
  const incoming = normalize({
    categories: [{ id: 'a', name: 'New', limit: 99 }, { id: 'b', name: 'B', limit: 20 }],
    expenses: [{ id: 'e1', cat: 'a', amt: 50, date: '2026-11-01' }, { id: 'e2', cat: 'b', amt: 2, date: '2026-11-02' }]
  });
  const merged = mergeStates(current, incoming);
  assert.equal(merged.counts.categories, 1);
  assert.equal(merged.counts.expenses, 1);
  assert.equal(merged.state.categories.find(c => c.id === 'a').name, 'Old');
  assert.equal(merged.state.expenses.length, 2);
});

test('merge adds weekly limits and week overrides without clobbering current values', () => {
  const current = normalize({
    categories: [{ id: 'a', name: 'A', limit: 100 }],
    weeklyLimits: { a: 23.09 },
    weekOverrides: { '2026-11-29': { a: 30 } }
  });
  const incoming = normalize({
    categories: [{ id: 'a', name: 'A', limit: 100 }, { id: 'b', name: 'B', limit: 50 }],
    weeklyLimits: { a: 99, b: 11.55 },
    weekOverrides: { '2026-11-29': { a: 99 }, '2026-12-06': { b: 12 } }
  });
  const merged = mergeStates(current, incoming).state;
  assert.equal(merged.weeklyLimits.a, 23.09);
  assert.equal(merged.weeklyLimits.b, 11.55);
  assert.equal(merged.weekOverrides['2026-11-29'].a, 30);
  assert.equal(merged.weekOverrides['2026-12-06'].b, 12);
});
