## Description

The landing router awaited a dynamic stylesheet import before revealing and rendering `#app`. `ensureLandingStyles()` had no error handling and only set `landingStylesLoaded = true` on success, so a failed `import('../styles/style.css')` rejected `handleRoute()` before the render path. Since the `popstate`, `navigate`, and `init` callers invoke `handleRoute()` fire-and-forget, that rejection was unhandled: `#app` stayed hidden and empty and the user saw a blank page.

Hash scrolling passed `window.location.hash` directly to `document.querySelector()`, treating a hash as a CSS selector. Ids containing characters that are meaningful in selectors (`.`, `:`, `[`) or hashes with malformed percent-encoding could throw a `DOMException`, breaking the scroll step.

This PR makes style loading non-blocking, guards the render callback, and resolves hash targets as literal ids with a safe fallback, without changing routes or the 200 ms fade behavior.

## Changes Made

- **Bug fixes**
  - `src/landing_comp/router.js` — `ensureLandingStyles()` wraps the dynamic import in `try/catch`, logs `[Router] Failed to load landing styles`, and leaves `landingStylesLoaded` unset on failure so a later navigation can retry.
  - `src/landing_comp/router.js` — the `setTimeout` render callback is wrapped in `try/catch`; on an unexpected render error it restores `app.style.opacity = '1'` and logs `[Router] Failed to render route` instead of leaving a transparent view.
  - `src/landing_comp/router.js` — added the exported pure helper `getHashId(hash)`: returns `null` for empty, bare `#`, or malformed percent-encoded hashes, otherwise decodes `hash.slice(1)`.
  - `src/landing_comp/router.js` — added `scrollToHash(hash)`, which resolves the target with `document.getElementById(id)` and scrolls via `scrollIntoView({ behavior: 'smooth', block: 'start' })`, falling back to `window.scrollTo({ top: 0, behavior: 'smooth' })`. The whole step is inside `try/catch`. This replaces the raw `document.querySelector(window.location.hash)` block.
- **Tests**
  - `tests/landing-router.unit.test.js` — new file with 7 tests: `getHashId` cases for normal, encoded, CSS-special, and malformed hashes, plus source-level guards for the style-import catch, the literal-id lookup, and a render path that is neither aborted nor unguarded.

## Impact

- Landing navigation no longer goes blank when the stylesheet chunk fails to load: the content renders unstyled but visible and usable.
- Hash links scroll to literal ids, including ids with CSS-special characters. Missing, empty, malformed, or unknown hashes fall back to the top of the page without throwing.
- Backward compatible on the happy path: same routes, same `await` order, same 200 ms fade and interactivity wiring. `handleRoute()` no longer has a rejection path from the style import, so the fire-and-forget callers stay safe.
- Caveat: the browser-level behavior is covered by source-level guards and pure-helper tests only; there is no DOM runner installed in this repo.

## Notes

- Verification: new test file RED (missing `getHashId` export) then GREEN at 7/7; `npm run test:unit` 88/88; `npm run build` exit 0 with only the pre-existing chunk-over-500-kB warning.
- Manual smoke verified in browser (see **Browser Verification** below).
- Out of scope in the source debt document: rapid-navigation `setTimeout` race conditions and the fact that no `href="#..."` links currently exist in the landing components.
- Commit and push are intentionally left to the maintainer.

## Browser Verification

Manual smoke verified in browser. All points and subcategories below passed.

### 1. Normal routes

- `/`, `/features`, `/privacy`, `/terms`, and `/contact` each rendered content (no blank page), opacity transition completed, and no router errors in the console.
- Internal navigation (Home "Explore Features" and footer links: Privacy, Terms, Contact) and browser back/forward navigation worked as expected.

### 2. Normal hash (`#advertising`)

- `http://localhost:5173/privacy#advertising` (page reload) scrolled to the "Advertising on Selene" section (`id="advertising"`).
- Navigating from another route (e.g. `/features`) to `/privacy#advertising` also scrolled to the correct section.

### 3. Special, encoded, and malformed hashes (safe behavior)

- Encoded valid hash (`#section%202`): decoded correctly and scrolled to the target element (no error).
- Selector-special hashes (`/#a.b`, `/#a:[`): no `DOMException`/`SyntaxError`, no blank page; safe fallback to top.
- Malformed percent-encoding (`#%E0%A4%A`, `#%%%`): no console exception; navigation kept working with safe fallback to top.
- Empty/bare hash (`#`): loaded normally, no error, stayed at top.

### 4. Landing CSS blocked during navigation (key case)

- `*/styles/style.css*` (landing stylesheet) was blocked via DevTools request blocking; the request was shown as blocked and the console logged `[Router] Failed to load landing styles ...` (expected).
- Hard reload with the block active: the landing rendered content (unstyled) — not blank, not hidden, and not transparent.
- With the block still active, navigation to `/features`, `/privacy`, `/terms`, and `/contact` (links and back/forward): content remained visible (unstyled) on each navigation, never blank; the console could repeat the expected load-failure log, but navigation was not broken.
- After removing the block and reloading: the landing returned to the normal styled view.

**Result:** All 4 points and all subcategories verified and approved.
