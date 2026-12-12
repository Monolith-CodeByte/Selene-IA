/**
 * Landing contact message submission.
 *
 * Validation is pure. Persistence is exercised through injected Firestore
 * dependencies so the submission path is unit-testable without a browser or a
 * live project; production defaults are loaded lazily so importing this module
 * in Node never boots Firebase.
 */

export const CONTACT_COLLECTION = 'contactMessages';

export const CONTACT_MESSAGE_LIMITS = Object.freeze({
    name: 120,
    email: 254,
    subject: 200,
    message: 5000,
});

const FIELD_LABELS = {
    name: 'name',
    email: 'email address',
    subject: 'subject',
    message: 'message',
};

// Kept in sync with the `email.matches()` rule in firestore.rules.
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export class ContactValidationError extends Error {
    constructor(field, message) {
        super(message);
        this.name = 'ContactValidationError';
        this.field = field;
    }
}

/**
 * Trim and validate a contact submission. Returns only the four stored fields,
 * so a caller cannot smuggle extra client-controlled data into the write.
 */
export function normalizeContactValues(input = {}) {
    const values = {
        name: String(input?.name ?? '').trim(),
        email: String(input?.email ?? '').trim(),
        subject: String(input?.subject ?? '').trim(),
        message: String(input?.message ?? '').trim(),
    };

    for (const [field, limit] of Object.entries(CONTACT_MESSAGE_LIMITS)) {
        const value = values[field];

        if (!value) {
            throw new ContactValidationError(
                field,
                `Please enter your ${FIELD_LABELS[field]}.`
            );
        }

        if (value.length > limit) {
            throw new ContactValidationError(
                field,
                `Your ${FIELD_LABELS[field]} must be ${limit} characters or fewer.`
            );
        }
    }

    if (!EMAIL_PATTERN.test(values.email)) {
        throw new ContactValidationError('email', 'Please enter a valid email address.');
    }

    return values;
}

async function loadProductionDeps() {
    const [{ db }, { collection, addDoc, serverTimestamp }] = await Promise.all([
        import('../firebase-config.js'),
        import('firebase/firestore'),
    ]);

    return {
        db,
        collectionFn: collection,
        addDocFn: addDoc,
        serverTimestampFn: serverTimestamp,
    };
}

async function resolveDeps(deps) {
    const injected = deps.db && deps.collectionFn && deps.addDocFn && deps.serverTimestampFn;
    if (injected) {
        return deps;
    }

    return { ...(await loadProductionDeps()), ...deps };
}

/**
 * Persist a contact message. Writes only the four validated fields plus a
 * server timestamp; validation and transport failures are re-thrown so the UI
 * can show an error instead of a fake success.
 */
export async function submitContactMessage(values, deps = {}) {
    const normalized = normalizeContactValues(values);
    const { db, collectionFn, addDocFn, serverTimestampFn } = await resolveDeps(deps);

    const payload = {
        ...normalized,
        createdAt: serverTimestampFn(),
    };

    return addDocFn(collectionFn(db, CONTACT_COLLECTION), payload);
}
