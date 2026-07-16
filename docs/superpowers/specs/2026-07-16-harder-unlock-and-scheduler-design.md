# Harder Unlock + Site Access Scheduler

Status: Approved
Date: 2026-07-16

## Problem

The extension's password protection is too easy to defeat in the moment of
temptation:

- Entering the correct password disables blocking or removes a site
  **instantly** — there's no friction between "I want to check just one
  thing" and actually being unblocked.
- The "5 wrong passwords" flow offers an **emergency override that deletes
  password protection entirely** — anyone (including the user, in a weak
  moment) can defeat it on purpose by failing the password 5 times.
- There's no way to allow a site during specific hours without either
  leaving it unblocked all the time or manually unlocking/relocking it
  every day.

Separately: nothing in software can stop a user from disabling or removing
the extension itself via `chrome://extensions` — Chrome deliberately gives
extensions no API to prevent their own removal. This design does not
attempt that. It does keep `chrome.storage.sync` as the persistence layer,
so an uninstall+reinstall under the same signed-in Chrome profile restores
the password and blocklist immediately, making "just reinstall it" pointless
as an escape hatch.

## Core principle

Every user action is classified as either **restriction-increasing** (always
free and instant) or **restriction-decreasing** (gated once a password is
set). This extends the existing pattern in the codebase, where adding a site
to the blocklist is free but removing one (with a password set) is not.

| Action | Type | Gate (only once a password is set) |
|---|---|---|
| Add site to blocklist | increase | none — instant |
| Enable blocking toggle | increase | none — instant |
| Turn OFF a per-site schedule | increase | none — instant |
| Remove site from blocklist | decrease | password + 15-min mandatory wait |
| Disable blocking toggle | decrease | password + 15-min mandatory wait |
| Turn ON, or edit the times of, a per-site schedule | decrease | password + change queued for next calendar day |

If no password has ever been set, behavior is unchanged from today — all
hardening in this design is opt-in the moment the user sets a password.

## 1. Password hardening

### Escalating lockout (replaces the emergency override)

The current "5 wrong attempts → remove password protection entirely" flow is
removed. Instead, wrong attempts accumulate a `failCount` and trigger an
escalating lockout, during which the password input is disabled:

```
failCount:  1    2    3    4     5     6+
lockout:    0s   0s   30s  60s   300s  1800s (capped at 1800s)
```

`failCount` and `lockoutUntil` (an absolute timestamp) are persisted in
`chrome.storage.sync` so the lockout survives closing the popup or
restarting the browser. A successful password entry resets `failCount` to 0.

No number of wrong guesses ever removes or weakens the password.

### Forgot-password recovery

A "Forgot password?" link (shown in the password modal) starts a recovery
request:

- Stores `passwordRecovery: { requestedAt: <timestamp> }`.
- The popup shows a live countdown: "Recovery available in Xm" until 1 hour
  (`RECOVERY_DELAY_MINUTES = 60`) has elapsed since `requestedAt`.
- Once elapsed, a "Remove Password Now" button becomes available. Clicking
  it re-checks elapsed time (never trusts client-side disabled-state alone)
  and, if valid, removes `passwordHash` and clears `passwordRecovery`.
- The request can be cancelled at any time (cancelling only restores full
  protection, so it needs no gate itself).
- Starting a new recovery request while one is already pending does not
  reset or shorten the existing timer.

### Mandatory wait timer for disable / remove

Today, entering the correct password immediately performs the disable or
removal. This changes to a two-phase flow:

1. User enters the correct password for "Disable Blocking" or "Remove
   [site]".
2. Instead of applying immediately, a pending action is queued:
   `pendingUnlocks: [{ id, type: 'disable' | 'removeSite', site?, readyAt }]`
   with `readyAt = now + 15 minutes` (`UNLOCK_DELAY_MINUTES = 15`).
3. The popup shows a "Pending changes" panel listing each pending action
   with a live countdown and a "Cancel" button (cancelling requires no
   password — it only increases restriction).
4. A background alarm (see Technical Notes) applies the action automatically
   once `readyAt` passes, even if the popup is closed, and removes it from
   `pendingUnlocks`.
5. Re-requesting the same action while one is already pending does not
   reset the timer — the existing `readyAt` stands.

### Modal consistency

The existing "Change Password" flow (which uses native `prompt()` /
`confirm()` dialogs) is replaced with the same in-popup modal used
elsewhere, so all password interactions — verify, set, change, remove,
recovery, lockout — go through one consistent UI component.

