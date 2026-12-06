import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowWelcome } from '../core.js';

test('welcome shows for a brand-new visitor in a browser tab', () => {
  assert.equal(shouldShowWelcome({ standalone: false, hasSavedData: false, flag: null }), true);
  assert.equal(shouldShowWelcome(), true);
});

test('welcome never shows inside the installed app', () => {
  assert.equal(shouldShowWelcome({ standalone: true, hasSavedData: false, flag: null }), false);
});

test('welcome never shows when data already exists', () => {
  assert.equal(shouldShowWelcome({ hasSavedData: true }), false);
});

test('welcome never repeats after the visitor chose installed or browser', () => {
  assert.equal(shouldShowWelcome({ flag: 'browser' }), false);
  assert.equal(shouldShowWelcome({ flag: 'installed' }), false);
});
