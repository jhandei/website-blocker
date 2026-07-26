# URL Path Blocking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user block a specific path on a site (e.g. `youtube.com/shorts`) instead of only whole domains.

**Architecture:** All match logic moves into one dependency-free module, `matcher.js`, which is loaded by the service worker (`importScripts`), the content script (extra entry in the manifest `js` array), and the popup (`<script>` tag). The service worker uses it to build declarativeNetRequest (DNR) rules for hard navigations; the content script uses it both at `document_start` and from a small watcher that catches single-page-app URL changes, which DNR cannot see.

**Tech Stack:** Chrome Manifest V3 extension. Plain JavaScript, no build step, no dependencies. Tests run on Node's built-in test runner (`node --test`) — the repo has no `package.json` and must not gain one.

## Global Constraints

- **No new dependencies, no `package.json`, no build step.** `matcher.js` must be plain JS loadable as a classic script.
- **No storage migration.** `blockedSites` stays a flat `string[]`. An install that never adds a path rule must behave exactly as before.
- **No new manifest permissions.** Specifically, `webNavigation` was considered and rejected.
- **DNR must never over-block relative to `matcher.js`.** Where DNR's matching is looser than the module's, emit no DNR rule and let the content script handle it.
- **Match case-insensitively** on both host and path.
- Reference spec: `docs/superpowers/specs/2026-07-26-url-path-blocking-design.md`

## File Structure

| File | Status | Responsibility |
|---|---|---|
| `matcher.js` | Create | Pure rule parsing and matching. No `chrome.*`, no DOM. |
| `matcher.test.js` | Create | Node unit tests for `matcher.js`. |
| `manifest.json` | Modify | Load `matcher.js` ahead of `content.js`. |
| `background.js` | Modify | `importScripts`; build DNR rules and check tab URLs via the module. |
| `content.js` | Modify | Match via the module; add the SPA watcher; extract the block screen into a function. |
| `popup.html` | Modify | Load `matcher.js` before `popup.js`; update input placeholder. |
| `popup.js` | Modify | Validate/normalize input via the module; rebuild the site list with DOM nodes. |
| `README.md` | Modify | Document the new syntax. |

---

### Task 1: `matcher.js` scaffold and `parseRule`

**Files:**
- Create: `matcher.js`
- Create: `matcher.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: global `BlockMatcher` (also `module.exports` under Node) with
  `parseRule(entry: string) -> {host: string, path: string|null, source: string} | null`.

The dual export is what lets one file serve the service worker, the content script, the popup, and the Node test runner with no build step. Keep it exactly as written.

- [ ] **Step 1: Write the failing test**

Create `matcher.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test matcher.test.js`
Expected: FAIL — `Cannot find module './matcher.js'`

- [ ] **Step 3: Write minimal implementation**

Create `matcher.js`:

```js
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test matcher.test.js`
Expected: PASS — 8 tests passing.

- [ ] **Step 5: Commit**

```bash
git add matcher.js matcher.test.js
git commit -m "feat: add matcher.js with parseRule" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: `pathToRegex` and `matchesUrl`

**Files:**
- Modify: `matcher.js`
- Modify: `matcher.test.js`

**Interfaces:**
- Consumes: `parseRule` from Task 1.
- Produces:
  - `pathToRegex(path: string) -> RegExp`
  - `matchesUrl(url: string, entries: string[]) -> boolean`

The segment-boundary group `($|[/?])` is the whole point of `pathToRegex` — without it `/shorts` would also match `/shortsomething`. Do not simplify it to a plain `startsWith`.

- [ ] **Step 1: Write the failing test**

