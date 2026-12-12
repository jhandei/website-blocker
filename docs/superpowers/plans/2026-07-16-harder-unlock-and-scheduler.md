# Harder Unlock + Site Access Scheduler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make it hard to impulsively unlock a blocked site, while adding a per-site daily "allowed" time window so sites don't need manual unlocking at all during hours the user pre-approved.

**Architecture:** Extract the pure, non-chrome-API logic (domain matching, schedule-window math, lockout-duration math, delay/date math) into small dual-mode files under `lib/` that work both as plain global-scope scripts (loaded by the service worker via `importScripts`, by content scripts via the manifest's `content_scripts.js` array, and by the popup via `<script>` tags — no bundler needed) and as Node `require()`-able modules for unit tests. `background.js`, `content.js`, and `popup.js` become thinner glue code on top of these libs. A new `chrome.alarms`-driven periodic check in the service worker applies delayed "pending unlock" actions and promotes staged schedule changes even while the popup is closed.

**Tech Stack:** Vanilla JS, Chrome Manifest V3 (`declarativeNetRequest`, `chrome.alarms`, `chrome.storage.sync`). No build step. Tests run directly with plain Node `assert` (the repo's Node is v17, which predates the `node:test` builtin, so tests are hand-rolled scripts, not a framework).

## Global Constraints

- `UNLOCK_DELAY_MINUTES = 15` — mandatory wait after correct password before disabling blocking, removing a site, or removing the password takes effect.
- `RECOVERY_DELAY_MINUTES = 60` — mandatory wait after requesting "forgot password" recovery before the password can actually be removed.
- Lockout durations by consecutive failed attempt count (`failCount` 1,2,3,4,5,6+): `0s, 0s, 30s, 60s, 300s, 1800s` (capped at 1800s). No number of failed attempts ever removes password protection.
- All hardening (lockout, wait timer, recovery delay, next-day schedule staging) applies **only once a password is set**. With no password set, every action stays exactly as instant/free as it is today.
- Every action is either restriction-increasing (always instant, free, no password) or restriction-decreasing (password once set, plus its delay): increasing = add site, enable blocking, turn a schedule off; decreasing = remove site, disable blocking, remove password, turn a schedule on or edit its times while on.
- Per-site schedules support exactly one recurring daily window (no per-day-of-week variation, no date ranges), and may wrap midnight (e.g. `22:00`–`02:00`).
- Turning a schedule on, or editing the times of one that's already on, never takes effect the same day — it's staged with `effectiveDate` = tomorrow's local date and promoted automatically once that date arrives.
- No attempt is made to prevent the extension from being disabled/removed via `chrome://extensions` — no such API exists. `chrome.storage.sync` is kept as the persistence layer so a reinstall under the same signed-in Chrome profile restores everything.
- All delay/lockout timestamps are absolute (`Date.now()`-based) and stored in `chrome.storage.sync`, never derived from in-memory popup state, so closing the popup or restarting the browser cannot reset or skip a countdown.

---

## Storage Schema Additions

Existing keys (`blockedSites: string[]`, `isEnabled: boolean`, `passwordHash: string`, `browserInfo: string`) are unchanged. New keys, all in `chrome.storage.sync`:

- `schedules: { [domain: string]: { enabled: boolean, start: "HH:MM", end: "HH:MM" } }` — live, enforced schedules.
- `pendingSchedules: { [domain: string]: { enabled: boolean, start: "HH:MM", end: "HH:MM", effectiveDate: "YYYY-MM-DD" } }` — staged schedule changes, promoted into `schedules` once `effectiveDate` arrives.
- `pendingUnlocks: Array<{ id: string, type: 'disable' | 'removeSite' | 'removePassword', site?: string, readyAt: number }>` — queued restriction-decreasing actions awaiting their wait timer.
- `passwordFailCount: number` — consecutive failed password attempts (reset to 0 on success).
- `passwordLockoutUntil: number` — ms timestamp; absent/past means not locked out.
- `passwordRecovery: { requestedAt: number }` — present while a "forgot password" recovery is pending; absent otherwise.
- The old `failedAttempts` key is retired (replaced by `passwordFailCount` / `passwordLockoutUntil`) and actively removed from storage during Task 10.

---

### Task 1: Test harness + `lib/domain.js`

**Files:**
- Create: `package.json`
- Create: `test/helpers.js`
- Create: `lib/domain.js`
- Test: `test/domain.test.js`

**Interfaces:**
- Produces: `test(name, fn)` from `test/helpers.js` (catches thrown errors, prints `ok -`/`not ok -`, sets `process.exitCode = 1` on failure).
- Produces: `cleanDomain(site: string): string` and `hostnameMatchesDomain(hostname: string, domain: string): boolean` from `lib/domain.js`, dual-exported (global functions in browser contexts, `module.exports` under Node).

- [ ] **Step 1: Create the test runner helper**

Create `test/helpers.js`:

```js
function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`not ok - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

module.exports = { test };
```

- [ ] **Step 2: Create package.json with a test script**

Create `package.json`:

```json
{
  "name": "website-blocker",
  "private": true,
  "version": "1.0.0",
  "scripts": {
    "test": "node test/domain.test.js && node test/schedule.test.js && node test/lockout.test.js && node test/pending.test.js"
  }
}
```

- [ ] **Step 3: Write the failing test for `lib/domain.js`**

Create `test/domain.test.js`:

```js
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
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `node test/domain.test.js`
Expected: `Error: Cannot find module '../lib/domain'` (lib/domain.js doesn't exist yet).

- [ ] **Step 5: Implement `lib/domain.js`**

Create `lib/domain.js`:

```js
function cleanDomain(site) {
  return site
    .replace(/^(https?:\/\/)?(www\.)?/i, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

function hostnameMatchesDomain(hostname, domain) {
  const h = hostname.toLowerCase();
  const d = cleanDomain(domain);
  return h === d || h.endsWith('.' + d);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cleanDomain, hostnameMatchesDomain };
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `node test/domain.test.js`
Expected:
```
ok - cleanDomain strips protocol, www, and trailing slash
ok - hostnameMatchesDomain matches exact and subdomains only
```
Exit code 0.

- [ ] **Step 7: Commit**

```bash
git add package.json test/helpers.js test/domain.test.js lib/domain.js
git commit -m "Add test harness and domain-matching lib"
```

---

### Task 2: `lib/schedule.js`

**Files:**
- Create: `lib/schedule.js`
- Test: `test/schedule.test.js`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `parseTimeToMinutes("HH:MM"): number`, `minutesSinceMidnight(date: Date): number`, `isWithinWindow(nowMinutes, startMinutes, endMinutes): boolean` (handles midnight wraparound when `startMinutes > endMinutes`), `isSiteAllowedBySchedule(schedule: {enabled,start,end} | undefined, date?: Date): boolean`.

- [ ] **Step 1: Write the failing tests**

Create `test/schedule.test.js`:

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node test/schedule.test.js`
Expected: `Error: Cannot find module '../lib/schedule'`

- [ ] **Step 3: Implement `lib/schedule.js`**

Create `lib/schedule.js`:

```js
function parseTimeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesSinceMidnight(date) {
  return date.getHours() * 60 + date.getMinutes();
}

function isWithinWindow(nowMinutes, startMinutes, endMinutes) {
  if (startMinutes === endMinutes) return false;
  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }
  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

function isSiteAllowedBySchedule(schedule, date) {
  if (!schedule || !schedule.enabled) return false;
  const now = date || new Date();
  const nowMinutes = minutesSinceMidnight(now);
  const startMinutes = parseTimeToMinutes(schedule.start);
  const endMinutes = parseTimeToMinutes(schedule.end);
  return isWithinWindow(nowMinutes, startMinutes, endMinutes);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseTimeToMinutes,
    minutesSinceMidnight,
    isWithinWindow,
    isSiteAllowedBySchedule,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `node test/schedule.test.js`
Expected: 6 `ok -` lines, exit code 0.

- [ ] **Step 5: Commit**

```bash
git add lib/schedule.js test/schedule.test.js
git commit -m "Add schedule-window matching lib"
```

---

### Task 3: `lib/lockout.js`

**Files:**
- Create: `lib/lockout.js`
- Test: `test/lockout.test.js`

**Interfaces:**
- Produces: `LOCKOUT_SCHEDULE_SECONDS: number[]`, `getLockoutSeconds(failCount: number): number`.

- [ ] **Step 1: Write the failing tests**

Create `test/lockout.test.js`:

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node test/lockout.test.js`
Expected: `Error: Cannot find module '../lib/lockout'`

- [ ] **Step 3: Implement `lib/lockout.js`**

Create `lib/lockout.js`:

```js
const LOCKOUT_SCHEDULE_SECONDS = [0, 0, 30, 60, 300, 1800];

function getLockoutSeconds(failCount) {
  if (failCount <= 0) return 0;
  const index = Math.min(failCount - 1, LOCKOUT_SCHEDULE_SECONDS.length - 1);
  return LOCKOUT_SCHEDULE_SECONDS[index];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LOCKOUT_SCHEDULE_SECONDS, getLockoutSeconds };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `node test/lockout.test.js`
Expected: 1 `ok -` line, exit code 0.

- [ ] **Step 5: Commit**

```bash
git add lib/lockout.js test/lockout.test.js
git commit -m "Add escalating lockout duration lib"
```

---

### Task 4: `lib/pending.js`

**Files:**
- Create: `lib/pending.js`
- Test: `test/pending.test.js`

**Interfaces:**
- Produces: `computeReadyAt(nowMs, delayMinutes): number`, `remainingMs(readyAtMs, nowMs): number`, `isDue(readyAtMs, nowMs): boolean`, `hasElapsed(startMs, minutes, nowMs): boolean`, `isDateDue(effectiveDate, todayDate): boolean`, `todayDateString(date?): "YYYY-MM-DD"`, `tomorrowDateString(date?): "YYYY-MM-DD"`.

- [ ] **Step 1: Write the failing tests**

Create `test/pending.test.js`:

```js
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `node test/pending.test.js`
Expected: `Error: Cannot find module '../lib/pending'`

- [ ] **Step 3: Implement `lib/pending.js`**

Create `lib/pending.js`:

```js
function computeReadyAt(nowMs, delayMinutes) {
  return nowMs + delayMinutes * 60 * 1000;
}

function remainingMs(readyAtMs, nowMs) {
  return Math.max(0, readyAtMs - nowMs);
}

function isDue(readyAtMs, nowMs) {
  return nowMs >= readyAtMs;
}

function hasElapsed(startMs, minutes, nowMs) {
  return nowMs >= computeReadyAt(startMs, minutes);
}

function isDateDue(effectiveDate, todayDate) {
  return todayDate >= effectiveDate;
}

function todayDateString(date) {
  const d = date || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function tomorrowDateString(date) {
  const base = date || new Date();
  const tomorrow = new Date(base.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  return todayDateString(tomorrow);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    computeReadyAt,
    remainingMs,
    isDue,
    hasElapsed,
    isDateDue,
    todayDateString,
    tomorrowDateString,
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `node test/pending.test.js`
Expected: 6 `ok -` lines, exit code 0. Also run `npm test` and confirm all four test files pass together.

- [ ] **Step 5: Commit**

```bash
git add lib/pending.js test/pending.test.js
git commit -m "Add pending-action timing/date lib"
```

---

### Task 5: `background.js` — dedupe onto libs, make blocking schedule-aware

**Files:**
- Modify: `background.js`

**Interfaces:**
- Consumes: `cleanDomain`, `hostnameMatchesDomain` from `lib/domain.js`; `isSiteAllowedBySchedule` from `lib/schedule.js` (loaded via `importScripts`).
- Produces: `updateBlockingRules(): Promise<void>` (existing name, new behavior), `isUrlCurrentlyBlocked(url, blockedSites, schedules): boolean` (replaces the old `isBlocked`).

- [ ] **Step 1: Load the shared libs and replace the domain-matching logic**

At the very top of `background.js`, before the existing `// Background script for...` comment block content, add:

```js
importScripts('lib/domain.js', 'lib/schedule.js');
```

- [ ] **Step 2: Replace `updateBlockingRules` to read schedules and skip currently-allowed domains**

Replace the whole `updateBlockingRules` function (currently lines 58-162) with:

```js
async function updateBlockingRules() {
  try {
    const { blockedSites = [], isEnabled = true, schedules = {} } =
      await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);

    console.log('Updating blocking rules for Chromium browsers (Chrome/Brave/Edge). Sites:', blockedSites, 'Enabled:', isEnabled);

    let existingRuleIds = [];
    try {
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      existingRuleIds = existingRules.map(rule => rule.id);
      console.log('Found existing rule IDs:', existingRuleIds);
    } catch (getRulesError) {
      console.warn('Could not get existing rules:', getRulesError);
    }

    if (existingRuleIds.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: existingRuleIds
        });
        console.log('✅ Cleared', existingRuleIds.length, 'existing rules');
      } catch (clearError) {
        console.warn('Could not clear some existing rules:', clearError);
        try {
          await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: Array.from({ length: 2000 }, (_, i) => i + 1)
          });
        } catch (fallbackClearError) {
          console.warn('Fallback clear also failed:', fallbackClearError);
        }
      }
    }

    if (!isEnabled || blockedSites.length === 0) {
      console.log('Blocking disabled or no sites to block');
      return;
    }

    const now = new Date();
    const rules = [];
    let ruleId = 1;

    blockedSites.forEach((site) => {
      const cleanSite = cleanDomain(site);

      if (isSiteAllowedBySchedule(schedules[cleanSite], now)) {
        console.log('⏰ Skipping block rule for', cleanSite, '- inside its allowed window');
        return;
      }

      rules.push({
        id: ruleId++,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: `*://*.${cleanSite}/*`,
          resourceTypes: ["main_frame"]
        }
      });

      rules.push({
        id: ruleId++,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: `*://${cleanSite}/*`,
          resourceTypes: ["main_frame"]
        }
      });
    });

    if (rules.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          addRules: rules
        });
        console.log('✅ Blocking rules updated successfully:', rules.length, 'rules for', blockedSites.length, 'sites');
        console.log('Rule IDs used:', rules.map(r => r.id));
      } catch (addError) {
        console.error('❌ Error adding new rules:', addError);
        console.log('Attempting to add rules individually...');
        let successCount = 0;
        for (const rule of rules) {
          try {
            await chrome.declarativeNetRequest.updateDynamicRules({
              addRules: [rule]
            });
            successCount++;
          } catch (individualError) {
            console.error(`Failed to add rule ${rule.id}:`, individualError);
          }
        }
        console.log(`✅ Successfully added ${successCount}/${rules.length} rules individually`);
      }
    }
  } catch (error) {
    console.error('❌ Error updating blocking rules:', error);
    console.log('Falling back to content script blocking for maximum compatibility');
  }
}
```

- [ ] **Step 3: Watch `schedules` for changes and replace the tab-update blocking check**

Replace the `chrome.storage.onChanged` listener (currently lines 51-55) with:

```js
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && (changes.blockedSites || changes.isEnabled || changes.schedules)) {
    updateBlockingRules();
  }
});
```

Replace the `chrome.tabs.onUpdated` listener and the old `isBlocked` function (currently lines 164-205) with:

```js
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    try {
      const { blockedSites = [], isEnabled = true, schedules = {} } =
        await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);

      if (isEnabled && isUrlCurrentlyBlocked(tab.url, blockedSites, schedules)) {
        console.log('🚫 Blocking URL:', tab.url);

        try {
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: showBlockedMessage,
            args: [tab.url]
          });
          console.log('✅ Successfully injected blocking message');
        } catch (injectError) {
          console.error('❌ Error injecting script (this can happen in some browsers):', injectError);
        }
      }
    } catch (error) {
      console.error('Error in tab update handler:', error);
    }
  }
});

