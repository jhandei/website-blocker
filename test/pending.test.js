const assert = require('assert');
const { test } = require('./helpers');
const {
  computeReadyAt,
  remainingMs,
  isDue,
  hasElapsed,
  isDateDue,
  todayDateString,
  tomorrowDateString,
} = require('../lib/pending');

test('computeReadyAt adds minutes as milliseconds', () => {
  assert.strictEqual(computeReadyAt(1000, 15), 1000 + 15 * 60 * 1000);
});

test('remainingMs never goes negative', () => {
  assert.strictEqual(remainingMs(2000, 1000), 1000);
  assert.strictEqual(remainingMs(1000, 2000), 0);
});

test('isDue compares against now', () => {
  assert.strictEqual(isDue(1000, 1000), true);
  assert.strictEqual(isDue(1000, 999), false);
  assert.strictEqual(isDue(1000, 1001), true);
});

test('hasElapsed checks a start time plus a minute delay', () => {
  const start = 1000;
  const readyAt = start + 15 * 60 * 1000;
  assert.strictEqual(hasElapsed(start, 15, readyAt - 1), false);
  assert.strictEqual(hasElapsed(start, 15, readyAt), true);
});

test('todayDateString and tomorrowDateString format as YYYY-MM-DD', () => {
  assert.strictEqual(todayDateString(new Date(2026, 6, 16)), '2026-07-16');
  assert.strictEqual(tomorrowDateString(new Date(2026, 6, 16)), '2026-07-17');
  assert.strictEqual(tomorrowDateString(new Date(2026, 6, 31)), '2026-08-01');
});

test('isDateDue compares YYYY-MM-DD strings lexically', () => {
  assert.strictEqual(isDateDue('2026-07-17', '2026-07-17'), true);
  assert.strictEqual(isDateDue('2026-07-17', '2026-07-18'), true);
  assert.strictEqual(isDateDue('2026-07-17', '2026-07-16'), false);
});