Append to `matcher.test.js` (and add `matchesUrl` to the existing `require` destructure at the top so it reads `const { parseRule, matchesUrl } = require('./matcher.js');`):

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test matcher.test.js`
Expected: FAIL — `matchesUrl is not a function`

- [ ] **Step 3: Write minimal implementation**

In `matcher.js`, add these two functions after `parseRule`:

```js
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
```

Then extend the exported object:

```js
  var BlockMatcher = {
    parseRule: parseRule,
    pathToRegex: pathToRegex,
    matchesUrl: matchesUrl
  };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test matcher.test.js`
Expected: PASS — 17 tests passing.

- [ ] **Step 5: Commit**

```bash
git add matcher.js matcher.test.js
git commit -m "feat: add path matching to matcher.js" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: `hostHasPathRule` and `toDnrRules`

**Files:**
- Modify: `matcher.js`
- Modify: `matcher.test.js`

**Interfaces:**
- Consumes: `parseRule`, `hostMatches` from Tasks 1-2.
- Produces:
  - `hostHasPathRule(hostname: string, entries: string[]) -> boolean`
  - `toDnrRules(entries: string[], startId: number) -> Array<{id, priority, action, condition}>`

`toDnrRules` returning **nothing** for wildcard path rules is intentional and load-bearing, not an oversight. DNR's `*` crosses `/` while the module's does not, so a DNR rule for `reddit.com/r/*/comments` could block URLs `matchesUrl` would allow — and a network-level block cannot be undone by the content script. Wildcard rules are enforced in-page instead.

- [ ] **Step 1: Write the failing test**

Append to `matcher.test.js` (and extend the top-level `require` destructure to `const { parseRule, matchesUrl, hostHasPathRule, toDnrRules } = require('./matcher.js');`):

```js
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

test('toDnrRules: path rule terminates with the DNR separator', () => {
  const rules = toDnrRules(['youtube.com/shorts'], 1);
  assert.deepStrictEqual(rules.map(r => r.condition.urlFilter), [
    '*://youtube.com/shorts^',
    '*://*.youtube.com/shorts^'
  ]);
});

test('toDnrRules: wildcard path rules emit no DNR rule at all', () => {
  assert.deepStrictEqual(toDnrRules(['reddit.com/r/*/comments'], 1), []);
});

test('toDnrRules: ids stay unique and sequential across mixed entries', () => {
  const rules = toDnrRules(['youtube.com', 'reddit.com/r/*/comments', 'x.com/explore'], 1);
  assert.deepStrictEqual(rules.map(r => r.id), [1, 2, 3, 4]);
});

test('toDnrRules: malformed entries are skipped', () => {
  assert.deepStrictEqual(toDnrRules(['not a domain'], 1), []);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test matcher.test.js`
Expected: FAIL — `hostHasPathRule is not a function`

- [ ] **Step 3: Write minimal implementation**

In `matcher.js`, add after `matchesUrl`:

```js
  // Used by the content script to decide whether the SPA watcher is worth installing.
  function hostHasPathRule(hostname, entries) {
    var h = String(hostname).toLowerCase();
    return (entries || []).map(parseRule).filter(Boolean).some(function (rule) {
      return rule.path !== null && hostMatches(h, rule.host);
    });
  }

  function blockRule(id, urlFilter) {
    return {
      id: id,
      priority: 1,
      action: { type: 'block' },
      condition: { urlFilter: urlFilter, resourceTypes: ['main_frame'] }
    };
  }

  function toDnrRules(entries, startId) {
    var id = startId;
    var rules = [];

    (entries || []).map(parseRule).filter(Boolean).forEach(function (rule) {
      var suffix;
      if (rule.path === null) {
        suffix = '/*';
      } else if (rule.path.indexOf('*') !== -1) {
        // DNR's '*' crosses '/', so it is looser than pathToRegex. Emitting a rule here
        // could block a URL matchesUrl would allow, and a network-level block cannot be
        // undone in-page. The content script enforces these instead.
        return;
      } else {
        // '^' is DNR's separator character; it also matches end-of-URL, which reproduces
        // the ($|[/?]) boundary from pathToRegex.
        suffix = rule.path + '^';
      }

      rules.push(blockRule(id++, '*://' + rule.host + suffix));
      rules.push(blockRule(id++, '*://*.' + rule.host + suffix));
    });

    return rules;
  }
```

