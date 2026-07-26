const assert = require('assert');
const { test } = require('./helpers');
const { getLockoutSeconds } = require('../lib/lockout');

test('getLockoutSeconds follows the escalating table', () => {
  assert.strictEqual(getLockoutSeconds(0), 0);
  assert.strictEqual(getLockoutSeconds(1), 0);
  assert.strictEqual(getLockoutSeconds(2), 0);
  assert.strictEqual(getLockoutSeconds(3), 30);
  assert.strictEqual(getLockoutSeconds(4), 60);
  assert.strictEqual(getLockoutSeconds(5), 300);
  assert.strictEqual(getLockoutSeconds(6), 1800);
  assert.strictEqual(getLockoutSeconds(7), 1800);
  assert.strictEqual(getLockoutSeconds(100), 1800);
});
