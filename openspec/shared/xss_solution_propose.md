# Stored XSS via chat title — explanation and proposed solution

**Status:** Active (confirmed in current code, read-only review)  
**Area:** Backend origin + Frontend render  
**Related files:** `src/services/history.js`, `src/components/Sidebar.js`, `src/components/ChatArea.js`, `firestore.rules`  
**Date:** 2026-12-24  
**Branch observed:** `main` (`cd1c1d4`)  
**Audience:** Yimmer and the AI agent implementing the fix — this document is a direct instruction reference.

## Source (reported debt)

> - **XSS almacenado vía título del chat** — history.js guarda message.substring(0,30) crudo y Sidebar.js lo inyecta sin escapar. Un `<img onerror=...>` en los primeros 30 caracteres ejecuta código en el navegador de cualquier usuario.
>
>     → Solución: Escapar chat.title (y todo dato de Firestore) al renderizar con escapeHtml/textContent, o validar/sanitizar el título al guardarlo.
>     → Área: Backend origen + Frontend render.

## Plain-language explanation (for any reader)

Think of a chat title as a label that Selene saves in the database and pastes into the sidebar menu.

The problem is **how it pastes that label**: instead of treating it as plain text, it inserts it as if it were HTML. If someone writes `<img src=x onerror=...>` as their first message, that fragment is saved as the chat title. When the sidebar opens, the browser interprets it as an image that fails on purpose and executes the code hidden inside it. Because it is stored in the database, it runs again every time the app is opened — that is why it is called **stored XSS** (stored cross-site scripting).

Two things matter when deciding the fix:

- **It does not spread between users:** chats are private to each account, so the code runs in the browser of the owner of that chat, not in other users' browsers. It is still a real, persistent vulnerability, and the title can also come from the AI (`GeminiService.generateTitle`).
- **Cleaning only when saving is not enough:** Firestore rules allow the owner to write `/chats/{chatId}` directly, bypassing any client-side cleanup.

The real fix is one principle: **render the title as text, never as HTML** (`escapeHtml` or `textContent`). Sanitizing at write time can be added, but the mandatory boundary is the render.

## Evidence (current code)

### 1) Raw title written at creation and on update

- `src/services/history.js:19-49` — `saveMessage()`: when `chatId` is null, creates a chat document with:
  `title: message.substring(0, 30) + "..."` (`:28`). No escaping, no sanitization, no length/type guard on the substring. `<img src=x onerror=alert(1)>` fits inside 30 characters.
- `src/services/history.js:84-93` — `updateChatTitle()` writes `{ title }` raw with `setDoc(..., { merge: true })` (`:89`).
- `src/components/ChatArea.js:132-140` — on a new chat, fetches `GeminiService.generateTitle(text, idToken)` (`:137`) and passes it straight to `ChatHistoryService.updateChatTitle()` (`:138`). A malicious or unexpected AI-generated title is also unescaped.

### 2) Unescaped interpolation in the sidebar render

- `src/components/Sidebar.js:182-232` — `subscribeToChatList()` callback builds one `<button>` per chat and sets `btn.innerHTML` (`:196-206`) containing:
  `<span class="chat-title collapsed-hide">${chat.title}</span>` (`:199`).
  There is no `escapeHtml`, `textContent`, or sanitization on `chat.title`. The `<img>` payload is parsed as a live DOM element inside the span and its `onerror` handler executes.
- `src/components/ChatArea.js:383-390` — `escapeHtml()` **already exists**, but it is a private local helper used only by `formatInline()` (`:376-381`) for message text. It is not exported and `Sidebar.js` does not import it.

### 3) Adjacent unescaped sinks in the same `innerHTML`

- `src/components/Sidebar.js:75-122` — `sidebar.innerHTML` interpolates `${photoURL}` inside `src="..."` (`:101`) and `${email}` in a `<span>` (`:103`) from `user?.photoURL` and `user?.email` (`:12-13`), also without escaping or URL validation.

### 4) Rules do not bound chat fields

- `firestore.rules:53` and `:86-94` — `/users/{uid}/chats/{chatId}` and its `messages` subcollection are owner-isolated (`isOwner(uid)`), with full `read, create, update, delete` allowed and no field-level validation. Line `:86` explicitly states field-level hardening for chat documents is out of scope. A client with the user's session can write any `title` string directly to Firestore, skipping `history.js`.

### 5) No regression tests pin this

- Search of `tests/` for `onerror`, `escapeHtml`, `XSS`, and `chat.title` returns no matches.

**Scope correction to the original report:** the impact is the owning user's browser, not "any user" across accounts, because chats are private (`isOwner(uid)`). Stored XSS is still real and persistent.

## Proposed fix (senior-level, minimal scope)