function isUrlCurrentlyBlocked(url, blockedSites, schedules) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return blockedSites.some((site) => {
      if (!hostnameMatchesDomain(hostname, site)) return false;
      const cleanSite = cleanDomain(site);
      return !isSiteAllowedBySchedule(schedules[cleanSite], new Date());
    });
  } catch (error) {
    return false;
  }
}
```

- [ ] **Step 4: Manually verify blocking still works**

Load the unpacked extension (`chrome://extensions` → Developer mode → Load unpacked → select the repo folder). Visit `https://www.youtube.com` (default blocked site). Expected: the "Website Blocked" page appears, exactly as before.

- [ ] **Step 5: Commit**

```bash
git add background.js
git commit -m "Make background.js schedule-aware and dedupe onto lib/domain.js"
```

---

### Task 6: `background.js` — periodic alarm

**Files:**
- Modify: `manifest.json`
- Modify: `background.js`

**Interfaces:**
- Produces: alarm named `websiteBlockerPeriodicCheck`, firing every 1 minute, which calls `updateBlockingRules()`.

- [ ] **Step 1: Add the `alarms` permission**

In `manifest.json`, change:

```json
  "permissions": [
    "storage",
    "tabs",
    "activeTab",
    "declarativeNetRequest",
    "scripting"
  ],
```