Extend the exported object to its final shape:

```js
  var BlockMatcher = {
    parseRule: parseRule,
    pathToRegex: pathToRegex,
    matchesUrl: matchesUrl,
    hostHasPathRule: hostHasPathRule,
    toDnrRules: toDnrRules
  };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test matcher.test.js`
Expected: PASS — 23 tests passing.

- [ ] **Step 5: Commit**

```bash
git add matcher.js matcher.test.js
git commit -m "feat: add hostHasPathRule and toDnrRules" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: Wire `matcher.js` into `background.js`

**Files:**
- Modify: `background.js:1` (add import), `background.js:99-128` (rule building), `background.js:170` and `background.js:193-205` (`isBlocked`)
- Modify: `manifest.json:23-29`

**Interfaces:**
- Consumes: `BlockMatcher.toDnrRules`, `BlockMatcher.matchesUrl`.
- Produces: no new exports. `isBlocked()` is deleted; callers use `BlockMatcher.matchesUrl`.

There are no unit tests in this task — it is all `chrome.*` glue, verified by loading the extension. Task 7 holds the full manual checklist.

- [ ] **Step 1: Load the module in the service worker**

At the very top of `background.js`, above the existing `// Background script...` comment:

```js
importScripts('matcher.js');
```

MV3 service workers are classic scripts by default, so top-level `importScripts` is valid. Do not add `"type": "module"` to the manifest — that would break this line.

- [ ] **Step 2: Replace DNR rule construction**

In `updateBlockingRules`, delete the whole block from `// Create new blocking rules with guaranteed unique IDs` through the closing `});` of `blockedSites.forEach(...)` (currently `background.js:99-128`) and replace it with:

```js
    // Create new blocking rules with guaranteed unique IDs
    const rules = BlockMatcher.toDnrRules(blockedSites, 1);
```

Leave everything after it (the `if (rules.length > 0)` block and its individual-add fallback) untouched.

- [ ] **Step 3: Replace the tab-update check**

At `background.js:170`, change:

```js
      if (isEnabled && isBlocked(tab.url, blockedSites)) {
```

to:

```js
      if (isEnabled && BlockMatcher.matchesUrl(tab.url, blockedSites)) {
```

Then delete the now-unused `isBlocked` function entirely (`background.js:192-205`, including its `// Check if URL is blocked` comment).

- [ ] **Step 4: Load the module in the content script**

In `manifest.json`, change the `content_scripts` entry's `js` array so `matcher.js` loads first:

```json
  "content_scripts": [
    {
      "matches": ["*://*/*"],
      "js": ["matcher.js", "content.js"],
      "run_at": "document_start"
    }
  ],
```

Content script files share a single scope, so `content.js` will see the `BlockMatcher` global.

- [ ] **Step 5: Verify the extension still loads**

Run: `node --test matcher.test.js` (must still pass — nothing in this task should affect it)

Then load the extension: open `chrome://extensions`, enable Developer mode, "Load unpacked", select the repo root. Reload the extension if already loaded.

Expected: no errors on the extension card. Click "service worker" to open its console and confirm it logs `Updating blocking rules for Chromium browsers...` with no `importScripts` or `BlockMatcher is not defined` errors.

- [ ] **Step 6: Commit**

