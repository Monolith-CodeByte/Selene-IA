# Landing router navigation debt — async style load and hash scroll

**Status:** Active (confirmed in current code, read-only review)  
**Area:** Frontend / landing infrastructure  
**Related file:** `src/landing_comp/router.js`  
**Date:** 2026-12-17  
**Branch observed:** `hotfix/test-contact-submit-scope` (local working tree)

## Source (reported debt)

> Currently, the landing page navigation system can fail when it tries to load certain styles dynamically.
> If an error occurs during that load, the page can go blank because the system continues with part of the process but does not finish rendering the content correctly.
> Also, some links that use special identifiers (`#`) can cause errors when trying to scroll automatically to a page section.
>
> What we must do:
> - Review `handleRoute()` and fix its async handling.
> - Make sure style-loading errors are handled correctly.
> - Prevent a navigation error from leaving the page blank.
> - Review scrolling to page sections through `#` links.
> - Make sure identifiers containing special characters can be used correctly.
>
> Acceptance criteria:
> - Navigation works correctly even if an error occurs while loading styles.
> - A navigation error does not leave the page blank.
> - Links to page sections work correctly.
> - Identifiers containing special characters do not cause errors.
> - Existing navigation is not broken.

## Evidence (current code)

### 1) Style load is awaited before render and is not failure-safe

- `src/landing_comp/router.js:14-22` — `ensureLandingStyles()` dynamically imports the landing stylesheet and only marks it as loaded after a successful import. There is no `try/catch`:
  - `await import('../styles/style.css');`
  - `this.landingStylesLoaded = true;` runs only on success.
- `src/landing_comp/router.js:41-55` — `handleRoute()` is `async` and awaits the style load **before** making `#app` visible and before rendering:
  - `await this.ensureLandingStyles();` (line 50)
  - `app.classList.remove('hidden')` / opacity transition / `setTimeout(() => { app.innerHTML = route(); ... }, 200)` happen only after that await (lines 52+).
- `src/landing_comp/router.js:10, 34-39, 155-157` — callers invoke `handleRoute()` without `await` or rejection handling (`popstate` listener, `navigate()`, `init()`). A rejected `handleRoute()` becomes an unhandled promise rejection.
- Initial mount context (`src/main.js:238-242`): before routing the landing, `#app` is hidden (`app.classList.add('hidden')`) and `document.body` gets `landing-active`; then `landingRouter.init()` triggers `handleRoute()`.

**Why this confirms the blank page:** on the first landing render (or any navigation while styles are not yet loaded), a failed `import('../styles/style.css')` rejects `ensureLandingStyles()`, which aborts `handleRoute()` before line 52. `#app` stays hidden and empty, so the user sees a blank page. The same abort happens on later navigations when styles were never successfully loaded.

### 2) Hash scrolling uses the raw hash as a CSS selector

- `src/landing_comp/router.js:61-68`:
  - reads `window.location.hash`;
  - resolves the target with `document.querySelector(window.location.hash)`;
  - scrolls to it when found; otherwise scrolls to top.
- There is no `try/catch`, no decoding, and no safe fallback for invalid selectors. `document.querySelector()` throws a `DOMException` (`SyntaxError`) for an invalid selector string, so a malformed/special-character hash breaks this scroll step.
- The lookup is selector-based (not an id literal lookup), so special characters that are meaningful in CSS selectors are fragile unless escaped.

**Current context:** existing landing ids are simple (`contact-form`, `form-container`, `advertising` in `src/landing_comp/pages.js`) and no `href="#..."` links were found in `src/landing_comp/pages.js` / `src/landing_comp/components.js`. The defect is still present in code and reproduces when a hash targets an id with special characters or is otherwise an invalid selector.

## UI behavior (before / after)

### Before (current behavior)

1. **Style load fails during landing navigation**
   - User enters the landing (or navigates / goes back-forward).
   - The router tries to load landing CSS.
   - The CSS load fails (for example a network/chunk error).
   - The route handler stops mid-way and never renders the content.
   - **What the user sees:** a blank/empty page.

2. **Link/URL with a `#` section**
   - User opens or follows a link that should scroll to a section (`#...`).
   - The router looks up the target using the raw hash as a selector.
   - If the id contains special characters (or the selector is invalid), the lookup errors.
   - **What the user sees:** the page may render, but it does not scroll to the intended section (and an error is thrown in the console instead of being handled).