to:

```json
  "permissions": [
    "storage",
    "tabs",
    "activeTab",
    "declarativeNetRequest",
    "scripting",
    "alarms"
  ],
```

- [ ] **Step 2: Create the alarm on install/startup and react to it**

In `background.js`, add near the top (after the `importScripts` line):

```js
const PERIODIC_ALARM_NAME = 'websiteBlockerPeriodicCheck';

function ensurePeriodicAlarm() {
  chrome.alarms.create(PERIODIC_ALARM_NAME, { periodInMinutes: 1 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PERIODIC_ALARM_NAME) {
    updateBlockingRules();
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensurePeriodicAlarm();
  updateBlockingRules();
});
```

In the existing `chrome.runtime.onInstalled.addListener` callback, add a call to `ensurePeriodicAlarm();` right before the existing `updateBlockingRules();` call (there are two `updateBlockingRules();` call sites inside that listener — the normal path and the catch-block fallback; add `ensurePeriodicAlarm();` immediately before each).

- [ ] **Step 3: Manually verify the alarm fires**

Reload the unpacked extension. Open `chrome://extensions`, click "service worker" under Website Blocker to open its DevTools console. Run `chrome.alarms.getAll(console.log)` — expected: an array containing one alarm named `websiteBlockerPeriodicCheck`. Wait ~65 seconds and confirm a new `Updating blocking rules...` log line appears without any storage change having triggered it.

- [ ] **Step 4: Commit**

```bash
git add manifest.json background.js
git commit -m "Add periodic alarm to re-evaluate schedule-based blocking"
```

---

### Task 7: `background.js` — apply due pending unlocks

**Files:**
- Modify: `background.js`

**Interfaces:**
- Consumes: `isDue` from `lib/pending.js`.
- Produces: `applyDuePendingUnlocks(): Promise<void>`, reading/writing `pendingUnlocks`, `isEnabled`, `blockedSites`, `passwordHash`.

- [ ] **Step 1: Load `lib/pending.js` and implement the apply function**

Change the `importScripts` line to:

```js
importScripts('lib/domain.js', 'lib/schedule.js', 'lib/pending.js');
```

Add the function:

```js
async function applyDuePendingUnlocks() {
  const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
  if (pendingUnlocks.length === 0) return;

  const now = Date.now();
  const due = pendingUnlocks.filter((item) => isDue(item.readyAt, now));
  if (due.length === 0) return;

  const remaining = pendingUnlocks.filter((item) => !isDue(item.readyAt, now));

  let disableRequested = false;
  let removePasswordRequested = false;
  const sitesToRemove = [];
  for (const item of due) {
    if (item.type === 'disable') disableRequested = true;
    if (item.type === 'removePassword') removePasswordRequested = true;
    if (item.type === 'removeSite' && item.site) sitesToRemove.push(item.site);
  }

  const { blockedSites = [] } = await chrome.storage.sync.get(['blockedSites']);
  const updates = { pendingUnlocks: remaining };
  if (disableRequested) updates.isEnabled = false;
  if (sitesToRemove.length > 0) {
    updates.blockedSites = blockedSites.filter((site) => !sitesToRemove.includes(site));
  }
  await chrome.storage.sync.set(updates);

  if (removePasswordRequested) {
    await chrome.storage.sync.remove(['passwordHash', 'passwordFailCount', 'passwordLockoutUntil']);
  }

  console.log('✅ Applied', due.length, 'due pending unlock(s):', due.map((item) => item.type));
}
```

- [ ] **Step 2: Wire it into the alarm and startup handlers**

Change the alarm listener from Task 6 to:

```js
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PERIODIC_ALARM_NAME) {
    applyDuePendingUnlocks().then(() => updateBlockingRules());
  }
});
```

Change the `chrome.runtime.onStartup` listener to:

```js
chrome.runtime.onStartup.addListener(() => {
  ensurePeriodicAlarm();
  applyDuePendingUnlocks().then(() => updateBlockingRules());
});
```

- [ ] **Step 3: Manually verify a seeded pending unlock is applied**

In the service worker console (`chrome://extensions` → service worker), run:

```js
chrome.storage.sync.set({
  pendingUnlocks: [{ id: 'test-1', type: 'removeSite', site: 'youtube.com', readyAt: Date.now() - 1000 }]
});
```

Wait up to ~65 seconds (or manually run `applyDuePendingUnlocks()` in that same console). Then run `chrome.storage.sync.get(['pendingUnlocks', 'blockedSites'], console.log)`. Expected: `pendingUnlocks` is `[]` and `blockedSites` no longer contains `youtube.com`.

- [ ] **Step 4: Commit**

```bash
git add background.js
git commit -m "Apply due pending unlocks from the periodic alarm"
```

---

### Task 8: `background.js` — promote due pending schedules

**Files:**
- Modify: `background.js`

**Interfaces:**
- Consumes: `isDateDue`, `todayDateString` from `lib/pending.js`.
- Produces: `promoteDueSchedules(): Promise<void>`, reading/writing `pendingSchedules`, `schedules`.

- [ ] **Step 1: Implement the promotion function**

Add to `background.js`:

```js
async function promoteDueSchedules() {
  const { pendingSchedules = {}, schedules = {} } =
    await chrome.storage.sync.get(['pendingSchedules', 'schedules']);
  const domains = Object.keys(pendingSchedules);
  if (domains.length === 0) return;

  const today = todayDateString();
  const nextSchedules = { ...schedules };
  const nextPending = { ...pendingSchedules };
  let changed = false;

  for (const domain of domains) {
    const pending = pendingSchedules[domain];
    if (isDateDue(pending.effectiveDate, today)) {
      nextSchedules[domain] = { enabled: pending.enabled, start: pending.start, end: pending.end };
      delete nextPending[domain];
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.sync.set({ schedules: nextSchedules, pendingSchedules: nextPending });
    console.log('✅ Promoted schedule(s) for:', domains.filter((d) => !nextPending[d]));
  }
}
```

- [ ] **Step 2: Wire it into the alarm and startup handlers**

