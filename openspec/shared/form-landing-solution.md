# Landing contact form: real technical debt and execution plan

**Audience:** historical plan. The fix is implemented and archived; see `openspec/changes/contact-form-firestore/archive-report.md`.
**Status:** implemented and archived (2026-12-12). Destination resolved to Firestore `contactMessages`.
**Baseline:** the plan was verified against branch `feat/resolve-config-users`, commits `4652ad3` (P5) and `f297054` (`.env.example`). The implementation later landed on `main` after PR #12. Treat the line numbers below as historical and re-verify them before editing.

---

## 1. Reported debt (verbatim)

> Actualmente, el formulario de contacto de la landing de Selene IA no envía realmente la información introducida por los usuarios.
>
> Cuando una persona completa el formulario y presiona enviar, únicamente aparece el mensaje "Message Sent!", pero los datos no se almacenan ni se envían a ningún servicio.
>
> Esto significa que los posibles clientes que contacten a través de la landing se están perdiendo.
>
> ¿Qué debemos hacer?
>
> Revisar el funcionamiento actual del formulario de contacto.
>
> Conectar el formulario con un backend o servicio que permita recibir y gestionar los mensajes.
>
> Verificar que la información enviada por el usuario llegue correctamente al destino establecido.
>
> Mostrar un mensaje de éxito únicamente cuando el envío se haya realizado correctamente.
>
> Mostrar un mensaje de error si el envío falla.
>
> Criterios de aceptación
>
> El formulario envía realmente la información introducida por el usuario.
>
> Los mensajes recibidos llegan correctamente al destino establecido.
>
> El mensaje "Message Sent!" solo aparece cuando el envío fue exitoso.
>
> El usuario recibe un mensaje de error si el envío falla.
>
> No se pierden silenciosamente los datos enviados desde el formulario.
>
> Notas
>
> El formulario se encuentra actualmente en src/landing_comp/router.js.
>
> Este formulario representa uno de los principales canales de contacto de la landing, por lo que debe considerarse una prioridad antes de publicar la landing en producción.
>
> Área: Backend / Infraestructura.

## 2. Verified evidence

| Path | Baseline lines | Observed fact |
|---|---|---|
| `src/landing_comp/router.js` | 72-75 | `initializeInteractivity()` finds `#contact-form`, clones it and replaces the original to avoid duplicate listeners. Preserve this mechanism. |
| `src/landing_comp/router.js` | 77-92 | The `submit` handler calls `e.preventDefault()`, checks `#form-container`, then replaces its `innerHTML` with a success block containing `Message Sent!`. It never reads `FormData`, never calls a service, has no `async`/`await`, and has no `catch`. |
| `src/landing_comp/pages.js` | 366-389 | `#contact-form` has four controls (name, email, subject, message) and a submit button. None of the inputs/textarea has a `name` attribute, so `new FormData(form)` would currently produce no usable fields. |
| `server/index.js` | 152, 181 | The only POST routes are `/api/gemini/chat` and `/api/gemini/title`. There is no contact endpoint. |
| `firestore.rules` | 51-95 | Only `/users` and `/chats` (with `/messages`) are covered. No contact collection exists; unmatched paths are denied by default (line 97). |
| `firebase.json` | 1-15 | Configures Firestore rules and emulators only. No `functions` or `hosting` section is present in this repo. |
| `src/config/seleneProjectKnowledge.js` | 36 | Already records: *"The contact page form currently shows a success state in the UI but does not send messages to a real backend"*. |
| `src/services/` | directory listing | No contact-related service exists. |
| `package.json` | 13-15 | `npm test` = `test:unit` (`node --test "tests/**/*.unit.test.js"`) + `test:rules` (`node scripts/run-rules-tests.mjs`, Firebase Emulator). |

**Verdict:** the debt is real and unchanged after P5. This is **not** P4: in P4 the landing buttons have no handler at all; here the handler exists but is a fake success stub.

## 3. Root cause, precisely

Three independent gaps, all required for the fix:

1. **No data collection.** The handler never reads the form; the controls have no `name` attributes.
2. **No destination.** No service, no Firestore collection, no API route. Nothing persists or transports the message.
3. **Unconditional success.** The UI renders `Message Sent!` synchronously, so it appears even with the network off, with invalid values, or when any future backend would fail. Failures cannot be observed because there is no failure path.

The data loss is not an intermittent network problem: **discarding every submission is the current designed behavior.** All five acceptance criteria fail, the fifth most severely.

