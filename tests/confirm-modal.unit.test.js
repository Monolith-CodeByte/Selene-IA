/**
 * Source-level guards for the delete-chat confirmation modal wiring.
 *
 * There is no DOM runner installed in this repo, so the open/close class
 * contract and the sidebar item markup are asserted against source text,
 * matching the repo's existing unit test style.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const modalSource = readFileSync(join(repoRoot, 'src/components/ConfirmModal.js'), 'utf8');
const sidebarSource = readFileSync(join(repoRoot, 'src/components/Sidebar.js'), 'utf8');
const mainSource = readFileSync(join(repoRoot, 'src/main.js'), 'utf8');
const modalCssSource = readFileSync(join(repoRoot, 'src/styles/confirm-modal.css'), 'utf8');

describe('ConfirmModal open/close contract', () => {
    const openStart = modalSource.indexOf('open(onConfirm) {');
    const openEnd = modalSource.indexOf('\n    close() {');
    const openMethod = modalSource.slice(openStart, openEnd);
    const closeMethod = modalSource.slice(openEnd);

    test('open uses the shared .modal-overlay open state and clears hidden/closing', () => {
        assert.ok(openStart !== -1, 'ConfirmModal must define open(onConfirm)');
        assert.ok(
            openMethod.includes("classList.remove('hidden', 'closing')"),
            'open must clear hidden and closing before showing the overlay'
        );
        assert.ok(
            openMethod.includes("classList.add('open')"),
            'open must add the .open class that makes .modal-overlay visible and interactive'
        );
        assert.ok(
            !openMethod.includes("classList.add('fade-in')"),
            'open must not rely on .fade-in, which does not restore visibility or pointer-events'
        );
    });

    test('close removes open and restores hidden', () => {
        assert.ok(closeMethod.includes("classList.remove('open')"), 'close must remove .open');
        assert.ok(closeMethod.includes("classList.add('hidden')"), 'close must restore .hidden');
        assert.ok(!closeMethod.includes('fade-in'), 'close must not depend on .fade-in');
    });

    test('confirm button still delegates to onConfirm', () => {
        assert.ok(openMethod.includes('if (this.onConfirm) this.onConfirm()'), 'confirm button must invoke onConfirm');
    });
});

describe('Sidebar chat item markup', () => {
    test('chat item is a div role=button so the delete button is not nested in a button', () => {
        assert.ok(
            sidebarSource.includes("const btn = document.createElement('div');") &&
            sidebarSource.includes("btn.setAttribute('role', 'button');") &&
            sidebarSource.includes("btn.setAttribute('tabindex', '0');"),
            'outer chat item must be a focusable div with role=button'
        );
        assert.ok(
            sidebarSource.includes('<button class="delete-chat-btn" type="button"'),
            'delete control must be a real nested button with explicit type'
        );
        assert.ok(
            sidebarSource.includes("btn.addEventListener('keydown'"),
            'outer div must support keyboard activation'
        );
        assert.ok(
            sidebarSource.includes("e.stopPropagation()"),
            'delete button must stop propagation so chat loading does not fire'
        );
    });
});

describe('ConfirmModal stylesheet', () => {
    test('main.js imports confirm-modal.css so the warning dialog is styled', () => {
        assert.ok(
            mainSource.includes("import './styles/confirm-modal.css';"),
            'src/main.js must import the confirmation modal stylesheet'
        );
        assert.ok(
            modalCssSource.includes('.confirm-window') && modalCssSource.includes('.btn-danger'),
            'confirm-modal.css must define the dialog and action button styles'
        );
    });
});
