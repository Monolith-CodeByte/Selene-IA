# PR-11: Persist landing contact form submissions in Firestore

## Description

The landing contact form was a fake success path: `initializeInteractivity()` in `src/landing_comp/router.js` called `preventDefault()`, replaced `#form-container` with a block containing `Message Sent!`, and never read the form, called a service, or handled failure. The four controls in `src/landing_comp/pages.js` had no `name` attributes, so even reading the form would have produced no usable fields, and the project had no contact endpoint or Firestore collection. Every submission from a prospective customer was discarded while the UI claimed success.

This change gives the form a real destination, Firestore `contactMessages` (maintainer-selected), and makes success conditional. A new `src/services/contact.js` trims and validates the four fields, writes only those values plus a server timestamp, and exposes injectable Firestore dependencies for unit testing. Create-only security rules constrain the public anonymous write. The submit handler becomes async: it disables the button, awaits the write, renders `Message Sent!` only after the promise resolves, and on rejection shows a visible error while leaving the entered values intact.

## Changes Made

### Bug fixes

- **`src/landing_comp/router.js`**: the submit handler is now `async`; it reads `FormData`, disables the button with a neutral progress state, awaits `submitContactMessage`, renders `Message Sent!` only inside the resolved `try`, and on rejection restores the button and shows a visible error without replacing the form.
- **`src/landing_comp/pages.js`**: added `name="name"`, `name="email"`, `name="subject"`, and `name="message"` to the four controls, plus a `role="alert"` error region.

### Features

- **`src/services/contact.js`**: new submission service. Exports `CONTACT_MESSAGE_LIMITS` (name 120, email 254, subject 200, message 5000), `ContactValidationError`, `normalizeContactValues`, and `submitContactMessage(values, deps)`. The service writes only `{ name, email, subject, message, createdAt }` to `contactMessages`, uses a server timestamp, loads production Firebase dependencies lazily, and re-throws validation and transport errors.
- **`firestore.rules`**: new create-only `match /contactMessages/{messageId}` requiring the exact key set, string types, non-empty and length-bounded values, a basic email pattern, and `createdAt == request.time`; `read`, `update`, and `delete` are denied. The existing `users` and `chats` rules are unchanged.

### Tests

- **`tests/contact-submit.unit.test.js`**: new unit suite covering trimming, every validation branch, the exact payload and collection, unchanged rejection propagation, and source-level guards that the success copy follows the await and appears exactly once.
- **`tests/firestore.rules.test.js`**: new `contactMessages` emulator suite covering a valid anonymous create, denied read/update/delete, and invalid creates (missing, empty, non-string, over-length, malformed email, client-supplied or missing timestamp, extra field).

### Documentation

- **`src/config/seleneProjectKnowledge.js`** and **`src/config/seleneProjectKnowledge.generated.js`**: the contact form limitation now states that submissions are stored in Firestore and that notification email or CRM delivery is not implemented.
- **`openspec/shared/form-landing-solution.md`**: the plan is marked implemented and archived, and the destination decision is recorded as resolved.
- **`openspec/changes/contact-form-firestore/archive-report.md`**: terminal record with final state, evidence, and follow-ups.

## Impact

- Visitors see `Message Sent!` only after the document is written. A rejected write shows an error and keeps their input, so a submission is never silently discarded.
- New persisted data: `contactMessages` documents contain the four trimmed fields plus a server timestamp. Read, update, and delete are denied to every client; the team reviews submissions in the Firebase console.
- The public create path is anonymous by design and can be spammed within the shape limits. App Check or server-side rate limiting remains a follow-up.
- No changes to authentication, chat, user documents, or the existing `users` and `chats` rules.
- Risk: item 1 (new persisted data), item 2 (anonymous write surface), item 3 (success contract becomes conditional).

## Notes

### Verification

- `npm run test:unit`: 81 pass, 0 fail. Before the implementation the new test failed to import the service (RED); after it passed (GREEN).
- `npm run build`: exit 0; only the pre-existing chunk-size warning above 500 kB.
- `npm run test:rules`: not run in the development environment because no Java runtime is available. The suite is included and should run on a Java-capable machine or in CI.
- The maintainer deployed `firestore.rules` to project `seleneai2-0` and confirmed the form submits successfully. Before deployment, the write was denied by the old rules, which exercised the error path.

### Deployment

- Vite does not apply `firestore.rules`. Deploy them before relying on the form: `firebase deploy --only firestore:rules --project seleneai2-0`.

### Scope boundary

- Notification email, CRM integration, admin review UI, and P4 (dead landing Sign In and Start Free buttons) are out of scope.
- This document contains the PR description only. No commit, push, or PR creation was performed.
