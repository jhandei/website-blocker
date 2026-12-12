# URL Path Blocking — Design

**Date:** 2026-07-26
**Status:** Approved

## Goal

Let the user block a specific path on a site instead of the whole domain — e.g. block
`youtube.com/shorts` while leaving the rest of YouTube usable.

## Decisions

| Decision | Choice |
|---|---|
| Pattern syntax | Prefix match on the path, with optional `*` wildcard |
| Behavior when a blocked path is hit | Replace the document with the existing "Website Blocked" screen |
| Code organization | One shared `matcher.js` used by background, content script, and popup |
| In-app (SPA) navigation detection | Watcher inside `content.js`, installed only on hosts that have a path rule |

## Storage

`blockedSites` stays a flat `string[]`. Entries may now contain a path:

```json
["youtube.com", "m.youtube.com", "youtube.com/shorts", "reddit.com/r/*/comments"]
```

Existing entries contain no `/`, so they parse as domain rules and behave exactly as
today. **No migration and no new storage key.** This is a hard requirement: an install
that never adds a path rule must be bit-for-bit unchanged in behavior.

## `matcher.js`

Pure functions, no `chrome.*` access, so it loads in all three contexts and is testable
under plain Node.

### `parseRule(entry) -> {host, path, source} | null`

Normalization, in order:

1. `trim()`, lowercase. Empty → `null`.
2. Strip a leading protocol (`https://`, `http://`).
3. Strip a leading `www.`.
4. Split at the **first** `/`: everything before is `host`, everything from the `/` on is
   the raw path.
5. Validate `host` against the existing domain regex from `popup.js`. Invalid → `null`.
6. Strip trailing sugar from the path, in this order: `/**`, then `/*`, then `/`.
7. Empty path → `path: null` (a domain rule).

| Input | `host` | `path` |
|---|---|---|
| `youtube.com` | `youtube.com` | `null` |
| `https://www.youtube.com/` | `youtube.com` | `null` |
| `youtube.com/shorts` | `youtube.com` | `/shorts` |
| `youtube.com/shorts/**` | `youtube.com` | `/shorts` |
| `youtube.com/shorts/*` | `youtube.com` | `/shorts` |
| `youtube.com/**` | `youtube.com` | `null` |
| `reddit.com/r/*/comments` | `reddit.com` | `/r/*/comments` |
| `not a domain` | — | `null` |

Matching is case-insensitive on both host and path. Real URL paths are case-sensitive,
but case-insensitive is more forgiving for hand-typed rules and matches DNR's MV3
default for `isUrlFilterCaseSensitive`.

### `pathToRegex(path) -> RegExp`

Escape regex metacharacters **except** `*`, then `*` → `[^/]*` so a wildcard cannot cross
a path segment. Anchor at the start and require a segment boundary at the end:

```
^<escaped>($|[/?])
```

The trailing `($|[/?])` is what stops `/shorts` from matching `/shortsomething`. There is
no `$` anchor after it — this is a prefix match, so anything may follow the boundary.

### `matchesUrl(url, entries) -> boolean`

1. Parse `url`; unparseable → `false`.
2. Non-`http(s)` protocol → `false`.
3. `hostname = url.hostname.toLowerCase()`, `target = (url.pathname + url.search).toLowerCase()`.
4. For each parsed rule (nulls filtered out):
   - Host must match `hostname === rule.host || hostname.endsWith('.' + rule.host)` —
     identical to today's subdomain behavior, so `youtube.com/shorts` also covers
     `m.youtube.com/shorts` and `www.youtube.com/shorts`.
   - `rule.path === null` → blocked.
   - Otherwise → `pathToRegex(rule.path).test(target)`.

Including `search` in the target is what makes `youtube.com/watch` catch `/watch?v=…`.

### `hostHasPathRule(hostname, entries) -> boolean`

True when any rule with a non-null path matches `hostname` by the host test above. Used
by the content script to decide whether to install the SPA watcher at all.

### `toDnrRules(entries, startId) -> Rule[]`

- **Domain rule** → today's two rules, unchanged:
  `*://<host>/*` and `*://*.<host>/*`
- **Path rule with no `*`** → two rules terminated with DNR's separator character `^`,
  which matches any non-`[a-zA-Z0-9_\-.%]` character *and* end-of-URL, reproducing the
  matcher's segment-boundary semantics:
  `*://<host><path>^` and `*://*.<host><path>^`
- **Path rule containing `*`** → **no DNR rule.**

