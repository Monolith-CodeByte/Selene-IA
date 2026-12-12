# Archive Report: contact-form-firestore

**Change**: contact-form-firestore (ODD flow)
**Plan**: `openspec/shared/form-landing-solution.md`
**Archived**: 2026-12-12
**Verdict**: PASS WITH VERIFICATION LIMITS — implemented, unit-tested, built, and confirmed working after rules deployment. The rules emulator suite was not executable in the agent environment.

## Terminal State

| Metric | Final value |
|--------|-------------|
| Destination | Firestore `contactMessages` (maintainer decision) |
| Files changed | 8 implementation files (6 modified, 2 new) plus this archive record |
| Unit tests | 81 pass, 0 fail (RED before implementation: 1 fail) |
| Build | exit 0 |
| Rules emulator suite | Not run — no Java runtime (`Could not spawn java -version`) |
| End-to-end | Failure path observed (permission-denied reached the UI catch); success reported by the maintainer after deploying rules |
| Blockers | 0 |
| Risk items | 1 (new persisted data), 2 (anonymous write surface), 3 (conditional success contract) |

## Final-State Facts

- `src/landing_comp/pages.js` gives all four controls a `name` and adds a `role="alert"` error region.
- `src/services/contact.js` trims and validates name/email/subject/message against limits 120/254/200/5000, throws a typed `ContactValidationError`, and writes only those four fields plus a server timestamp to `contactMessages`. Production Firebase dependencies are loaded lazily so Node unit tests never boot Firebase.
- `firestore.rules` adds a create-only `contactMessages` match: exact key set, string types, non-empty and length-bounded values, a basic email pattern, and `createdAt == request.time`; `read`, `update`, and `delete` are denied. `/users` and `/chats` are unchanged.
- `src/landing_comp/router.js` keeps the clone-and-replace form mechanism, disables the submit button with a neutral progress state, awaits `submitContactMessage`, and renders `Message Sent!` only inside the resolved `try`. The `catch` shows a visible error, restores the button, and leaves the form values in place.
- `tests/contact-submit.unit.test.js` covers trimming, each validation branch, the exact write payload and collection, unchanged rejection propagation, and source-level guards that the success copy follows the await and appears exactly once.
- `tests/firestore.rules.test.js` adds the `contactMessages` emulator suite: valid anonymous create accepted; read/update/delete denied; missing, empty, non-string, over-length, malformed-email, client-timestamp, missing-timestamp, and extra-field creates denied.
- `src/config/seleneProjectKnowledge.js` and the generated mirror now state that submissions are stored in Firestore and that no notification email or CRM delivery exists yet.

## Verification (observed)

- `npm run test:unit`: 81 pass, 0 fail.
- Before the implementation, the same suite reported 1 fail (the new test could not import `src/services/contact.js`). RED then GREEN recorded.
- `npm run build`: exit 0; only the pre-existing chunk-size warning above 500 kB.
- `npm run test:rules`: unavailable in the agent environment because no Java runtime is installed. The suite was written but not executed here.
- The maintainer deployed `firestore.rules` to project `seleneai2-0` and confirmed the form works. Before deployment, the real write returned `FirebaseError: Missing or insufficient permissions`, which is the expected behavior of the old deployed rules and exercised the new error path instead of a fake success.

## Known Warnings and Follow-ups

- Run the rules emulator suite on a Java-capable machine before or after merge: `npm run test:rules`.
- There is no DOM-level behavioral test (no jsdom dependency). Acceptance criteria 4 and 5 are supported by code inspection plus the observed permission-denied failure, not by an automated UI test.
- Anonymous create is a spam vector. The rules constrain shape but not volume; App Check or server-side rate limiting is a follow-up, not part of this change.
- Notification email, CRM integration, admin UI, and moderation are out of scope.
- P4 (dead landing Sign In / Start Free buttons) remains separate deferred debt.

## Spec Sync

No delta spec was created under ODD. `openspec/shared/form-landing-solution.md` remains the plan and was updated in place: its status now records the implementation, the resolved destination, and the historical nature of its line-number baseline.

## Archive Disposition

This change directory holds the terminal record. The plan remains in `openspec/shared/`. No commit, push, PR creation, or merge was performed by the agent; the maintainer handles commit and push. The working tree at archive time contains the eight implementation files listed above, the updated plan document, and this archive record.