Update the alarm listener to also promote schedules before recomputing rules:

```js
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PERIODIC_ALARM_NAME) {
    applyDuePendingUnlocks()
      .then(() => promoteDueSchedules())
      .then(() => updateBlockingRules());
  }
});
```

Update the `onStartup` listener the same way:

```js
chrome.runtime.onStartup.addListener(() => {
  ensurePeriodicAlarm();
  applyDuePendingUnlocks()
    .then(() => promoteDueSchedules())
    .then(() => updateBlockingRules());
});
```

- [ ] **Step 3: Manually verify a seeded pending schedule is promoted**

In the service worker console, run:

```js
chrome.storage.sync.set({
  pendingSchedules: {
    'youtube.com': { enabled: true, start: '00:00', end: '23:59', effectiveDate: '2020-01-01' }
  }
});
```

(An `effectiveDate` far in the past guarantees it's due today.) Wait up to ~65 seconds, then run `chrome.storage.sync.get(['pendingSchedules', 'schedules'], console.log)`. Expected: `pendingSchedules` is `{}` and `schedules.youtube.com` is `{ enabled: true, start: '00:00', end: '23:59' }`.

- [ ] **Step 4: Commit**

```bash
git add background.js
git commit -m "Promote due pending schedules from the periodic alarm"
```

---

### Task 9: `content.js` — schedule-aware blocking

**Files:**
- Modify: `manifest.json`
- Modify: `content.js`

**Interfaces:**
- Consumes: `cleanDomain`, `hostnameMatchesDomain` from `lib/domain.js`; `isSiteAllowedBySchedule` from `lib/schedule.js` (loaded via the manifest's `content_scripts.js` array).

- [ ] **Step 1: Load the libs ahead of `content.js`**

In `manifest.json`, change:

```json
  "content_scripts": [
    {
      "matches": ["*://*/*"],
      "js": ["content.js"],
      "run_at": "document_start"
    }
  ],
```

to:

```json
  "content_scripts": [
    {
      "matches": ["*://*/*"],
      "js": ["lib/domain.js", "lib/schedule.js", "content.js"],
      "run_at": "document_start"
    }
  ],
```

- [ ] **Step 2: Replace the blocking check**

In `content.js`, replace the settings-read-and-check block (currently lines 8-31, from `const result = await chrome.storage.sync.get(...)` through the `isBlocked` computation) with:

```js
    const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);
    const blockedSites = result.blockedSites || [];
    const isEnabled = result.isEnabled !== false;
    const schedules = result.schedules || {};

    console.log('📋 Blocked sites:', blockedSites, 'Enabled:', isEnabled);

    if (!isEnabled) {
      console.log('🔓 Blocking is disabled');
      return;
    }

    const currentUrl = window.location.href;
    const hostname = window.location.hostname.toLowerCase();

    console.log('🌐 Checking hostname:', hostname);

    const isBlocked = blockedSites.some((site) => {
      if (!hostnameMatchesDomain(hostname, site)) return false;
      const cleanSite = cleanDomain(site);
      const allowed = isSiteAllowedBySchedule(schedules[cleanSite], new Date());
      console.log(`🔍 Checking ${cleanSite} against ${hostname}: matched, allowed-by-schedule=${allowed}`);
      return !allowed;
    });
```

(This keeps `currentUrl` and the rest of the existing blocking-page-injection code below it — lines 33 onward — untouched.)

- [ ] **Step 3: Manually verify**

Reload the unpacked extension. Visit `https://www.youtube.com`. Expected: blocked page appears (same as Task 5's verification, now via `content.js`'s path — open DevTools console on the page and confirm the `🔍 Checking youtube.com against www.youtube.com: matched, allowed-by-schedule=false` log line appears).

- [ ] **Step 4: Commit**

```bash
git add manifest.json content.js
git commit -m "Make content.js schedule-aware and dedupe onto lib/domain.js"
```

---

### Task 10: `popup.js`/`popup.html` — password lockout

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`

**Interfaces:**
- Consumes: `getLockoutSeconds` from `lib/lockout.js`; `remainingMs` from `lib/pending.js`.
- Produces: `getActiveLockout(): Promise<{active: boolean, remainingMs: number}>`, `updateLockoutUI(): Promise<void>`, `formatSeconds(totalSeconds: number): string` (used by later tasks too).

- [ ] **Step 1: Load the shared libs in the popup**

In `popup.html`, change:

```html
  <script src="popup.js"></script>
```

to:

```html
  <script src="lib/domain.js"></script>
  <script src="lib/schedule.js"></script>
  <script src="lib/lockout.js"></script>
  <script src="lib/pending.js"></script>
  <script src="popup.js"></script>
```

- [ ] **Step 2: Remove the old `failedAttempts` key and add lockout helpers**

In `popup.js`, inside `loadSettings()`, add a one-time cleanup line right after the existing `const result = await chrome.storage.sync.get([...]);` line:

```js
      await chrome.storage.sync.remove(['failedAttempts']);
```

Add near the top of the file (after the `document.addEventListener('DOMContentLoaded', async () => {` line and DOM-ref declarations), before the event-listener registrations:

```js
  let lockoutIntervalId = null;

  async function getActiveLockout() {
    const { passwordLockoutUntil = 0 } = await chrome.storage.sync.get(['passwordLockoutUntil']);
    const remaining = remainingMs(passwordLockoutUntil, Date.now());
    return { active: remaining > 0, remainingMs: remaining };
  }

  function formatSeconds(totalSeconds) {
    const seconds = Math.max(0, Math.ceil(totalSeconds));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  async function updateLockoutUI() {
    const lockout = await getActiveLockout();
    if (lockout.active) {
      passwordInput.disabled = true;
      modalConfirm.disabled = true;
      modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(lockout.remainingMs / 1000)}.`;
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';

      if (!lockoutIntervalId) {
        lockoutIntervalId = setInterval(async () => {
          const stillLocked = await getActiveLockout();
          if (!stillLocked.active) {
            clearInterval(lockoutIntervalId);
            lockoutIntervalId = null;
            passwordInput.disabled = false;
            modalConfirm.disabled = false;
            modalStatus.style.display = 'none';
          } else {
            modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(stillLocked.remainingMs / 1000)}.`;
          }
        }, 1000);
      }
    } else {
      passwordInput.disabled = false;
      modalConfirm.disabled = false;
      if (lockoutIntervalId) {
        clearInterval(lockoutIntervalId);
        lockoutIntervalId = null;
      }
    }
  }
```

- [ ] **Step 3: Call `updateLockoutUI` when the modal opens, and replace the emergency-override logic**

In `showPasswordModal`, add `updateLockoutUI();` right after the existing `passwordInput.focus();` line.

Replace the entire `handleModalConfirm` function (currently the emergency-override version) with:

```js
  async function handleModalConfirm() {
    const lockout = await getActiveLockout();
    if (lockout.active) {
      modalStatus.textContent = `Too many attempts. Try again in ${formatSeconds(lockout.remainingMs / 1000)}.`;
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
      return;
    }

    const password = passwordInput.value;
    if (!password) {
      modalStatus.textContent = 'Please enter a password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
      return;
    }

    try {
      const isValid = await verifyPassword(password);
      if (isValid) {
        await chrome.storage.sync.set({ passwordFailCount: 0 });
        await chrome.storage.sync.remove(['passwordLockoutUntil']);
        passwordModal.style.display = 'none';
        if (currentModalResolve) {
          currentModalResolve(true);
          currentModalResolve = null;
          currentModalReject = null;
        }
      } else {
        const { passwordFailCount = 0 } = await chrome.storage.sync.get(['passwordFailCount']);
        const newFailCount = passwordFailCount + 1;
        const lockoutSeconds = getLockoutSeconds(newFailCount);
        const updates = { passwordFailCount: newFailCount };
        if (lockoutSeconds > 0) {
          updates.passwordLockoutUntil = Date.now() + lockoutSeconds * 1000;
        }
        await chrome.storage.sync.set(updates);

        if (lockoutSeconds > 0) {
          modalStatus.textContent = `Incorrect password. Try again in ${formatSeconds(lockoutSeconds)}.`;
        } else {
          modalStatus.textContent = `Incorrect password (attempt ${newFailCount})`;
        }
        modalStatus.className = 'status error';
        modalStatus.style.display = 'block';
        passwordInput.value = '';
        passwordInput.focus();
        await updateLockoutUI();
      }
    } catch (error) {
      modalStatus.textContent = 'Error verifying password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
    }
  }
