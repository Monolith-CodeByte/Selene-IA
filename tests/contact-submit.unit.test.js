/**
 * Unit tests for contact message submission.
 *
 * Plain Node, no DOM and no Firebase: persistence is exercised through injected
 * Firestore dependencies so the real submission path can be asserted without a
 * browser or a live project.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    CONTACT_MESSAGE_LIMITS,
    ContactValidationError,
    normalizeContactValues,
    submitContactMessage,
} from '../src/services/contact.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_TIMESTAMP = { __serverTimestamp: true };

function validValues() {
    return {
        name: '  Ada Lovelace  ',
        email: '  ada@example.com  ',
        subject: '  Partnership  ',
        message: '  I would like to know more.  ',
    };
}

function fakeDeps() {
    const calls = [];
    const ref = { id: 'contact-doc-1' };

    return {
        calls,
        ref,
        deps: {
            db: { name: 'fake-db' },
            collectionFn: (db, name) => ({ db, name }),
            addDocFn: async (collectionRef, payload) => {
                calls.push({ collectionRef, payload });
                return ref;
            },
            serverTimestampFn: () => SERVER_TIMESTAMP,
        },
    };
}

describe('normalizeContactValues', () => {
    test('trims the four fields and returns only them', () => {
        assert.deepEqual(normalizeContactValues(validValues()), {
            name: 'Ada Lovelace',
            email: 'ada@example.com',
            subject: 'Partnership',
            message: 'I would like to know more.',
        });
    });

    test('rejects a missing or whitespace-only field with a typed error', () => {
        for (const field of ['name', 'email', 'subject', 'message']) {
            const values = { ...validValues(), [field]: '   ' };

            assert.throws(
                () => normalizeContactValues(values),
                (error) => {
                    assert.ok(error instanceof ContactValidationError);
                    assert.equal(error.field, field);
                    assert.ok(error.message.length > 0);
                    return true;
                },
                `expected ${field} to be rejected`
            );
        }
    });

    test('rejects a malformed email', () => {
        assert.throws(
            () => normalizeContactValues({ ...validValues(), email: 'not-an-email' }),
            (error) => error instanceof ContactValidationError && error.field === 'email'
        );
    });

    test('rejects a field over its maximum length', () => {
        for (const [field, limit] of Object.entries(CONTACT_MESSAGE_LIMITS)) {
            const tooLong = field === 'email'
                ? `${'a'.repeat(limit)}@example.com`
                : 'a'.repeat(limit + 1);
            const values = { ...validValues(), [field]: tooLong };

            assert.throws(
                () => normalizeContactValues(values),
                (error) => error instanceof ContactValidationError && error.field === field,
                `expected ${field} over ${limit} to be rejected`
            );
        }
    });
});

describe('submitContactMessage', () => {
    test('writes the four trimmed values plus a server timestamp to contactMessages', async () => {
        const { calls, ref, deps } = fakeDeps();

        const result = await submitContactMessage(validValues(), deps);

        assert.equal(result, ref);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].collectionRef.db, deps.db);
        assert.equal(calls[0].collectionRef.name, 'contactMessages');
        assert.deepEqual(calls[0].payload, {
            name: 'Ada Lovelace',
            email: 'ada@example.com',
            subject: 'Partnership',
            message: 'I would like to know more.',
            createdAt: SERVER_TIMESTAMP,
        });
    });

    test('never calls addDoc when validation fails', async () => {
        const { calls, deps } = fakeDeps();

        await assert.rejects(
            submitContactMessage({ ...validValues(), email: 'nope' }, deps),
            (error) => error instanceof ContactValidationError
        );

        assert.equal(calls.length, 0);
    });

    test('propagates an addDoc rejection unchanged', async () => {
        const failure = new Error('permission denied');
        const { deps } = fakeDeps();
        deps.addDocFn = async () => {
            throw failure;
        };

        await assert.rejects(
            submitContactMessage(validValues(), deps),
            (error) => error === failure
        );
    });
});

describe('landing contact form wiring', () => {
    const routerSource = readFileSync(join(repoRoot, 'src/landing_comp/router.js'), 'utf8');

    test('renders success copy only inside the try, after the awaited submission', () => {
        const submitIndex = routerSource.indexOf('await submitContactMessage');
        const successIndex = routerSource.indexOf('Message Sent!');
        const catchIndex = routerSource.indexOf('} catch (error) {', submitIndex);

        assert.ok(submitIndex !== -1, 'router must await submitContactMessage');
        assert.ok(successIndex !== -1, 'router must keep the Message Sent! success copy');
        assert.ok(catchIndex !== -1, 'contact handler must keep its catch block');

        assert.ok(
            submitIndex < successIndex,
            'success copy must come after the awaited submission, never before it'
        );
        assert.ok(
            successIndex < catchIndex,
            'success copy must stay inside the try block; moving it into/after catch would show success on failure'
        );
    });

    test('keeps exactly one success-copy literal so it cannot leak into the error path', () => {
        const occurrences = routerSource.match(/Message Sent!/g) ?? [];
        assert.equal(occurrences.length, 1);
    });
});
