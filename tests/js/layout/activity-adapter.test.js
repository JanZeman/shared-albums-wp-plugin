import { afterEach, describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';
import jQuery from 'jquery';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const require = createRequire(import.meta.url);
const engine = require('../../../assets/js/layout/layout-engine.js');
const { alignActivityToCounter } = loadHelpers(['alignActivityToCounter'], { $: jQuery });
const rect = (x, y, width, height) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height });

function fixture(normalWidth, compactWidth) {
    const host = document.createElement('div');
    const counter = document.createElement('div');
    const pill = document.createElement('div');
    counter.className = 'swiper-pagination';
    pill.className = 'jzsa-activity-container jzsa-activity-at-bottom-left';
    host.append(counter, pill);
    document.body.append(host);
    host.getBoundingClientRect = () => rect(0, 0, 400, 300);
    counter.getBoundingClientRect = () => rect(140, 260, 120, 24);
    pill.getBoundingClientRect = () => rect(10, 250, pill.classList.contains('jzsa-activity-compact') ? compactWidth : normalWidth, 20);
    return { host, counter, pill };
}

afterEach(() => { delete window.JZSALayoutEngine; document.body.innerHTML = ''; });

describe('activity DOM adapter', () => {
    test.each([
        [100, 50, false, '18px'],
        [130, 50, true, '18px'],
        [130, 130, false, '46px'],
    ])('applies the engine result for normal %i and compact %i', (normal, compact, isCompact, bottom) => {
        window.JZSALayoutEngine = engine;
        const { pill } = fixture(normal, compact);
        alignActivityToCounter(pill);
        expect(pill.classList.contains('jzsa-activity-compact')).toBe(isCompact);
        expect(pill.style.bottom).toBe(bottom);
    });

    test('does not use a counter from a different album', () => {
        window.JZSALayoutEngine = engine;
        const first = fixture(130, 50);
        const second = fixture(100, 50);
        first.counter.remove();
        alignActivityToCounter(first.pill);
        expect(first.pill.style.bottom).toBe('');
        alignActivityToCounter(second.pill);
        expect(second.pill.style.bottom).toBe('18px');
    });

    test('leaves placement to CSS while video is playing', () => {
        window.JZSALayoutEngine = engine;
        const { host, pill } = fixture(130, 50);
        host.classList.add('jzsa-video-playing');
        alignActivityToCounter(pill);
        expect(pill.style.bottom).toBe('');
        expect(pill.classList.contains('jzsa-activity-compact')).toBe(false);
    });
});