### After (expected behavior when fixed)

1. **Style load fails during landing navigation**
   - Navigation is not blocked by the CSS failure.
   - **What the user sees:** the landing still renders (content/structure is visible and usable). It may look less styled, but it never goes blank.

2. **Link/URL with a `#` section**
   - A valid `#section` scrolls to that section when it exists.
   - If the id has special characters, or the hash is invalid / missing, there is no error.
   - **What the user sees:** correct scroll when possible; otherwise the page stays at the top and navigation keeps working normally.

## Proposed fix (senior-level, minimal scope)

**Scope:** `src/landing_comp/router.js` only (+ one new unit test). No new dependencies, no route/component UX changes, keep the existing 200 ms fade behavior.

### 1) Make style loading non-blocking (removes the blank page)

- Wrap the dynamic import in `ensureLandingStyles()` with `try/catch`.
  - On failure: log a clear error (e.g. `[Router] Failed to load landing styles`) and **do not** set `this.landingStylesLoaded = true` (so the next navigation can retry).
  - Do not rethrow.
- Keep `await this.ensureLandingStyles()` in `handleRoute()`, but now it is safe (never rejects). The render path (`remove('hidden')`, fade, `app.innerHTML = route()`, `initializeInteractivity()`) must always run, with or without styles.
- Add a small defensive `try/catch` around the render callback body (inside `setTimeout`) that restores `app.style.opacity = '1'` and logs on unexpected render errors, so a render-side failure cannot leave a transparent/blank view.

**Rationale:** the happy path is unchanged (styles load as before). On failure, content still renders and remains usable.

### 2) Make hash scrolling robust and safe

- Extract a small pure helper, e.g. `getHashId(hash)` (exportable for unit tests):
  - return `null` for empty/`#` hash;
  - take `hash.slice(1)` and `decodeURIComponent(...)` inside `try/catch` (malformed encoding => `null`, no throw);
  - return `null` for an empty decoded id.
- Resolve the target with `document.getElementById(id)` (literal id lookup, not a CSS selector) and scroll with `scrollIntoView({ behavior: 'smooth', block: 'start' })` when found.
- Fallback to `window.scrollTo({ top: 0, behavior: 'smooth' })` when the hash is missing/invalid/not found.
- Wrap the scroll step in a defensive `try/catch`.
- Replace the current inline block in `handleRoute()` with `this.scrollToHash(window.location.hash)` (or equivalent).

**Rationale:** `getElementById` does not parse CSS selector syntax, so special characters in ids do not throw. Decoding handles encoded hashes; `try/catch` keeps navigation safe.

### 3) Async resilience

- With the known rejection points contained, `handleRoute()` becomes fail-safe. Existing fire-and-forget callers (`popstate`, `navigate`, `init`) remain valid without changing navigation semantics.

## Acceptance criteria mapping

- **Navigation works even if style loading fails** → import is caught; render no longer depends on import success.
- **A navigation error does not leave the page blank** → render always executes; safety net restores opacity.
- **Links to page sections work correctly** → decoded hash id resolved and scrolled.
- **Identifiers with special characters do not cause errors** → literal `getElementById` lookup + defensive handling.
- **Existing navigation is not broken** → same routes, same fade/render flow, same interactivity wiring.

## Verification plan

- **Unit (Node, repo style):** `tests/landing-router.unit.test.js` covering `getHashId` (normal hash, encoded hash, special characters, empty/`#`, malformed percent-encoding) and a small source-level guard confirming `ensureLandingStyles` catches import failures and `handleRoute` no longer uses raw `querySelector(window.location.hash)`.
- **Manual smoke:**
  1. Block/fail the landing style asset (DevTools) and navigate the landing → page renders (not blank).
  2. Navigate to an existing hash (`#advertising`) and to a hash with encoded/special characters → no error; correct scroll or safe top fallback.
  3. Normal route navigation (`/`, `/features`, `/privacy`, `/terms`, `/contact`) still works.

## Risks and out of scope

- **Risk:** low. Localized to `router.js`; happy path unchanged.
- **Out of scope (not touched here):** rapid-navigation race conditions (stale `setTimeout` renders), and the fact that there are currently no `href="#..."` links. These are separate concerns, not required by this debt.
