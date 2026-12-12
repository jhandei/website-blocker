const test = require('node:test');
const assert = require('node:assert');
const { parseRule, matchesUrl, hostHasPathRule, toDnrRules } = require('../matcher.js');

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

test('matchesUrl: bare domain still blocks everything, including subdomains', () => {
  const rules = ['youtube.com'];
  assert.strictEqual(matchesUrl('https://youtube.com/', rules), true);
  assert.strictEqual(matchesUrl('https://www.youtube.com/feed', rules), true);
  assert.strictEqual(matchesUrl('https://m.youtube.com/watch?v=x', rules), true);
  assert.strictEqual(matchesUrl('https://example.com/', rules), false);
});

test('matchesUrl: path rule leaves the rest of the domain alone', () => {
  const rules = ['youtube.com/shorts'];
  assert.strictEqual(matchesUrl('https://youtube.com/shorts', rules), true);
  assert.strictEqual(matchesUrl('https://youtube.com/shorts/abc123', rules), true);
  assert.strictEqual(matchesUrl('https://youtube.com/', rules), false);
  assert.strictEqual(matchesUrl('https://youtube.com/feed/subscriptions', rules), false);
});

test('matchesUrl: respects segment boundaries', () => {
  const rules = ['youtube.com/shorts'];
  assert.strictEqual(matchesUrl('https://youtube.com/shortsomething', rules), false);
  assert.strictEqual(matchesUrl('https://youtube.com/short', rules), false);
  assert.strictEqual(matchesUrl('https://youtube.com/shorts?a=1', rules), true);
});

test('matchesUrl: query string is part of the target', () => {
  assert.strictEqual(matchesUrl('https://youtube.com/watch?v=x', ['youtube.com/watch']), true);
});

test('matchesUrl: path rules apply to subdomains', () => {
  const rules = ['youtube.com/shorts'];
  assert.strictEqual(matchesUrl('https://m.youtube.com/shorts/abc', rules), true);
  assert.strictEqual(matchesUrl('https://www.youtube.com/shorts/abc', rules), true);
});

test('matchesUrl: wildcard does not cross a path segment', () => {
  const rules = ['reddit.com/r/*/comments'];
  assert.strictEqual(matchesUrl('https://reddit.com/r/foo/comments', rules), true);
  assert.strictEqual(matchesUrl('https://reddit.com/r/foo/comments/123', rules), true);
  assert.strictEqual(matchesUrl('https://reddit.com/r/a/b/comments', rules), false);
});

test('matchesUrl: case insensitive', () => {
  assert.strictEqual(matchesUrl('https://YouTube.com/Shorts/AB', ['youtube.com/shorts']), true);
});

test('matchesUrl: ignores malformed entries instead of throwing', () => {
  assert.strictEqual(matchesUrl('https://youtube.com/shorts', ['not a domain', 'youtube.com/shorts']), true);
  assert.strictEqual(matchesUrl('https://youtube.com/shorts', ['not a domain']), false);
});

test('matchesUrl: non-http and unparseable urls are never blocked', () => {
  assert.strictEqual(matchesUrl('chrome://extensions', ['youtube.com']), false);
  assert.strictEqual(matchesUrl('file:///tmp/x.html', ['youtube.com']), false);
  assert.strictEqual(matchesUrl('gibberish', ['youtube.com']), false);
});

test('hostHasPathRule: true only when a path rule covers the host', () => {
  assert.strictEqual(hostHasPathRule('youtube.com', ['youtube.com/shorts']), true);
  assert.strictEqual(hostHasPathRule('m.youtube.com', ['youtube.com/shorts']), true);
  assert.strictEqual(hostHasPathRule('youtube.com', ['youtube.com']), false);
  assert.strictEqual(hostHasPathRule('github.com', ['youtube.com/shorts']), false);
  assert.strictEqual(hostHasPathRule('youtube.com', []), false);
});

test('toDnrRules: domain rule emits the original pair of filters', () => {
  const rules = toDnrRules(['youtube.com'], 1);
  assert.deepStrictEqual(rules.map(r => r.condition.urlFilter), [
    '*://youtube.com/*',
    '*://*.youtube.com/*'
  ]);
  assert.deepStrictEqual(rules.map(r => r.id), [1, 2]);
  assert.strictEqual(rules[0].action.type, 'block');
  assert.deepStrictEqual(rules[0].condition.resourceTypes, ['main_frame']);
});

test('toDnrRules: path rule emits one anchored regexFilter covering subdomains', () => {
  const rules = toDnrRules(['youtube.com/shorts'], 1);
  assert.strictEqual(rules.length, 1);
  assert.strictEqual(rules[0].condition.urlFilter, undefined);
  assert.strictEqual(typeof rules[0].condition.regexFilter, 'string');
  assert.deepStrictEqual(rules[0].condition.resourceTypes, ['main_frame']);
});

// DNR must never block a URL matchesUrl allows: a network-level block cannot be undone in-page.
test('toDnrRules: path rules never over-block relative to matchesUrl', () => {
  const entries = ['youtube.com/shorts', 'youtube.com/watch?v=abc', 'en.wikipedia.org/wiki/c', 'x.com/a.b'];
  const urls = [
    'https://youtube.com/shorts', 'https://youtube.com/shorts/x', 'https://m.youtube.com/shorts?a=1',
    'https://youtube.com/shorts#frag', 'https://youtube.com:443/shorts/x',
    'https://youtube.com/shortsomething', 'https://youtube.com/shorts&x', 'https://youtube.com/shorts;x',
    'https://youtube.com/watch?v=abc', 'https://youtube.com/watch?v=abc&t=1', 'https://youtube.com/watch?v=abcd',
    'https://en.wikipedia.org/wiki/C', 'https://en.wikipedia.org/wiki/C++', 'https://en.wikipedia.org/wiki/C!',
    'https://x.com/a.b', 'https://x.com/aXb',
    'https://web.archive.org/web/2024/https://www.youtube.com/shorts/x',
    'https://example.com/foo.youtube.com/shorts', 'https://notyoutube.com/shorts',
    'https://youtube.com@evil.com/shorts', 'https://youtube.com.evil.com/shorts'
  ];
  for (const entry of entries) {
    const [rule] = toDnrRules([entry], 1);
    const re = new RegExp(rule.condition.regexFilter, 'i');  // DNR matching is case-insensitive by default
    for (const url of urls) {
      if (re.test(url)) {
        assert.strictEqual(matchesUrl(url, [entry]), true, `DNR over-blocks ${url} for rule ${entry}`);
      }
    }
  }
});

test('toDnrRules: path regexFilter still blocks the straightforward hard loads', () => {
  const re = new RegExp(toDnrRules(['youtube.com/shorts'], 1)[0].condition.regexFilter, 'i');
  for (const url of ['https://youtube.com/shorts/abc', 'https://www.youtube.com/shorts', 'http://m.youtube.com/Shorts?x=1']) {
    assert.strictEqual(re.test(url), true, url);
  }
});

test('toDnrRules: wildcard path rules emit no DNR rule at all', () => {
  assert.deepStrictEqual(toDnrRules(['reddit.com/r/*/comments'], 1), []);
});

test('toDnrRules: ids stay unique and sequential across mixed entries', () => {
  const rules = toDnrRules(['youtube.com', 'reddit.com/r/*/comments', 'x.com/explore'], 1);
  assert.deepStrictEqual(rules.map(r => r.id), [1, 2, 3]);
});

test('toDnrRules: malformed entries are skipped', () => {
  assert.deepStrictEqual(toDnrRules(['not a domain'], 1), []);
});