```

In `closeModal`, add lockout-interval cleanup right after `passwordModal.style.display = 'none';`:

```js
    if (lockoutIntervalId) {
      clearInterval(lockoutIntervalId);
      lockoutIntervalId = null;
    }
```

- [ ] **Step 4: Manually verify lockout replaces the emergency override**

Reload the extension. In the popup, click "Set Password" (native prompt still exists at this point — Task 13 replaces it) and set a password of `test1234`. Reopen the popup, toggle blocking off — the password modal appears. Enter a wrong password 3 times in a row. Expected: after the 3rd wrong attempt, the modal shows "Incorrect password. Try again in 30s." and the input + Confirm button become disabled; the countdown ticks down every second and re-enables the input once it reaches 0. Confirm there is no dialog offering to remove password protection at any point.

- [ ] **Step 5: Commit**

```bash
git add popup.html popup.js
git commit -m "Replace password emergency override with escalating lockout"
```

---

### Task 11: `popup.js`/`popup.html` — mandatory wait timer for disable/remove

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`

**Interfaces:**
- Consumes: `computeReadyAt`, `remainingMs` from `lib/pending.js`; `formatSeconds` from Task 10.
- Produces: `queuePendingUnlock(type, site?): Promise<void>`, `cancelPendingUnlock(id): Promise<void>`, `renderPendingChanges(): Promise<void>`.

- [ ] **Step 1: Add the Pending Changes section to the popup markup**

In `popup.html`, inside the `<style>` block, add (near the `.password-section` rule):

```css
    .pending-section {
      margin-top: 20px;
      padding: 15px;
      background: rgba(255, 152, 0, 0.15);
      border-radius: 10px;
    }

    .pending-section h3 {
      margin: 0 0 15px 0;
      font-size: 1.1rem;
      font-weight: 500;
    }
```

In the body, add this new section right after the closing `</div>` of `.sites-list` and before `.password-section`:

```html
    <div class="pending-section" id="pendingSection" style="display: none;">
      <h3>⏳ Pending Changes</h3>
      <div id="pendingList"></div>
    </div>
```

- [ ] **Step 2: Implement the queue/cancel/render functions**

Add to `popup.js` (near the top, alongside the Task 10 additions):

```js
  const pendingSection = document.getElementById('pendingSection');
  const pendingList = document.getElementById('pendingList');
  const UNLOCK_DELAY_MINUTES = 15;
  let pendingRenderIntervalId = null;

  async function queuePendingUnlock(type, site) {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
    const alreadyQueued = pendingUnlocks.some((item) => item.type === type && item.site === site);
    if (alreadyQueued) {
      await renderPendingChanges();
      return;
    }
    const id = `${type}-${site || 'global'}-${Date.now()}`;
    const readyAt = computeReadyAt(Date.now(), UNLOCK_DELAY_MINUTES);
    pendingUnlocks.push({ id, type, site, readyAt });
    await chrome.storage.sync.set({ pendingUnlocks });
    await renderPendingChanges();
  }

  async function cancelPendingUnlock(id) {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
    const updated = pendingUnlocks.filter((item) => item.id !== id);
    await chrome.storage.sync.set({ pendingUnlocks: updated });
    await renderPendingChanges();
  }

  function describePendingUnlock(item) {
    if (item.type === 'disable') return 'Disable blocking';
    if (item.type === 'removeSite') return `Remove ${item.site} from blocked list`;
    if (item.type === 'removePassword') return 'Remove password protection';
    return 'Unknown pending change';
  }

  async function renderPendingChanges() {
    const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);

    if (pendingUnlocks.length === 0) {
      pendingSection.style.display = 'none';
      pendingList.innerHTML = '';
      if (pendingRenderIntervalId) {
        clearInterval(pendingRenderIntervalId);
        pendingRenderIntervalId = null;
      }
      return;
    }

    pendingSection.style.display = 'block';
    const now = Date.now();
    pendingList.innerHTML = pendingUnlocks
      .map((item) => {
        const remaining = remainingMs(item.readyAt, now);
        const countdown = remaining > 0 ? formatSeconds(remaining / 1000) : 'applying now...';
        return `
          <div class="site-item">
            <span class="site-name">${describePendingUnlock(item)} — ${countdown}</span>
            <button class="btn btn-danger" data-pending-id="${item.id}">Cancel</button>
          </div>
        `;
      })
      .join('');

    pendingList.querySelectorAll('button[data-pending-id]').forEach((button) => {
      button.addEventListener('click', (e) => {
        const id = e.target.getAttribute('data-pending-id');
        cancelPendingUnlock(id);
      });
    });

    if (!pendingRenderIntervalId) {
      pendingRenderIntervalId = setInterval(renderPendingChanges, 1000);
    }
  }
```

- [ ] **Step 3: Render pending changes on popup load**

Right after the existing `await loadSettings();` line near the top of the `DOMContentLoaded` handler, add:

```js
  await renderPendingChanges();
```

- [ ] **Step 4: Queue instead of instantly acting for disable and remove-site**

Replace `handleToggleClick` with:

```js
  async function handleToggleClick() {
    try {
      const result = await chrome.storage.sync.get(['isEnabled', 'passwordHash']);
      const currentState = result.isEnabled !== false;
      const hasPassword = !!result.passwordHash;

      if (!currentState) {
        await toggleBlocking();
        return;
      }

      if (hasPassword) {
        await showPasswordModal('Disable Blocking', 'Enter password to disable website blocking:');
        await queuePendingUnlock('disable');
        showStatus(`Disabling scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
      } else {
        await toggleBlocking();
      }
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error: ' + error.message, 'error');
        console.error('Error in toggle handler:', error);
      }
    }
  }
