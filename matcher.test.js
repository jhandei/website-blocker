const test = require('node:test');
const assert = require('node:assert');
const { parseRule } = require('./matcher.js');

test('parseRule: bare domain has no path', () => {
  assert.deepStrictEqual(parseRule('youtube.com'), {
    host: 'youtube.com', path: null, source: 'youtube.com'
  });
});

test('parseRule: strips protocol, www, trailing slash', () => {
  assert.strictEqual(parseRule('https://www.youtube.com/').host, 'youtube.com');
  assert.strictEqual(parseRule('https://www.youtube.com/').path, null);
});

test('parseRule: keeps a path', () => {
  assert.strictEqual(parseRule('youtube.com/shorts').path, '/shorts');
});

test('parseRule: trailing /** and /* are sugar for the same path', () => {
  assert.strictEqual(parseRule('youtube.com/shorts/**').path, '/shorts');
  assert.strictEqual(parseRule('youtube.com/shorts/*').path, '/shorts');
  assert.strictEqual(parseRule('youtube.com/shorts/').path, '/shorts');
});

test('parseRule: a bare /** is a whole-domain rule', () => {
  assert.strictEqual(parseRule('youtube.com/**').path, null);
});

test('parseRule: preserves interior wildcards', () => {
  assert.strictEqual(parseRule('reddit.com/r/*/comments').path, '/r/*/comments');
});

test('parseRule: lowercases', () => {
  assert.strictEqual(parseRule('YouTube.COM/Shorts').host, 'youtube.com');
  assert.strictEqual(parseRule('YouTube.COM/Shorts').path, '/shorts');
});

test('parseRule: rejects garbage', () => {
  assert.strictEqual(parseRule('not a domain'), null);
  assert.strictEqual(parseRule(''), null);
  assert.strictEqual(parseRule('   '), null);
  assert.strictEqual(parseRule('/shorts'), null);
  assert.strictEqual(parseRule('localhost'), null);
  assert.strictEqual(parseRule(null), null);
  assert.strictEqual(parseRule(undefined), null);
  assert.strictEqual(parseRule(42), null);
});
