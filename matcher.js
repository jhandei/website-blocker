// Shared rule parsing and matching for the Website Blocker extension.
// Pure functions only - no chrome.* and no DOM - so this file can be loaded by the
// service worker (importScripts), the content script, the popup, and Node tests.

(function (root) {
  'use strict';

  var HOST_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

  // 'youtube.com/shorts/**' -> { host: 'youtube.com', path: '/shorts' }
  // 'youtube.com'           -> { host: 'youtube.com', path: null }
  // anything malformed      -> null
  function parseRule(entry) {
    if (typeof entry !== 'string') return null;

    var s = entry.trim().toLowerCase();
    if (!s) return null;

    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
    s = s.replace(/^www\./, '');

    var slash = s.indexOf('/');
    var host = slash === -1 ? s : s.slice(0, slash);
    var path = slash === -1 ? '' : s.slice(slash);

    if (!host.includes('.') || !HOST_RE.test(host)) return null;

    // Trailing '/**', '/*' and '/' all mean "and everything below".
    path = path.replace(/\/\*\*$/, '').replace(/\/\*$/, '').replace(/\/$/, '');

    return { host: host, path: path || null, source: entry };
  }

  // Prefix match, anchored at the start, required to end on a segment boundary.
  // '*' matches within a single path segment only.
  function pathToRegex(path) {
    var escaped = path
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')  // note: '*' is deliberately NOT escaped
      .replace(/\*/g, '[^/]*');
    return new RegExp('^' + escaped + '($|[/?])');
  }

  function hostMatches(hostname, host) {
    return hostname === host || hostname.endsWith('.' + host);
  }

  function matchesUrl(url, entries) {
    var u;
    try {
      u = new URL(url);
    } catch (e) {
      return false;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;

    var hostname = u.hostname.toLowerCase();
    var target = (u.pathname + u.search).toLowerCase();

    return (entries || []).map(parseRule).filter(Boolean).some(function (rule) {
      if (!hostMatches(hostname, rule.host)) return false;
      if (rule.path === null) return true;
      return pathToRegex(rule.path).test(target);
    });
  }

  var BlockMatcher = {
    parseRule: parseRule,
    pathToRegex: pathToRegex,
    matchesUrl: matchesUrl
  };

  root.BlockMatcher = BlockMatcher;
  if (typeof module !== 'undefined' && module.exports) module.exports = BlockMatcher;
})(typeof globalThis !== 'undefined' ? globalThis : self);