That last case is deliberate. DNR's `*` crosses `/`, so it is looser than the matcher's
`[^/]*`; emitting it could block a URL the matcher would allow, and a network-level block
cannot be undone by the content script. DNR is only a fast path here — the content script
must run for SPA navigation anyway — so wildcard rules are simply caught in-page instead.
DNR must never over-block relative to the matcher.

IDs continue to come from the existing sequential counter in `updateBlockingRules`.

## Integration

Loading the shared module requires no ESM conversion and no bundler:

- `background.js`: `importScripts('matcher.js')` at the top (MV3 service workers are
  classic scripts by default).
- `manifest.json`: content script becomes `"js": ["matcher.js", "content.js"]` — content
  script files share one scope.
- `popup.html`: `<script src="matcher.js">` before `popup.js`.

### `background.js`

- `updateBlockingRules` builds rules via `toDnrRules`. Existing try/catch and the
  per-rule individual-add fallback stay as they are.
- `isBlocked()` (currently hostname-only) is replaced by a call to `matchesUrl`.
- The `tabs.onUpdated` injection of `showBlockedMessage` is unchanged; it now fires for
  path matches too, because `isBlocked` understands them.

### `content.js`

- The inline hostname check is replaced by `matchesUrl(location.href, blockedSites)`.
  The existing block screen and `MutationObserver` re-assert logic are unchanged.
- **SPA watcher.** If the page is *not* blocked on load but
  `hostHasPathRule(location.hostname, blockedSites)` is true, install:
  - `popstate` and `hashchange` listeners, and
  - a ~400ms `setInterval` comparing `location.href` against the last seen value.

  On any change, re-run `matchesUrl`; if it now matches, run the same block-screen path
  and clear the interval.

  The watcher is installed **only** on hosts that have a path rule, so unrelated sites pay
  nothing. Polling is needed because content scripts run in an isolated world — overriding
  `history.pushState` there never observes the page's own calls. The alternative,
  `chrome.webNavigation.onHistoryStateUpdated`, was rejected: it requires adding the
  `"webNavigation"` permission (which disables a published extension until users
  re-approve) and pays service-worker wakeup latency before it can inject.

### `popup.js`

- `isValidDomain` → `isValidRule`, implemented as `parseRule(input) !== null`.
- The "already blocked" prefill check (`popup.js:484`) uses `matchesUrl`.
- Input normalization uses `parseRule` so the stored string is canonical
  (`youtube.com/shorts/**` is stored as `youtube.com/shorts`), which keeps the duplicate
  check meaningful.
- Prefill behavior is unchanged: current hostname only.
- **Targeted fix:** `displayBlockedSites` (`popup.js:236-243`) interpolates entries into
  an HTML string, including into `data-site="…"`. A `"` in a rule breaks the attribute
  today, and paths widen that input surface. Rebuild those rows with
  `createElement`/`textContent` instead. In scope because this feature makes the bug
  easier to trip.

## Error handling

`parseRule` returns `null` for anything malformed and those entries are filtered out
everywhere. One bad stored string cannot break DNR rule-building or throw at
`document_start`. Existing try/catch blocks are preserved.

## Testing

`matcher.test.js`, run with `node --test`. No dependencies, no `package.json` — possible
because `matcher.js` touches no browser APIs.

Cases:

- Normalization table above, including protocol/`www.`/trailing-sugar stripping.
- Segment boundary: `/shorts` matches `/shorts` and `/shorts/abc`, not `/shortsomething`.
- Query string: `youtube.com/watch` matches `/watch?v=x`.
- Wildcard scope: `reddit.com/r/*/comments` matches `/r/foo/comments`, not `/r/a/b/comments`.
- Subdomains: `youtube.com/shorts` matches `m.youtube.com/shorts`.
- Isolation: `youtube.com/shorts` does **not** match `youtube.com` or `youtube.com/feed`.
- Regression: a bare-domain entry matches exactly as before, including subdomains.
- `toDnrRules` emits nothing for wildcard path rules and the unchanged pair for domain rules.
- Garbage entries are ignored rather than throwing.

### Manual browser checklist

1. Hard load `youtube.com/shorts/<id>` → blocked (DNR, page never loads).
2. Load `youtube.com` → loads normally.
3. From `youtube.com`, click a Short → block screen appears (watcher).
4. Back/forward across the boundary behaves.
5. `youtube.com/watch?v=…` unaffected while only `/shorts` is blocked.
6. Add a wildcard rule → confirm it blocks in-page even with no DNR rule.
7. Existing domain-only entry still blocks the whole site.
8. Toggling blocking off disables all of the above.

## Out of scope

The block-screen HTML is duplicated between `background.js:209` and `content.js:52` with
differing content. Unrelated to this feature; left alone.
