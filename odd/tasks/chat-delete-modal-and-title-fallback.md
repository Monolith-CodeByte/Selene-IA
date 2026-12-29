# Chat deletion confirm modal + title fallback ellipsis

Objective: fix the broken delete-chat confirmation modal and ensure fallback chat titles only append `...` when actually truncated. Branch: `fix/chat-delete-modal-and-title-fallback` (from `main`). Delivery strategy: `ask-on-risk`. Test runner: `npm run test:unit` + `npm run test:rules`.

## Specs

### S1 — Fallback chat titles must not append `...` without truncation

Verbatim debt report:

> Actualmente, history.js agrega automáticamente "..." al final de algunos títulos, incluso cuando el mensaje original tiene menos de 30 caracteres. Esto hace que ciertos títulos aparezcan con información innecesaria.
>
> ¿Qué debemos hacer?
>
> Revisar cómo history.js genera los títulos.
>
> Evitar que se agregue "..." cuando el mensaje tenga menos de 30 caracteres.
>
> Mantener "..." únicamente cuando el título realmente haya sido recortado.
>
> Criterios de aceptación
>
>
> Los mensajes de menos de 30 caracteres no terminan en "...".
>
> Los mensajes que superen el límite establecido pueden mostrar "..." cuando sean recortados.
>
> Los títulos existentes continúan funcionando correctamente.
>
> No se generan errores en el historial.
> Notas
> Área: Infraestructura.
> Archivo relacionado: history.js.

Scope and acceptance criteria:
- Add pure helper `buildFallbackTitle(message)` in `src/services/chatTitle.js` with `CHAT_TITLE_MAX_CHARS = 30`; trims input, uses `Array.from` (code points), returns trimmed text unchanged when length `<= 30`, and returns first 30 chars + `...` only when truncated.
- Use the helper in both unconditional-ellipsis call sites: `src/services/history.js:28` (provisional title, limit 30) and `src/services/gemini.js:86` (fallback when `/api/gemini/title` fails, previously limit 20).
- No Firestore migration or edits to existing stored titles.
- Check: `tests/chat-title.unit.test.js` (pure helper + source-level guards), `npm run test:unit`, `npm run test:rules`, browser smoke creating short and long chats with `/api/gemini/title` both working and blocked.

### S2 — Delete-chat icon must open the confirmation modal and delete the chat

Verbatim bug report:

> en la interfaz al ya haber iniciado sesion e intentar eliminar un chat con el icono de eliminar no ocurre nada, no esta eliminando, se que es un cambio que no forma parte de la deuda pero al ser un comportamiento que aparentemente el sistema a contraido debido a varios cambios que hemos hecho pues vale la pena solucionarlo.

Scope and acceptance criteria:
- Root cause: `src/components/ConfirmModal.js` toggles `hidden` / `fade-in`, but shared `.modal-overlay` (`src/styles/settings.css:2-25`) is hidden by default (`opacity: 0; visibility: hidden; pointer-events: none`) and only becomes interactive with `.open`. `.fade-in` (`src/styles/privacy-policy.css:101-113`) animates only `opacity`/`transform`. Regression introduced by `e7f8b1e`.
- Align `ConfirmModal.open()` to `classList.remove('hidden', 'closing')` + `classList.add('open')`, and `close()` to `classList.remove('open')` + `classList.add('hidden')`; drop the `fade-in` dependency. Keep `#confirm-delete` rebinding and `this.onConfirm` call.
- Fix invalid nested button in `src/components/Sidebar.js:192-205`: outer `.chat-item` becomes `<div class="chat-item" role="button" tabindex="0">` with click and Enter/Space keydown dispatching `load-chat`; inner `.delete-chat-btn` remains a real `<button type="button">` with `stopPropagation()`.
- Check: `tests/confirm-modal.unit.test.js` (source-level guards), `npm run test:unit`, `npm run test:rules`, browser smoke (Cancel closes without delete; Eliminar removes chat from "Recientes"; mobile viewport).

## Tasks

- T1 | S2 | inline | done | RED 1/4 pass → GREEN 5/5 pass (includes stylesheet import guard); `npm run test:unit` 100/100, `npm run test:rules` 41/41 (`Risk: none`)
- T2 | S1 | inline | done | RED (missing `chatTitle.js` export) → GREEN 7/7 pass; `npm run test:unit` 99/99, `npm run test:rules` 41/41, `npm run build` exit 0 (`Risk: none`)

## Log

L1 (2026-12-29): "Excelente propuesta, crea una rama que herede de main y con un titulo que respete convencion profesional. He implementa la propuesta tal cual utilizando ODD."

- Branch `fix/chat-delete-modal-and-title-fallback` created from `main` (`0406ebc`).
- Standing user constraint from prior sessions: never commit, push, create PR, or merge unless explicitly asked; work-unit commits left to the maintainer.
- Existing unrelated working-tree changes preserved untouched: `.atl/.skill-registry.cache.json`, `.atl/skill-registry.md`, `public/Selene-AI.png`, `public/Selene-AI.png:Zone.Identifier`.
- Order: T1 (user-visible delete regression) then T2 (title debt), matching the accepted senior proposal.
- 2026-12-29: T1 implemented — `ConfirmModal` now uses `open`/`hidden` instead of `fade-in`; `Sidebar` chat item is a focusable `div[role=button]` with keyboard activation and a real inner `<button type="button">`. `tests/confirm-modal.unit.test.js` source guards RED → GREEN.
- 2026-12-29: T2 implemented — `src/services/chatTitle.js` (`CHAT_TITLE_MAX_CHARS = 30`, `buildFallbackTitle`) wired into `history.js` and `gemini.js`; `tests/chat-title.unit.test.js` RED → GREEN.
- 2026-12-29: Verification — `npm run test:unit` 99/99 pass, `npm run test:rules` 41/41 pass, `npm run build` exit 0 (only pre-existing chunk-over-500-kB warning). `src/config/seleneProjectKnowledge.generated.js` regenerated by prebuild to include `src/services/chatTitle.js`.
- 2026-12-29: Follow-up to S2 — restored `import './styles/confirm-modal.css';` in `src/main.js` (removed by `fd8c0ac`), so the delete warning dialog and its buttons are styled. `tests/confirm-modal.unit.test.js` guard RED → GREEN; built CSS now includes `.confirm-window`, `.confirm-icon-area`, `.btn-cancel`, `.btn-danger`.
- 2026-12-29: Verification — `npm run test:unit` 100/100 pass, `npm run test:rules` 41/41 pass, `npm run build` exit 0 (only pre-existing chunk-over-500-kB warning).
- 2026-12-29: PR description drafted at `openspec/PR-14-chat-delete-modal-and-title-fallback.md` using `skills/pr-creator/SKILL.md`.
- 2026-12-29: Pending — maintainer-owned commit, push, and PR creation. No commit/push/PR performed by the assistant.
