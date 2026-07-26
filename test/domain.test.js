const assert = require('assert');
const { test } = require('./helpers');
const { cleanDomain, hostnameMatchesDomain } = require('../lib/domain');

test('cleanDomain strips protocol, www, and trailing slash', () => {
  assert.strictEqual(cleanDomain('https://www.Example.com/'), 'example.com');
  assert.strictEqual(cleanDomain('example.com'), 'example.com');
  assert.strictEqual(cleanDomain('http://example.com'), 'example.com');
});

test('hostnameMatchesDomain matches exact and subdomains only', () => {
  assert.strictEqual(hostnameMatchesDomain('www.example.com', 'example.com'), true);
  assert.strictEqual(hostnameMatchesDomain('m.example.com', 'example.com'), true);
  assert.strictEqual(hostnameMatchesDomain('example.com', 'example.com'), true);
  assert.strictEqual(hostnameMatchesDomain('notexample.com', 'example.com'), false);
  assert.strictEqual(hostnameMatchesDomain('example.com.evil.com', 'example.com'), false);
});
