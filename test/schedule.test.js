const assert = require('assert');
const { test } = require('./helpers');
const {
  parseTimeToMinutes,
  minutesSinceMidnight,
  isWithinWindow,
  isSiteAllowedBySchedule,
} = require('../lib/schedule');

test('parseTimeToMinutes converts HH:MM to minutes since midnight', () => {
  assert.strictEqual(parseTimeToMinutes('18:30'), 1110);
  assert.strictEqual(parseTimeToMinutes('00:00'), 0);
  assert.strictEqual(parseTimeToMinutes('23:59'), 1439);
});

test('minutesSinceMidnight reads hours/minutes off a Date', () => {
  assert.strictEqual(minutesSinceMidnight(new Date(2026, 6, 16, 18, 30)), 1110);
});

test('isWithinWindow handles a same-day window', () => {
  assert.strictEqual(isWithinWindow(1110, 1080, 1140), true); // 18:30 within 18:00-19:00
  assert.strictEqual(isWithinWindow(1000, 1080, 1140), false); // 16:40 outside 18:00-19:00
  assert.strictEqual(isWithinWindow(1080, 1080, 1140), true); // start boundary is inclusive
  assert.strictEqual(isWithinWindow(1140, 1080, 1140), false); // end boundary is exclusive
});

test('isWithinWindow handles a midnight-wrapping window', () => {
  const start = parseTimeToMinutes('22:00');
  const end = parseTimeToMinutes('02:00');
  assert.strictEqual(isWithinWindow(parseTimeToMinutes('23:30'), start, end), true);
  assert.strictEqual(isWithinWindow(parseTimeToMinutes('01:00'), start, end), true);
  assert.strictEqual(isWithinWindow(parseTimeToMinutes('10:00'), start, end), false);
});

test('isWithinWindow treats an equal start/end as never allowed', () => {
  assert.strictEqual(isWithinWindow(500, 500, 500), false);
});

test('isSiteAllowedBySchedule respects enabled flag and window', () => {
  const date = new Date(2026, 6, 16, 18, 30);
  assert.strictEqual(
    isSiteAllowedBySchedule({ enabled: false, start: '18:00', end: '19:00' }, date),
    false
  );
  assert.strictEqual(
    isSiteAllowedBySchedule({ enabled: true, start: '18:00', end: '19:00' }, date),
    true
  );
  assert.strictEqual(isSiteAllowedBySchedule(undefined, date), false);
});