## 4. Decision gate — destination (human decision, do not invent it)

**Resolved:** the maintainer chose the default Firestore `contactMessages` branch on 2026-12-12. The rest of this section is preserved as the original decision rationale.

The user has not yet chosen a destination. Apply this rule before any edit:

- **Default path: Firestore `contactMessages`.** Create-only client writes, validated by security rules. No extra deployed server is required, and Firebase is already configured in the client (`src/firebase-config.js:7-20`). Team reviews submissions in the Firebase console / Firestore. This is the path the plan below specifies in detail.
- **Switch to Express `POST /api/contact` only if a human explicitly confirms that the Gemini proxy is deployed and reachable from the deployed landing.** Reasons: `VITE_API_URL` defaults to `http://localhost:3001` (`src/services/api.js:1`), the repo has no proxy deploy configuration, and the proxy is auth-protected under `/api/gemini` (`server/index.js:53`). In that branch, add the route with `createRateLimiter` from `server/proxyAuth.js`, persist with Firebase Admin (ADC is already initialized there), and keep the same UI contract in §5.
- **If neither condition is confirmed, stop and ask the human before writing code.** Do not silently pick a destination and do not claim approval.

Known tradeoff of the default: public create access on `contactMessages` accepts anonymous submissions, so spam is possible. Mitigation inside this slice is strict field validation plus max lengths in rules; App Check or server-side rate limiting is a follow-up, not part of this plan.

## 5. Acceptance criteria (testable form)

1. Submitting `#contact-form` reads all four values and passes them to a submission service.
2. On success a document exists in the chosen destination with those exact four values plus a server timestamp.
3. `Message Sent!` is rendered **only** after the submission promise resolves successfully.
4. On a rejected submission the exact string `Message Sent!` is never rendered; an error message is shown and the user's entered values remain in the form.
5. No submission is discarded without either a stored document or a visible error.

## 6. Implementation order (deterministic; RED before GREEN)

Do step 1 only after the §4 gate is resolved. Use the injectable-dependency style already used in `src/services/chatFailure.js:1-6,54-60`.

### Step 1 — RED: add tests first

