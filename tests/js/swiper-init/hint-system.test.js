import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import jQuery from 'jquery';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// The navigation hint ("Click / tap / swipe ...") is shown once per browser. It must
// leave after about 5 s, or about 1 s after the visitor already did a browse gesture.

describe('navigation hint timing', () => {
    let showHints;

    beforeEach(() => {
        vi.useFakeTimers();
        // Newer Node has a localStorage of its own that hides the one of jsdom and does
        // not work without a file behind it, so the test brings its own.
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (key) => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
        });
        document.body.innerHTML = '<div id="g1"></div>';
        const { createHintSystem } = loadHelpers(['createHintSystem'], {
            $: jQuery,
            jzsaDebug: () => {},
        });
        showHints = createHintSystem('g1', 'jzsa-test-hints', ['Line 1', 'Line 2']);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const hint = () => document.querySelector('#g1 .jzsa-hint');

    test('is gone about 5 s after it appears', () => {
        showHints();
        vi.advanceTimersByTime(200);
        expect(hint().classList.contains('jzsa-hint-visible')).toBe(true);
        vi.advanceTimersByTime(4200);
        expect(hint().classList.contains('jzsa-hint-visible')).toBe(true);
        vi.advanceTimersByTime(600);
        expect(hint()).toBeNull();
    });

    test('a swipe or click on the viewer hides it within 1 s', () => {
        showHints();
        vi.advanceTimersByTime(1000);
        document.getElementById('g1').dispatchEvent(new Event('pointerup', { bubbles: true }));
        vi.advanceTimersByTime(499);
        expect(hint().classList.contains('jzsa-hint-visible')).toBe(true);
        vi.advanceTimersByTime(1);
        expect(hint().classList.contains('jzsa-hint-visible')).toBe(false);
        vi.advanceTimersByTime(500);
        expect(hint()).toBeNull();
    });

    test('an arrow key hides it within 1 s, other keys do not', () => {
        showHints();
        vi.advanceTimersByTime(1000);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
        vi.advanceTimersByTime(1000);
        expect(hint().classList.contains('jzsa-hint-visible')).toBe(true);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        vi.advanceTimersByTime(1000);
        expect(hint()).toBeNull();
    });

    test('is shown only once per browser', () => {
        showHints();
        vi.advanceTimersByTime(6000);
        showHints();
        expect(hint()).toBeNull();
    });
});