```bash
git add background.js manifest.json
git commit -m "refactor: use shared matcher in background script" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: Content script matching and the SPA watcher

**Files:**
- Modify: `content.js` (whole file restructured)

**Interfaces:**
- Consumes: `BlockMatcher.matchesUrl`, `BlockMatcher.hostHasPathRule`.
- Produces: no exports (IIFE).

The existing file computes `isBlocked` inline and then has ~110 lines of blocking behavior inline inside the `if`. The watcher needs to run that same behavior later, so it has to become a function. Keep the block screen's markup byte-identical to what is there now — restyling is not part of this change.

- [ ] **Step 1: Extract the block screen into a function**

Inside the existing IIFE in `content.js`, above the `try {`, add:

```js
  function renderBlockPage(currentUrl) {
    console.log('🚫 BLOCKING:', currentUrl);

    try {
      window.stop();
    } catch (e) {
      console.log('Could not stop page loading:', e);
    }

    document.documentElement.style.display = 'none';
    if (document.body) {
      document.body.innerHTML = '';
    }

    document.documentElement.innerHTML = BLOCK_PAGE_HTML(currentUrl);
    document.documentElement.style.display = 'block';

    try {
      window.addEventListener('beforeunload', (e) => {
        e.preventDefault();
        return false;
      });

      const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (mutation.type === 'childList' && mutation.target === document.documentElement) {
            if (!document.querySelector('.container')) {
              location.reload();
            }
          }
        });
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: false
      });

      console.log('✅ Site blocked successfully');
    } catch (observerError) {
      console.log('Observer setup failed (but blocking still works):', observerError);
    }
  }
```

Then add, above `renderBlockPage`, a `BLOCK_PAGE_HTML` function. This is a pure cut-and-paste, not new authoring: take the template literal currently assigned to `document.documentElement.innerHTML` at `content.js:52-159` and move it into the `return` below, unchanged, keeping its `${currentUrl}` interpolation. Do not restyle or re-indent the markup.

```js
  function BLOCK_PAGE_HTML(currentUrl) {
    return `<the template literal moved verbatim from content.js:52-159>`;
  }
```

- [ ] **Step 2: Replace the inline match check and the whole if/else**

The existing `const isBlocked = blockedSites.some(...)` block (`content.js:26-31`), the `if (isBlocked) { ... }` body that Step 1 moved out, and the trailing `else { console.log('✅ Site is not blocked:', hostname); }` all collapse into this. Replace all three with exactly:

```js
    const isBlocked = BlockMatcher.matchesUrl(window.location.href, blockedSites);

    if (isBlocked) {
      renderBlockPage(window.location.href);
      return;
    }

    // Not blocked right now. If this host has any path rule, the user can still navigate
    // into a blocked path without a page load (YouTube -> /shorts is client-side routing,
    // so neither DNR nor document_start fires). Watch for that.
    console.log('✅ Site is not blocked:', window.location.hostname);
    if (BlockMatcher.hostHasPathRule(window.location.hostname, blockedSites)) {
      installUrlWatcher(blockedSites);
    }
```

Note there is no `else` — the `return` above handles it. Also delete the now-unused `const hostname = ...` and `const currentUrl = ...` declarations near `content.js:21-22`; the `catch` block at the bottom of the file declares its own `hostname` and is unaffected.

- [ ] **Step 3: Add the SPA watcher**

Add `installUrlWatcher` next to `renderBlockPage`:

```js
  // Content scripts run in an isolated world, so patching history.pushState here would
  // never observe the page's own calls. Polling is the reliable option, and it is only
  // installed on hosts that actually have a path rule.
  function installUrlWatcher(blockedSites) {
    let lastUrl = window.location.href;
    let timer = null;

    const check = () => {
      const url = window.location.href;
      if (url === lastUrl) return;
      lastUrl = url;

      if (BlockMatcher.matchesUrl(url, blockedSites)) {
        if (timer !== null) clearInterval(timer);
        window.removeEventListener('popstate', check);
        window.removeEventListener('hashchange', check);
        renderBlockPage(url);
      }
    };

    timer = setInterval(check, 400);
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);

    console.log('👀 Watching for in-app navigation on', window.location.hostname);
  }
```

- [ ] **Step 4: Verify in the browser**

Reload the extension at `chrome://extensions`.

In the popup, make sure the blocked list contains **only** `youtube.com/shorts` (remove the default `youtube.com`, `www.youtube.com`, `m.youtube.com` entries for now — Task 7 restores full coverage testing).

