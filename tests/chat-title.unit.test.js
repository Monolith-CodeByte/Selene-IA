/**
 * Unit tests for fallback chat title generation.
 *
 * The title rule is a pure helper, so it is exercised directly. Its consumers
 * (Firestore write and Gemini failure fallback) are asserted via source guards,
 * matching the repo's existing test style.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHAT_TITLE_MAX_CHARS, buildFallbackTitle } from '../src/services/chatTitle.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const historySource = readFileSync(join(repoRoot, 'src/services/history.js'), 'utf8');
const geminiSource = readFileSync(join(repoRoot, 'src/services/gemini.js'), 'utf8');

describe('buildFallbackTitle', () => {
    test('does not append ellipsis to messages shorter than the limit', () => {
        assert.equal(CHAT_TITLE_MAX_CHARS, 30);
        assert.equal(buildFallbackTitle('Hola'), 'Hola');
        assert.equal(buildFallbackTitle('Hola mundo'), 'Hola mundo');
    });

    test('does not append ellipsis when the message is exactly at the limit', () => {
        const exact = 'a'.repeat(30);
        assert.equal(buildFallbackTitle(exact), exact);
    });

    test('truncates and appends ellipsis only when the message exceeds the limit', () => {
        const long = 'a'.repeat(40);
        assert.equal(buildFallbackTitle(long), `${'a'.repeat(30)}...`);
    });

    test('trims whitespace and handles empty or nullish input without throwing', () => {
        assert.equal(buildFallbackTitle('   Hola   '), 'Hola');
        assert.equal(buildFallbackTitle(''), '');
        assert.equal(buildFallbackTitle('   '), '');
        assert.equal(buildFallbackTitle(null), '');
        assert.equal(buildFallbackTitle(undefined), '');
    });

    test('does not split astral Unicode characters at the cut boundary', () => {
        const message = `${'😀'.repeat(30)}extra`;
        const title = buildFallbackTitle(message);
        assert.equal(title, `${'😀'.repeat(30)}...`);
    });
});

describe('fallback title consumers', () => {
    test('history.js uses buildFallbackTitle for provisional chat titles', () => {
        assert.ok(
            historySource.includes('title: buildFallbackTitle(message)'),
            'new chat title must come from the shared fallback helper'
        );
        assert.ok(
            !historySource.includes('message.substring(0, 30) + "..."'),
            'unconditional ellipsis in history.js must be removed'
        );
    });

    test('gemini.js uses buildFallbackTitle for the title generation failure fallback', () => {
        assert.ok(
            geminiSource.includes('return buildFallbackTitle(message);'),
            'title generation failure fallback must use the shared helper'
        );
        assert.ok(
            !geminiSource.includes("message.substring(0, 20) + '...'"),
            'unconditional ellipsis in gemini.js must be removed'
        );
    });
});
