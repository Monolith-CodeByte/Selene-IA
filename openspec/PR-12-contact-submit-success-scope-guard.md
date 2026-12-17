## Description

The landing contact form fix (PR #13 / `contact-form-firestore`) added a source-level guard in `tests/contact-submit.unit.test.js` to ensure the success copy is rendered only after the real submission completes. That guard asserted ordering (`await submitContactMessage` appears before `"Message Sent!"`) and that the success literal exists only once.

This ordering check was not strong enough: it did not require the success render to stay inside the contact handler `try` block. The current implementation in `src/landing_comp/router.js` is correct (the awaited submit and the success render are both inside `try`), but a refactor that moved the success block out of the `try` (into or after the `catch`) would still satisfy `submitIndex < successIndex` and the test would pass. In that case the UI would show "Message Sent!" even when `submitContactMessage` rejects.

This PR hardens the guard so the success copy is pinned to the lexical scope of the `try` block, closing that regression hole without changing runtime behavior.

## Changes Made

- **Tests**
  - `tests/contact-submit.unit.test.js` — Renamed the wiring test to `renders success copy only inside the try, after the awaited submission` and tightened its assertions. The test now locates the contact handler `catch` as the next `} catch (error) {` after `await submitContactMessage`, asserts that the `catch` block exists, and requires `submitIndex < successIndex < catchIndex`. This fails if the success copy moves before the awaited submission, into the `catch`, or after the `catch` (outside the `try`), while the "keeps exactly one success-copy literal..." test remains unchanged.

## Impact

- No runtime or production behavior changes; `src/landing_comp/router.js` and `src/services/contact.js` are untouched.
- The contact-form wiring test now fails closed on a real regression class: a future refactor can no longer surface the success state on a failed submission while still passing this guard.
- Backward compatible: the hardened assertion matches the current, correct handler structure.

## Notes

- Verification: `node --test tests/contact-submit.unit.test.js` (9 pass, 0 fail) and `npm run test:unit` (81 pass, 0 fail) on `hotfix/test-contact-submit-scope`.
- Scope: this PR covers only the test hardening. The other minor follow-ups noted during the contact-form review remain separate (DOM coverage for the error/preserved-values path, the inline error color token, the non-splitting dynamic `firebase/firestore` import, and `label` `for/id` + `aria-describedby` on the contact form).
- Commit and push are intentionally left to the maintainer.
