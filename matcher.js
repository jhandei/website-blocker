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

  var BlockMatcher = { parseRule: parseRule };

  root.BlockMatcher = BlockMatcher;
  if (typeof module !== 'undefined' && module.exports) module.exports = BlockMatcher;
})(typeof globalThis !== 'undefined' ? globalThis : self);