- New `tests/contact-submit.unit.test.js`:
  - `submitContactMessage` calls the injected `addDoc` with the four trimmed fields and a server timestamp, and returns the created document reference/id.
  - It rejects when any field is empty, when `email` does not match a basic email pattern, or when a field exceeds its maximum length; the injected `addDoc` is **not** called in those cases.
  - It propagates a rejection from `addDoc` unchanged, so the UI can show an error.
  - Source-level assertion: `src/landing_comp/router.js` contains no literal `Message Sent!` outside the success branch and does contain `await submitContactMessage` (or the chosen branch's equivalent), guarding against reintroducing the fake success.
- Extend `tests/firestore.rules.test.js` (emulator suite): a valid anonymous `create` on `contactMessages` succeeds; `read`, `update` and `delete` are denied; an invalid `create` (missing field, wrong type, over-length string, malformed email, client-supplied `createdAt`) is denied.
- Run `npm run test:unit` and `npm run test:rules`; both must fail on the missing implementation. Record the RED counts.

### Step 2 — Field names

In `src/landing_comp/pages.js:366-389`, add `name="name"`, `name="email"`, `name="subject"`, `name="message"` to the respective controls. Do not change labels, placeholders, classes or the existing English UI copy.

### Step 3 — Destination service (default Firestore branch)

Create `src/services/contact.js`:

- Export `CONTACT_MESSAGE_LIMITS` (`name: 120`, `email: 254`, `subject: 200`, `message: 5000`).
- Export a normalization/validation helper returning trimmed `{ name, email, subject, message }` or throwing a typed error with a readable message.
- Export `async function submitContactMessage(values, deps = {})`, with `deps` allowing tests to inject `db`, `collectionFn`, `addDocFn` and `serverTimestampFn`. Production defaults come from `db` in `src/firebase-config.js` and `firebase/firestore` (`collection`, `addDoc`, `serverTimestamp`).
- Write only `{ name, email, subject, message, createdAt: serverTimestampFn() }` to collection `contactMessages`. Never write extra client-controlled fields.
- Re-throw validation and transport errors; do not swallow them and do not return a fake success value.

### Step 4 — Firestore rules

In `firestore.rules`, add a sibling match (outside `/users/{uid}`) for `match /contactMessages/{messageId}`:

- `allow create: if` the data `keys().hasOnly(['name','email','subject','message','createdAt'])` and `hasAll(['name','email','subject','message','createdAt'])`, all four are `string` with `.size()` within the limits above, `email.matches()` a basic email regex, and `createdAt == request.time`.
- `allow read, update, delete: if false;`
- Keep the allowlist style of the existing rules. Do not weaken `/users` or `/chats`.

### Step 5 — Wire the UI

In `src/landing_comp/router.js:71-93`:

- Keep the clone-and-replace logic at lines 74-75 exactly as is.
- Make the submit handler `async`. Call `e.preventDefault()`, read `const values = Object.fromEntries(new FormData(newForm).entries())`, and capture `const formContainer = document.getElementById('form-container')`.
- Disable the submit button and show a neutral progress state (for example `Sending…`) before awaiting.
- `await submitContactMessage(values)` (default branch) inside `try`.
- Only inside the successful `try` path, replace `formContainer.innerHTML` with the existing success block containing the exact string `Message Sent!`.
- In `catch`, never render `Message Sent!`. Render a visible error such as `We couldn't send your message. Please try again.`, restore the form with the original values, and re-enable the button. Preserving values is part of the acceptance criteria.
- Export or otherwise expose a narrow pure helper if needed for testing; do not introduce a framework.

### Step 6 — GREEN and full checks

- Re-run `npm run test:unit`, then `npm run test:rules`, then `npm test`. All must exit 0.
- Run `npm run build`; it must exit 0 (pre-existing chunk-size warnings are acceptable).
- Revert nothing to force a pass; any failing test means the implementation is incomplete.

### Step 7 — Honest documentation updates

- Update `src/config/seleneProjectKnowledge.js:36`: replace the statement that the form does not send messages with the verified post-fix behavior, then run `npm run sync:selene-knowledge` if that file is generated from a source (see `package.json:7`).
- If the Express branch was chosen, update `README.md` environment and endpoint documentation accordingly.
- Do not change unrelated files, in particular the pre-existing modified `.atl/.skill-registry.cache.json` and `.atl/skill-registry.md`.

## 7. Verification protocol (required before calling it done)

1. **Automated:** record observed results for `npm run test:unit`, `npm run test:rules`, `npm test` and `npm run build`.
2. **End-to-end success:** submit a message through the running dev server and confirm the document exists in the chosen destination with the exact entered values and a server timestamp. Capture the document id (not its contents) as evidence.
3. **End-to-end failure:** force a failure (deny the rule in the emulator, block the request, or stop the backend) and confirm the error message appears, `Message Sent!` does not appear, the entered values are still present, and no document was stored.
4. **Differential check:** with the pre-change code in a `mktemp -d` scratch copy, confirm the old handler still renders `Message Sent!` without a write; with the new code, confirm the difference is exactly the new success/error contract. Scratch stays outside the worktree.
5. Report every failed, skipped or unavailable check explicitly. Never report success on an unverified step.

## 8. Risks and boundaries

- **Risk: item 1 (new persisted data).** `contactMessages` documents are new user-supplied data; validate and length-limit on both client and rules. Do not migrate or rewrite existing data.
- **Risk: item 2 (anonymous write surface).** Public `create` is required for a logged-out landing visitor. It is a spam vector; rules constrain shape but not volume. App Check or server-side rate limiting is a follow-up, not in this slice.
- **Risk: item 3 (contract).** `Message Sent!` becomes conditional, and a new service export is added. Existing chat/auth/public APIs are unchanged.
- **Static Firebase import in the landing chunk:** importing `src/firebase-config.js` from the landing path may enlarge that bundle. Keep the static import for testability; consider a lazy `import()` only if the measured bundle delta is unacceptable.
- **Spam/abuse and email delivery are out of scope.** No notification email, CRM integration, admin UI or moderation queue is part of this plan.
- **P4 is out of scope.** The dead `Sign In` and `Start Free` landing buttons are separate deferred debt.
- **No deploy is authorized by this document.** Publishing rules, pushing, PR creation and merge remain human decisions.

## 9. Definition of done

The agent may report completion only when: the §4 destination was explicitly resolved; all steps 1-7 ran in order with RED then GREEN evidence; all five acceptance criteria were demonstrated; both end-to-end checks and the automated checks recorded actual results; and every remaining risk or unverified item is stated in the final report. A human decision that is still open is reported as a blocker, never answered by the agent.