- Visit `https://youtube.com` → loads normally, and its console logs `👀 Watching for in-app navigation on youtube.com`.
- Click any Short from the homepage → block screen appears within ~half a second.
- Visit `https://youtube.com/shorts/abc` directly → blocked immediately (DNR; page never loads).
- Visit `https://github.com` → console shows no watcher message.

- [ ] **Step 5: Commit**

```bash
git add content.js
git commit -m "feat: block path rules in-page including SPA navigation" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Popup input, validation, and list rendering

**Files:**
- Modify: `popup.html:346` (placeholder), `popup.html:383` (script tag)
- Modify: `popup.js:142-195` (`addWebsite`), `popup.js:229-255` (`displayBlockedSites`), `popup.js:268-272` (`isValidDomain`), `popup.js:464-521` (`prefillCurrentWebsite`)

**Interfaces:**
- Consumes: `BlockMatcher.parseRule`, `BlockMatcher.matchesUrl`.
- Produces: no exports.

Storing the **canonical** form from `parseRule` (so `youtube.com/shorts/**` is saved as `youtube.com/shorts`) is what keeps the existing duplicate check meaningful — otherwise the same rule typed two ways would be stored twice.

- [ ] **Step 1: Load the module in the popup**

In `popup.html`, change the script tag at the bottom from:

```html
  <script src="popup.js"></script>
```

to:

```html
  <script src="matcher.js"></script>
  <script src="popup.js"></script>
```

And update the input placeholder at `popup.html:346`:

```html
        <input type="text" id="websiteInput" placeholder="e.g., facebook.com or youtube.com/shorts">
```

- [ ] **Step 2: Validate and normalize through `parseRule`**

In `popup.js`, replace the cleanup-and-validate section of `addWebsite` (currently the `const cleanWebsite = website...` assignment through the `isValidDomain` guard) with:

```js
    const rule = BlockMatcher.parseRule(website);

    if (!rule) {
      showStatus('Enter a domain or path (e.g., example.com or example.com/path)', 'error');
      return;
    }

    // Store the canonical form so 'youtube.com/shorts/**' and 'youtube.com/shorts'
    // are recognised as the same rule.
    const cleanWebsite = rule.host + (rule.path || '');
```

Then delete the `isValidDomain` function (currently `popup.js:268-272`) and its `// Validate domain format` comment.

- [ ] **Step 3: Rebuild the site list with DOM nodes**

Replace the whole body of `displayBlockedSites` with:

```js
  function displayBlockedSites(sites) {
    sitesList.textContent = '';

    if (sites.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No websites blocked yet';
      sitesList.appendChild(empty);
      return;
    }

    sites.forEach(site => {
      const item = document.createElement('div');
      item.className = 'site-item';

      const name = document.createElement('span');
      name.className = 'site-name';
      name.textContent = site;

      const button = document.createElement('button');
      button.className = 'btn btn-danger';
      button.textContent = 'Remove';
      button.addEventListener('click', () => removeWebsite(site));

      item.appendChild(name);
      item.appendChild(button);
      sitesList.appendChild(item);
    });
  }
```

This drops the `data-site` attribute and the `querySelectorAll` wiring underneath it; the click handler now closes over `site` directly. It also removes the unescaped-HTML interpolation, which a rule containing `"` would otherwise break.

- [ ] **Step 4: Use the shared matcher for the prefill check**

In `prefillCurrentWebsite`, replace the `const isAlreadyBlocked = blockedSites.some(...)` block with:

```js
        const isAlreadyBlocked = BlockMatcher.matchesUrl(tab.url, blockedSites);
```

The surrounding `cleanHostname` logic stays as-is — prefill behavior is unchanged, still hostname only.

- [ ] **Step 5: Verify in the browser**

Reload the extension, open the popup:

- Type `youtube.com/shorts/**`, click Add → the list shows `youtube.com/shorts` (canonicalized).
- Add it again → "Website is already blocked!".
- Type `not a domain` → validation error, nothing added.
- Add `example.com/a"b` → the row renders literally, the Remove button still works.
- Remove a path rule → it disappears and stays gone after reopening the popup.
- On a `youtube.com/shorts/...` tab, reopen the popup → input shows the already-blocked state.

- [ ] **Step 6: Commit**

```bash
git add popup.html popup.js
git commit -m "feat: accept path rules in the popup and harden list rendering" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: Full manual verification and docs

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces: nothing.

- [ ] **Step 1: Run the unit tests**

Run: `node --test matcher.test.js`
Expected: PASS — 23 tests, 0 failures.

- [ ] **Step 2: Work the manual checklist**

Reload the extension. Set the blocked list to exactly `youtube.com/shorts` and `reddit.com/r/*/comments`, blocking enabled.

| # | Action | Expected |
|---|---|---|
| 1 | Hard-load `youtube.com/shorts/<id>` | Blocked; page never loads (DNR) |
| 2 | Load `youtube.com` | Loads normally |
| 3 | From `youtube.com`, click a Short | Block screen within ~0.5s (watcher) |
| 4 | Press Back after #3, then forward again | No stuck/blank state; blocked path stays blocked |
| 5 | `youtube.com/watch?v=…` | Loads normally |
| 6 | `youtube.com/shortsomething` (404 page) | Not blocked — reaches YouTube's own 404 |
| 7 | `reddit.com/r/programming/comments/xyz` | Blocked in-page (wildcard rule, no DNR) |
| 8 | `reddit.com/r/programming` | Loads normally |
| 9 | Add plain `youtube.com`, reload the tab | Whole domain blocked, as before |
| 10 | Toggle blocking off, reload | Everything loads |

Any row that fails is a bug in the task that owns it — fix it there before continuing.

- [ ] **Step 3: Document the syntax**

In `README.md`, add to the features/usage section:

```markdown
### Blocking a path instead of a whole site