```

Replace `removeWebsite` with:

```js
  async function removeWebsite(website) {
    console.log('removeWebsite called for:', website);
    try {
      const result = await chrome.storage.sync.get(['passwordHash']);
      const hasPassword = !!result.passwordHash;

      if (hasPassword) {
        await showPasswordModal('Remove Website', `Enter password to remove ${website}:`);
        await queuePendingUnlock('removeSite', website);
        showStatus(`Removal of ${website} scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
        return;
      }

      const blockedResult = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = blockedResult.blockedSites || [];
      const updatedSites = blockedSites.filter(site => site !== website);
      await chrome.storage.sync.set({ blockedSites: updatedSites });
      await displayBlockedSites(updatedSites);
      showStatus(`Removed ${website} from blocked list!`, 'success');
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error removing website: ' + error.message, 'error');
        console.error('Error removing website:', error);
      }
    }
  }
```

(`displayBlockedSites` becomes `async` in Task 14 — the `await` here is a no-op until then, which is harmless.)

- [ ] **Step 5: Manually verify the wait timer**

Reload the extension, with a password set from Task 10's verification. Toggle blocking off and enter the correct password. Expected: the toggle stays visually "on" (blocking still enabled), a status message says "Disabling scheduled in 15 minutes...", and a new "⏳ Pending Changes" section appears showing "Disable blocking — 14m 59s" with a live countdown and a Cancel button. Click Cancel and confirm the section disappears and blocking is unaffected.

To verify auto-apply without waiting 15 real minutes: in the service worker console, run `chrome.storage.sync.set({ pendingUnlocks: [{ id: 'manual-test', type: 'disable', readyAt: Date.now() - 1000 }] })`, wait ~65 seconds, then reopen the popup and confirm blocking is now off and the Pending Changes section is empty (this exercises the same `applyDuePendingUnlocks` path from Task 7).

- [ ] **Step 6: Commit**

```bash
git add popup.html popup.js
git commit -m "Queue disable/remove-site behind a mandatory wait timer"
```

---

### Task 12: `popup.js`/`popup.html` — forgot-password recovery

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`

**Interfaces:**
- Consumes: `computeReadyAt`, `remainingMs`, `hasElapsed` from `lib/pending.js`; `formatSeconds` from Task 10.
- Produces: recovery UI wired into `showPasswordModal`.

- [ ] **Step 1: Add recovery markup to the password modal**

In `popup.html`, inside `#passwordModal`'s `.modal-content`, right after the closing `</div>` of `.modal-buttons` and before `#modalStatus`, add:

```html
      <button id="forgotPasswordBtn" style="background:none;border:none;color:#fff;text-decoration:underline;cursor:pointer;margin-top:10px;font-size:0.85rem;">Forgot password?</button>
      <div id="recoverySection" style="display:none; margin-top: 15px;">
        <div id="recoveryStatus" class="password-status"></div>
        <div class="modal-buttons">
          <button class="btn btn-danger" id="recoveryConfirmBtn" style="display:none;">Remove Password Now</button>
          <button class="btn btn-secondary" id="recoveryCancelBtn">Cancel Recovery</button>
        </div>
      </div>
```

- [ ] **Step 2: Implement the recovery flow in `popup.js`**

Add DOM refs near the top, alongside the existing modal refs:

```js
  const forgotPasswordBtn = document.getElementById('forgotPasswordBtn');
  const recoverySection = document.getElementById('recoverySection');
  const recoveryStatus = document.getElementById('recoveryStatus');
  const recoveryConfirmBtn = document.getElementById('recoveryConfirmBtn');
  const recoveryCancelBtn = document.getElementById('recoveryCancelBtn');
  const RECOVERY_DELAY_MINUTES = 60;
  let recoveryIntervalId = null;
```

Add event listeners alongside the existing modal listener registrations:

```js
  forgotPasswordBtn.addEventListener('click', startRecoveryFlow);
  recoveryCancelBtn.addEventListener('click', cancelRecoveryFlow);
  recoveryConfirmBtn.addEventListener('click', completeRecoveryFlow);
```

Add the functions:

```js
  async function startRecoveryFlow() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery) {
      await chrome.storage.sync.set({ passwordRecovery: { requestedAt: Date.now() } });
    }
    await renderRecoveryStatus();
  }

  async function cancelRecoveryFlow() {
    await chrome.storage.sync.remove(['passwordRecovery']);
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
    recoverySection.style.display = 'none';
  }

  async function completeRecoveryFlow() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery || !hasElapsed(passwordRecovery.requestedAt, RECOVERY_DELAY_MINUTES, Date.now())) {
      return;
    }
    await removePassword();
    await chrome.storage.sync.remove(['passwordRecovery', 'passwordFailCount', 'passwordLockoutUntil']);
    updatePasswordStatus(false);
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
    recoverySection.style.display = 'none';
    passwordModal.style.display = 'none';
    if (currentModalReject) {
      currentModalReject(new Error('Password prompt cancelled'));
      currentModalReject = null;
      currentModalResolve = null;
    }
    showStatus('Password protection removed via recovery', 'success');
  }

  async function renderRecoveryStatus() {
    const { passwordRecovery } = await chrome.storage.sync.get(['passwordRecovery']);
    if (!passwordRecovery) {
      recoverySection.style.display = 'none';
      return;
    }

    recoverySection.style.display = 'block';

    const tick = async () => {
      const remaining = remainingMs(computeReadyAt(passwordRecovery.requestedAt, RECOVERY_DELAY_MINUTES), Date.now());
      if (remaining <= 0) {
        recoveryStatus.textContent = 'Recovery ready.';
        recoveryConfirmBtn.style.display = 'inline-block';
        if (recoveryIntervalId) {
          clearInterval(recoveryIntervalId);
          recoveryIntervalId = null;
        }
      } else {
        recoveryStatus.textContent = `Recovery available in ${formatSeconds(remaining / 1000)}.`;
        recoveryConfirmBtn.style.display = 'none';
      }
    };

    await tick();
    if (!recoveryIntervalId) {
      recoveryIntervalId = setInterval(tick, 1000);
    }
  }
```

In `showPasswordModal`, add `renderRecoveryStatus();` right after the `updateLockoutUI();` call added in Task 10.

In `closeModal`, add recovery-interval cleanup alongside the lockout cleanup:

```js
    if (recoveryIntervalId) {
      clearInterval(recoveryIntervalId);
      recoveryIntervalId = null;
    }
```

- [ ] **Step 3: Manually verify recovery timing**

Reload the extension with a password set. Open the password modal (e.g. via the disable toggle) and click "Forgot password?". Expected: a status shows "Recovery available in 59m 59s" (counting down) and no "Remove Password Now" button yet. Click "Cancel Recovery" and confirm the section disappears.

To verify completion without waiting a real hour: in the service worker console (shared storage, since `chrome.storage.sync` is not popup-scoped) run `chrome.storage.sync.set({ passwordRecovery: { requestedAt: Date.now() - 61 * 60 * 1000 } })`, then reopen the password modal. Expected: "Recovery ready." with a visible "Remove Password Now" button; clicking it removes password protection and closes the modal.

- [ ] **Step 4: Commit**

```bash
git add popup.html popup.js
git commit -m "Add forgot-password recovery flow with a 1-hour mandatory delay"
```

---

### Task 13: `popup.js`/`popup.html` — replace native prompt/confirm change-password flow

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`

**Interfaces:**
- Consumes: `queuePendingUnlock` from Task 11.
- Produces: `showNewPasswordModal(title, message): Promise<string | null>`, `showManageOptions(): void`, `resetModalToVerifyMode(): void`. Changes `showPasswordModal` and `handleModalConfirm` to branch on a `currentModalMode` variable.

- [ ] **Step 1: Add Change/Remove buttons to the modal markup**

In `popup.html`, inside `#passwordModal`'s `.modal-buttons`, add two more buttons after `modalCancel`:

```html
        <button class="btn btn-secondary" id="modalChangeBtn" style="display:none;">Change Password</button>
        <button class="btn btn-danger" id="modalRemoveBtn" style="display:none;">Remove Password</button>
```

- [ ] **Step 2: Add the mode state machine to `popup.js`**

Add DOM refs near the existing modal refs:

```js
  const modalChangeBtn = document.getElementById('modalChangeBtn');
  const modalRemoveBtn = document.getElementById('modalRemoveBtn');
  let currentModalMode = 'verify';
```

Add event listeners alongside the existing modal listener registrations:

```js
  modalChangeBtn.addEventListener('click', handleChangePasswordClick);
  modalRemoveBtn.addEventListener('click', handleRemovePasswordClick);
```

Add helper functions:

```js
  function resetModalToVerifyMode() {
    currentModalMode = 'verify';
    passwordInput.style.display = 'block';
    passwordInput.type = 'password';
    modalConfirm.style.display = 'inline-block';
    modalChangeBtn.style.display = 'none';
    modalRemoveBtn.style.display = 'none';
    modalCancel.textContent = 'Cancel';
  }

  function showManageOptions() {
    modalTitle.textContent = 'Manage Password';
    passwordInput.style.display = 'none';
    modalConfirm.style.display = 'none';
    modalChangeBtn.style.display = 'inline-block';
    modalRemoveBtn.style.display = 'inline-block';
    modalCancel.textContent = 'Close';
    modalStatus.style.display = 'none';
    recoverySection.style.display = 'none';
    passwordModal.style.display = 'block';
  }

  function showNewPasswordModal(title, message) {
    currentModalMode = 'setNew';
    return new Promise((resolve, reject) => {
      currentModalResolve = resolve;
      currentModalReject = reject;
      resetModalToVerifyMode();
      currentModalMode = 'setNew';
      modalTitle.textContent = title;
      passwordInput.placeholder = message || 'Enter new password (min 4 characters)';
      passwordInput.value = '';
      modalStatus.style.display = 'none';
      passwordModal.style.display = 'block';
      passwordInput.focus();
    });
  }

  async function handleChangePasswordClick() {
    passwordModal.style.display = 'none';
    const newPassword = await showNewPasswordModal('Change Password', 'Enter new password (min 4 characters):');
    if (newPassword) {
      await setPassword(newPassword);
      updatePasswordStatus(true);
      showStatus('Password changed successfully!', 'success');
    }
  }

  async function handleRemovePasswordClick() {
    passwordModal.style.display = 'none';
    resetModalToVerifyMode();
    await queuePendingUnlock('removePassword');
    showStatus(`Password removal scheduled in ${UNLOCK_DELAY_MINUTES} minutes — see Pending Changes below.`, 'success');
  }
```

- [ ] **Step 3: Make `showPasswordModal` reset to verify mode, and make `handleModalConfirm` branch on mode**

In `showPasswordModal`, add `resetModalToVerifyMode();` as the first line inside the `return new Promise((resolve, reject) => {` block, before the existing body.

At the very top of `handleModalConfirm`, before the existing lockout check, add:

```js
    if (currentModalMode === 'setNew') {
      const value = passwordInput.value;
      if (!value || value.length < 4) {
        modalStatus.textContent = 'Password must be at least 4 characters';
        modalStatus.className = 'status error';
        modalStatus.style.display = 'block';
        return;
      }
      passwordModal.style.display = 'none';
      if (currentModalResolve) {
        currentModalResolve(value);
        currentModalResolve = null;
        currentModalReject = null;
      }
      return;
    }

```

- [ ] **Step 4: Replace `handlePasswordBtn`**

Replace the whole `handlePasswordBtn` function (the native `prompt()`/`confirm()` version) with:

```js
  async function handlePasswordBtn() {
    const result = await chrome.storage.sync.get(['passwordHash']);
    const hasPassword = !!result.passwordHash;

    if (hasPassword) {
      try {
        await showPasswordModal('Verify Password', 'Enter your current password to manage protection:');
        showManageOptions();
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    } else {
      try {
        const newPassword = await showNewPasswordModal('Set Password', 'Choose a password (min 4 characters):');
        if (newPassword) {
          await setPassword(newPassword);
          updatePasswordStatus(true);
          showStatus('Password protection enabled!', 'success');
        }
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    }
  }
```

- [ ] **Step 5: Manually verify the new flow end to end**

Reload the extension with no password set. Click "Set Password" — expected: the modal opens titled "Set Password" with a text input (no native browser prompt appears anywhere). Enter `test1234` and confirm. Reopen the popup, click "Change Password" (now labeled from `updatePasswordStatus`) — expected: it first asks to verify the current password, then shows "Manage Password" with "Change Password" and "Remove Password" buttons (no native `confirm()` dialog). Click "Remove Password" — expected: modal closes, a status message says removal is scheduled in 15 minutes, and it appears in the Pending Changes panel from Task 11.

- [ ] **Step 6: Commit**

```bash
git add popup.html popup.js
git commit -m "Replace native prompt/confirm password flow with in-popup modal"
```

---

### Task 14: `popup.js`/`popup.html` — per-site schedule editor

**Files:**
- Modify: `popup.html`
- Modify: `popup.js`

**Interfaces:**
- Consumes: `cleanDomain` from `lib/domain.js`; `tomorrowDateString` from `lib/pending.js`.
- Produces: `displayBlockedSites(sites): Promise<void>` (now async), `saveSiteSchedule(site): Promise<void>`, `describeSchedule(schedule, pending): string`.

- [ ] **Step 1: Update site-item CSS for the new multi-line layout**

In `popup.html`, replace the `.site-item` rule:

```css
    .site-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px;
      margin-bottom: 8px;
      background: rgba(255, 255, 255, 0.1);
      border-radius: 8px;
      transition: background 0.3s;
    }
```

with:

```css
    .site-item {
      display: block;
      padding: 12px;
      margin-bottom: 8px;
      background: rgba(255, 255, 255, 0.1);
      border-radius: 8px;
      transition: background 0.3s;
    }

    .site-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .site-actions {
      display: flex;
      gap: 6px;
    }

    .schedule-status {
      margin-top: 4px;
      font-size: 0.75rem;
      opacity: 0.8;
    }

    .schedule-editor {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid rgba(255, 255, 255, 0.2);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
    }

    .schedule-editor input[type="time"] {
      padding: 4px 6px;
      border-radius: 4px;
      border: none;
    }
```

- [ ] **Step 2: Rewrite `displayBlockedSites` to render the schedule editor**

Replace the whole `displayBlockedSites` function in `popup.js` with:

```js
  function describeSchedule(schedule, pending) {
    if (pending) {
      return pending.enabled
        ? `Change pending — allowed ${pending.start}–${pending.end} daily starting tomorrow`
        : 'Change pending — always blocked starting tomorrow';
    }
    if (schedule && schedule.enabled) {
      return `Allowed ${schedule.start}–${schedule.end} daily`;
    }
    return 'Always blocked';
  }

  async function displayBlockedSites(sites) {
    if (sites.length === 0) {
      sitesList.innerHTML = '<div class="empty-state">No websites blocked yet</div>';
      return;
    }

    const { schedules = {}, pendingSchedules = {} } =
      await chrome.storage.sync.get(['schedules', 'pendingSchedules']);

    sitesList.innerHTML = sites
      .map((site) => {
        const domain = cleanDomain(site);
        const schedule = schedules[domain];
        const pending = pendingSchedules[domain];
        const statusText = describeSchedule(schedule, pending);
        const source = pending || schedule || {};
        const start = source.start || '18:00';
        const end = source.end || '19:00';
        const checked = schedule && schedule.enabled ? 'checked' : '';

        return `
          <div class="site-item">
            <div class="site-row">
              <span class="site-name">${site}</span>
              <div class="site-actions">
                <button class="btn btn-small btn-schedule-toggle" data-site="${site}">⏰</button>
                <button class="btn btn-danger" data-site="${site}">Remove</button>
              </div>
            </div>
            <div class="schedule-status">${statusText}</div>
            <div class="schedule-editor" data-editor-for="${site}" style="display:none;">
              <label><input type="checkbox" class="schedule-enabled-input" data-site="${site}" ${checked}> Allow during window</label>
              <input type="time" class="schedule-start-input" data-site="${site}" value="${start}">
              <span>to</span>
              <input type="time" class="schedule-end-input" data-site="${site}" value="${end}">
              <button class="btn btn-primary btn-small schedule-save-btn" data-site="${site}">Save</button>
            </div>
          </div>
        `;
      })
      .join('');

    sitesList.querySelectorAll('.btn-danger[data-site]').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        if (site) {
          removeWebsite(site);
        }
      });
    });

    sitesList.querySelectorAll('.btn-schedule-toggle').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        const editor = sitesList.querySelector(`.schedule-editor[data-editor-for="${site}"]`);
        if (editor) {
          editor.style.display = editor.style.display === 'none' ? 'flex' : 'none';
        }
      });
    });

    sitesList.querySelectorAll('.schedule-save-btn').forEach((button) => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        saveSiteSchedule(site);
      });
    });
  }
```

- [ ] **Step 3: Implement `saveSiteSchedule`**

Add to `popup.js`:

```js
  async function saveSiteSchedule(site) {
    const domain = cleanDomain(site);
    const editor = sitesList.querySelector(`.schedule-editor[data-editor-for="${site}"]`);
    const enabledInput = editor.querySelector('.schedule-enabled-input');
    const startInput = editor.querySelector('.schedule-start-input');
    const endInput = editor.querySelector('.schedule-end-input');

    const enabled = enabledInput.checked;
    const start = startInput.value;
    const end = endInput.value;

    const refresh = async () => {
      const { blockedSites = [] } = await chrome.storage.sync.get(['blockedSites']);
      await displayBlockedSites(blockedSites);
    };

    const { schedules = {}, passwordHash } = await chrome.storage.sync.get(['schedules', 'passwordHash']);

    if (!enabled) {
      const updated = { ...schedules };
      delete updated[domain];
      await chrome.storage.sync.set({ schedules: updated });
      showStatus(`Schedule removed for ${site} — always blocked.`, 'success');
      await refresh();
      return;
    }

    if (!start || !end) {
      showStatus('Please set both a start and end time.', 'error');
      return;
    }

    if (passwordHash) {
      try {
        await showPasswordModal('Change Schedule', `Enter password to allow ${site} during ${start}–${end}:`);
        const { pendingSchedules = {} } = await chrome.storage.sync.get(['pendingSchedules']);
        const updatedPending = {
          ...pendingSchedules,
          [domain]: { enabled: true, start, end, effectiveDate: tomorrowDateString() },
        };
        await chrome.storage.sync.set({ pendingSchedules: updatedPending });
        showStatus(`Schedule for ${site} will start tomorrow.`, 'success');
        await refresh();
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    } else {
      const updated = { ...schedules, [domain]: { enabled: true, start, end } };
      await chrome.storage.sync.set({ schedules: updated });
      showStatus(`${site} now allowed ${start}–${end} daily.`, 'success');
      await refresh();
    }
  }
```

- [ ] **Step 4: Await the now-async `displayBlockedSites` at its remaining call sites**

In `loadSettings()`, change `displayBlockedSites(blockedSites);` to `await displayBlockedSites(blockedSites);`.

In `addWebsite()`, change `displayBlockedSites(blockedSites);` to `await displayBlockedSites(blockedSites);`.

- [ ] **Step 5: Manually verify the schedule editor**

Reload the extension. In the popup, click the ⏰ button next to `youtube.com`. Expected: an inline editor appears with a checkbox, two time inputs (defaulting `18:00`–`19:00`), and a Save button. Check the box, set the start time to the current time and the end time to 5 minutes from now, click Save. With a password set, expect a password prompt then a "will start tomorrow" status and the status line reading "Change pending — ... starting tomorrow" — confirm visiting `youtube.com` right now is still blocked (schedule hasn't taken effect yet). With no password set, expect it to say "now allowed HH:MM–HH:MM daily" immediately and visiting `youtube.com` during that window loads normally (may take up to ~1 minute for the Task 6 alarm to recompute DNR rules; content.js's own check from Task 9 takes effect immediately on next navigation regardless).

- [ ] **Step 6: Commit**

```bash
git add popup.html popup.js
git commit -m "Add per-site schedule editor with next-day-staged activation"
```

---

### Task 15: Update README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document the new behavior**

Add a new `## 🔐 Password Hardening` subsection under the existing `### 🔐 Password Protection` section (after its "Security Notes" list) describing: the escalating lockout replacing the emergency override, the 15-minute mandatory wait before a disable/remove/password-removal takes effect, and the 1-hour forgot-password recovery delay.

Add a new `## ⏰ Site Access Scheduler` section (after `## 🔧 Customization`) describing: per-site daily allowed windows, that turning a schedule on (or editing it) with a password set takes effect starting the next day, and that turning a schedule off is instant.

In the `## 🤝 Contributing` section's feature-request list, change:

```markdown
- ⏰ **Time-based blocking**: Block sites during specific hours
```

to:

```markdown
- ⏰ **Time-based blocking**: ✅ **IMPLEMENTED!** Set a daily allowed window per site
```

In `### Required Permissions:`, add a line:

```markdown
- `alarms`: Apply delayed unlocks and schedule changes even while the popup is closed
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "Document password hardening and site access scheduler in README"
```

---

### Task 16: End-to-end manual verification pass

**Files:** none (verification only)

- [ ] **Step 1: Run the full unit test suite**

Run: `npm test`
Expected: all `domain.test.js`, `schedule.test.js`, `lockout.test.js`, `pending.test.js` assertions print `ok -` lines with exit code 0.

- [ ] **Step 2: Fresh install sanity check**

Remove the extension from `chrome://extensions` if already loaded, then "Load unpacked" against the repo root again. Expected: no console errors on the service worker's inspect page, `youtube.com` is blocked by default, and the popup opens without errors.

- [ ] **Step 3: Full lockout-then-recovery-then-reinstall walkthrough**

Set a password. Fail it 6 times in a row from the disable-blocking flow and confirm the lockout durations roughly match `0s, 0s, 30s, 60s, 300s` for attempts 1-5 (skip waiting out the 5-minute one; instead clear it via the service worker console with `chrome.storage.sync.set({ passwordLockoutUntil: 0 })` to keep the walkthrough short) and that attempt 6 shows 1800s. Confirm no path removes the password. Start a recovery request, cancel it, confirm protection remains. Uninstall the extension entirely via `chrome://extensions`, then reload it unpacked again from the same profile. Expected: the password and blocked-sites list are still present (proving `chrome.storage.sync` persistence survives the reinstall), consistent with the design's "reinstalling is pointless" mitigation.

- [ ] **Step 4: Scheduler across a real day boundary (optional, best-effort)**

If convenient, set a per-site schedule with a password active and leave the extension running past local midnight. Expected: the next day, the status line for that site no longer says "starting tomorrow" and reflects the active window, without any manual action.

- [ ] **Step 5: Final commit if anything was adjusted during verification**

If any fix was needed during this pass, commit it separately with a message describing exactly what was wrong and how it was fixed.

---

## Self-Review Notes

- **Spec coverage:** §1 lockout → Task 10; §1 recovery → Task 12; §1 wait timer → Task 11; §1 modal consistency → Task 13; §2 scheduler enforcement → Tasks 5, 8, 9; §2 next-day staging → Tasks 8, 14; §3 UI → Tasks 11, 14, 10/12 (modal); §4 alarms/technical notes → Tasks 6, 7, 8. All spec sections have a covering task.
- **Deviation from spec, called out explicitly:** the spec's Technical Notes section anticipated duplicating the schedule/domain check between `background.js` and `content.js` "since no build step exists to share a module." Tasks 1-4 found a zero-build way to share it anyway (`importScripts` for the service worker, multiple entries in the manifest's `content_scripts.js` array, and multiple `<script>` tags in the popup all load the same plain files into a shared global scope). This is strictly better than the spec's fallback and changes no user-facing behavior, so it's implemented as designed here rather than re-opening brainstorming.
- **Extension beyond the literal spec text:** the spec's action table didn't explicitly list "remove password" as its own row, but per the core principle it is clearly restriction-decreasing (more so than disabling blocking, since it removes the gate for everything else), so Tasks 7, 11, and 13 treat "Remove Password" as a `pendingUnlocks` entry subject to the same 15-minute wait as disabling blocking or removing a site. Changing to a new (still non-empty) password is treated as not restriction-decreasing and stays instant.
