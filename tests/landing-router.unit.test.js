/**
 * Unit tests for landing router navigation resilience.
 *
 * getHashId is a pure helper, so it is exercised directly. The render and style
 * paths are browser-only and have no DOM runner installed here, so their wiring
 * is asserted against source text, matching the repo's existing test style.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getHashId } from '../src/landing_comp/router.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const routerSource = readFileSync(join(repoRoot, 'src/landing_comp/router.js'), 'utf8');

describe('getHashId', () => {
    test('returns the literal id for a normal hash', () => {
        assert.equal(getHashId('#advertising'), 'advertising');
        assert.equal(getHashId('#contact-form'), 'contact-form');
    });

    test('decodes a percent-encoded id', () => {
        assert.equal(getHashId('#section%202'), 'section 2');
        assert.equal(getHashId('#caf%C3%A9'), 'café');
    });

    test('preserves characters that are special in CSS selectors', () => {
        assert.equal(getHashId('#a:b.c[d]'), 'a:b.c[d]');
        assert.equal(getHashId('#foo/bar'), 'foo/bar');
    });

    test('returns null for empty, bare, and malformed hashes without throwing', () => {
        assert.equal(getHashId(''), null);
        assert.equal(getHashId('#'), null);
        assert.equal(getHashId('#%E0%A4%A'), null);
        assert.equal(getHashId('#%%%'), null);
    });
});

describe('landing router navigation resilience (source-level; no DOM runner installed)', () => {
    test('ensureLandingStyles catches import failures and only marks success inside try', () => {
        const start = routerSource.indexOf('async ensureLandingStyles()');
        const end = routerSource.indexOf('\n    handleClick(e) {');
        const method = routerSource.slice(start, end);

        const tryIndex = method.indexOf('try {');
        const catchIndex = method.indexOf('} catch');
        const loadedIndex = method.indexOf('this.landingStylesLoaded = true;');

        assert.ok(tryIndex !== -1, 'style import must run inside try');
        assert.ok(catchIndex !== -1, 'style import must have a catch so navigation never rejects');
        assert.ok(method.includes('Failed to load landing styles'), 'catch must log a clear error');
        assert.ok(
            loadedIndex > tryIndex && loadedIndex < catchIndex,
            'loaded flag must be set only on success so the next navigation can retry'
        );
    });

    test('hash scrolling no longer feeds the raw hash to querySelector', () => {
        assert.ok(
            !routerSource.includes('document.querySelector(window.location.hash)'),
            'raw hash must never be used as a CSS selector'
        );
        assert.ok(routerSource.includes('document.getElementById(id)'), 'target must be resolved as a literal id');
        assert.ok(routerSource.includes('this.scrollToHash(window.location.hash)'), 'scroll step must be delegated to scrollToHash');
    });

    test('render always runs after the style load and is guarded', () => {
        const start = routerSource.indexOf('async handleRoute()');
        const end = routerSource.indexOf('initializeInteractivity() {');
        const method = routerSource.slice(start, end);

        const awaitIndex = method.indexOf('await this.ensureLandingStyles();');
        const renderIndex = method.indexOf('app.innerHTML = route();');

        assert.ok(awaitIndex !== -1, 'handleRoute must await ensureLandingStyles');
        assert.ok(renderIndex !== -1, 'handleRoute must render the route');
        assert.ok(renderIndex > awaitIndex, 'render must stay in the path after the style load');
        assert.ok(
            !/\breturn\b/.test(method.slice(awaitIndex, renderIndex)),
            'nothing between style load and render may abort the render path'
        );
        assert.ok(method.includes('app.classList.remove(\'hidden\')'), 'render must reveal #app');

        const callback = method.slice(method.indexOf('setTimeout(() => {'));
        assert.ok(callback.includes('try {') && callback.includes('} catch'), 'render callback must contain a safety net');
        assert.ok(callback.includes('app.style.opacity = \'1\''), 'safety net must restore opacity');
    });
});