Entries may include a path, so you can block part of a site while leaving the rest usable:

| Entry | Blocks |
|---|---|
| `youtube.com` | The entire site, including subdomains |
| `youtube.com/shorts` | `/shorts` and everything under it — the rest of YouTube still works |
| `youtube.com/shorts/**` | Same as above; a trailing `/**` or `/*` is optional |
| `youtube.com/watch` | Watch pages, including `?v=…` URLs |
| `reddit.com/r/*/comments` | Comment pages in any subreddit — `*` matches within one path segment |

Matching is case-insensitive and applies to subdomains, so `youtube.com/shorts` also
covers `m.youtube.com/shorts`. A path must match up to a segment boundary, so
`youtube.com/shorts` does not block `youtube.com/shortsomething`.

Path rules that contain `*` are enforced by the in-page content script rather than at the
network layer, so on a site that navigates client-side the block appears a moment after
the URL changes rather than preventing the request.
```

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: document path blocking syntax" -m "Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

## Self-Review Notes

Checked against the spec:

- Storage/no-migration, `parseRule` table, `pathToRegex` boundary rule, `matchesUrl` target construction, `hostHasPathRule`, `toDnrRules` including the wildcard exclusion → Tasks 1-3, each with tests.
- Loading in all three contexts (`importScripts`, manifest `js` array, `<script>` tag) → Tasks 4 and 6.
- `isBlocked` removal and DNR rebuild → Task 4.
- SPA watcher with install-only-when-needed, and the isolated-world rationale → Task 5.
- Popup validation, canonical storage, prefill check, and the `displayBlockedSites` escaping fix → Task 6.
- Error handling (malformed entries filtered, never thrown) → covered by tests in Tasks 2-3.
- Test list and manual browser checklist → Tasks 1-3 and 7.
- Spec's "out of scope" (duplicated block-screen markup between `background.js` and `content.js`) is respected: Task 5 moves `content.js`'s copy into a function but does not merge it with the service worker's.