**Core architectural decision: escape at the output boundary (render), not only at the input.** This closes the vulnerability even for already-stored malicious documents in Firestore, with no data migration. Write-side sanitization is complementary, never the primary barrier.

### 1) Extract one shared, pure escaping helper

- Move `escapeHtml` out of `src/components/ChatArea.js:383-390` into a shared dependency-free module (for example `src/utils/htmlEscape.js`) with no Firebase or DOM imports, so it is unit-testable in plain Node.
- Follow the existing repo pattern of pure policy/decision modules: `src/services/loginFlow.js`, `src/services/profileFields.js`.
- Make both `src/components/Sidebar.js` and `src/components/ChatArea.js` use it (or use `textContent` where a DOM node is created). One implementation, one source of truth.

### 2) Render `chat.title` as text in `Sidebar.js`

- In the `chats.forEach(...)` loop (`src/components/Sidebar.js:190-206`), create the title element with `document.createElement('span')`, set `className = 'chat-title collapsed-hide'`, and assign `titleSpan.textContent = chat.title` before appending it to the row.
- Equivalent alternative if keeping the template: interpolate `escapeHtml(chat.title)` at `:199`. **`textContent` is preferred** — it makes HTML interpretation impossible by construction.
- Keep `chat.id` as `btn.dataset.id` (`:193`), since it is used for `load-chat` and delete callbacks (`:208-228`); do not change the chat selection behavior.

### 3) Close the adjacent sinks in `Sidebar.js`

- Render `email` (`:103`) via `textContent` on a `<span class="user-email">` node created in the DOM.
- Validate `photoURL` (`:101`) as an `http:`/`https:` URL before assigning it to `img.src` via the DOM property; reject other schemes (such as `javascript:`) and quote-breaking characters. Preserve the placeholder fallback.

### 4) Optional defense in depth at the origin

- In `src/services/history.js:28` and `:84-93`, normalize titles before writing: trim, cap length, and strip `<`, `>` and control characters so the stored title is plain text.
- **Do NOT HTML-entity-encode at write time** (`&lt;`): combined with escaping at render, it would display literal `&lt;img...&gt;` to the user.
- Optional rules hardening in `firestore.rules` `match /chats/{chatId}`: require `request.resource.data.title is string && request.resource.data.title.size() <= 120` on create/update. This prevents non-string titles from breaking rendering, but note that rules cannot sanitize text content — step 2 remains mandatory.

### 5) Test-first verification

- Write a **RED test first**: a chat title of `<img src=x onerror=alert(1)>` must not produce an `<img>` element or an `onerror` attribute in the rendered sidebar markup.
- Add unit tests for the shared `escapeHtml` helper covering `&`, `<`, `>`, `"`, `'`, normal text, and empty/null input (plain Node, like `tests/profile-fields.unit.test.js`).
- Add a source-level wiring guard on `src/components/Sidebar.js`, following the established pattern in `tests/login-flow.unit.test.js:88-114` (no DOM runner is installed in this repo): assert that `chat.title` is never interpolated raw into `innerHTML` and that `textContent` or `escapeHtml` is used.
- Run the full suite (`npm run test:unit`, and `npm run test:rules` if available) and confirm `ChatArea.js` message escaping still passes after sharing the helper.

### 6) Manual smoke (after implementation)

1. Start a new chat whose first message is `<img src=x onerror=alert(1)>`; check the sidebar shows the literal text and no alert/DOM `<img>` fires, including after a full reload.
2. Verify normal titles, quotes, `&`, and emoji still display cleanly (no double-escaping such as `&amp;` or `&lt;` shown to the user).
3. Verify profile email and avatar still render correctly.

## Acceptance criteria mapping

- **`<img onerror=...>` no longer executes** → `chat.title` is rendered with `textContent`/`escapeHtml`.
- **Already-stored malicious titles are neutralized** → fix is at render, requires no Firestore data rewrite.
- **Direct Firestore writes cannot bypass the fix** → render boundary is independent of `history.js` and of rules.
- **Existing behavior is not broken** → same chat list structure, `dataset.id`, `load-chat` events, delete buttons, and message formatting.

## Risks and out of scope

- **Risk: item 2 (security — stored XSS with browser code execution).** When this is authorized for implementation, run the change's own focused tests plus an independent verifier and `gentle-ai review assess` with RDD, according to the project's ODD workflow.
- **Out of scope:** auditing every other `innerHTML` sink in the app (for example `src/landing_comp/pages.js` static content, `src/components/AFKMode.js`, `src/components/InputArea.js`). Only the chat-title path and the adjacent `Sidebar.js` profile sinks are covered here; broader escaping is a separate task.
- **Commit/push/PR/merge remain the user's decision.** The agent implementing this must not commit or push unless explicitly asked.