## 2. Site access scheduler

- Each blocked site may optionally have a **daily allowed window**:
  `schedules: { "<domain>": { enabled: bool, start: "HH:MM", end: "HH:MM" } }`.
- Only one recurring daily window per site (no per-day-of-week variation,
  no date ranges) — this is the "simple daily window" scope.
- Windows may span midnight (e.g. `start: "22:00", end: "02:00"`); this is
  treated as wrapping to the next day.
- While the current local time falls inside a site's enabled window, that
  site is treated as not blocked — by DNR rules, by `content.js`, and by the
  tab-update blocked-message injector — regardless of the global enable
  toggle's site list membership.
- **Turning a schedule on, or editing the start/end time of an already-on
  schedule**, is restriction-decreasing: if a password is set, it requires
  password verification and is staged as
  `pendingSchedules: { "<domain>": { enabled, start, end, effectiveDate } }`
  with `effectiveDate` set to tomorrow's date (local). It has no effect on
  today's blocking. A background check (alarm + on-popup-open + on-startup)
  promotes `pendingSchedules[domain]` into live `schedules[domain]` once
  `effectiveDate` arrives, then clears the pending entry.
  - Any edit to the times of a schedule that is currently on is treated as
    a full decrease (queued for tomorrow) rather than trying to determine
    whether the edit is a widen or narrow — this keeps the rule simple and
    unambiguous, at the cost of also delaying a would-be narrowing edit by
    a day. Given narrowing is rare and increases restriction anyway in the
    interim (schedule stays as before until the new value takes effect),
    this tradeoff is acceptable.
- **Turning a schedule off** is restriction-increasing: instant, no
  password, no delay — the site simply reverts to fully blocked (24/7)
  immediately.
- If no password is set, schedule changes apply instantly (same "opt-in
  hardening" principle as everywhere else in this design).

## 3. UI changes (popup)

- Each entry in the blocked-sites list gets a "⏰ Schedule" affordance that
  expands an inline editor: enable checkbox + start/end `<input
  type="time">`, plus status text:
  - "Always blocked" (no schedule)
  - "Allowed 18:00–19:00 daily" (active schedule)
  - "Change pending — starts tomorrow" (staged schedule change)
- A new "Pending changes" section lists in-flight delayed actions
  (disable-blocking, remove-site) with live countdowns and per-item Cancel
  buttons. Hidden entirely when there are no pending actions.
- The password modal gains:
  - A lockout state (countdown, disabled input/confirm) when `lockoutUntil`
    is in the future.
  - A "Forgot password?" link and the recovery countdown / "Remove Password
    Now" button once eligible.

## 4. Technical notes

- New `alarms` permission in `manifest.json`. A `chrome.alarms` alarm
  (`periodInMinutes: 1`) wakes the (potentially suspended) MV3 service
  worker to:
  1. Apply any `pendingUnlocks` whose `readyAt` has passed.
  2. Promote any `pendingSchedules` whose `effectiveDate` has arrived.
  3. Recompute DNR dynamic rules, skipping block rules for any domain
     currently inside its active schedule window (DNR has no native
     time-of-day condition, so this is re-evaluated every minute instead).
- The same "is this domain currently inside its allowed window" pure
  function is duplicated in `background.js` and `content.js`, consistent
  with the existing duplication of `isBlocked` between those two files —
  no build step exists to share a module between the service worker and
  content-script contexts.
- All delay/lockout math is done from timestamps stored in
  `chrome.storage.sync`, never from in-memory popup state, so closing the
  popup, restarting the browser, or the service worker going idle cannot
  reset or skip a countdown.
- Explicit non-goal: preventing the extension from being disabled/removed
  via `chrome://extensions`. No such API exists for extensions to hook.
  Mitigated only indirectly by `chrome.storage.sync` persistence surviving
  reinstall under the same Chrome profile.

## Constants (tunable, defined once near the top of `background.js`)

- `UNLOCK_DELAY_MINUTES = 15`
- `RECOVERY_DELAY_MINUTES = 60`
- `LOCKOUT_SCHEDULE_SECONDS = [0, 0, 30, 60, 300, 1800]` (index by
  `failCount`, clamped to last entry)

## Out of scope

- Per-day-of-week or date-range schedules (only a single daily window per
  site).
- Any mechanism to prevent disabling/removing the extension itself.
- Cross-device enforcement beyond what `chrome.storage.sync` already
  provides.
- Usage analytics / statistics dashboard (mentioned in the README's future
  ideas list, unrelated to this change).
