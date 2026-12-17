import { afterEach, describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../../../assets/js/layout/layout-engine.js');
const adapter = require('../../../assets/js/layout/inline-adapter.js');

function setRect(element, initial) {
    element.getBoundingClientRect = () => {
        if (element.style.position === 'absolute' && element.style.left && element.style.width && element.style.height) {
            const x = parseFloat(element.style.left);
            const y = parseFloat(element.style.top);
            const width = parseFloat(element.style.width);
            const height = parseFloat(element.style.height);
            return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height };
        }
        const { x, y, width, height } = initial;
        return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height };
    };
    Object.defineProperty(element, 'offsetWidth', { configurable: true, get: () => initial.width });
    Object.defineProperty(element, 'offsetHeight', { configurable: true, get: () => initial.height });
    Object.defineProperty(element, 'clientLeft', { configurable: true, get: () => 0 });
    Object.defineProperty(element, 'clientTop', { configurable: true, get: () => 0 });
}

function fixture() {
    const host = document.createElement('div');
    host.className = 'jzsa-album';
    host.setAttribute('data-mode', 'slider');
    host.setAttribute('data-jzsa-controls-style', 'outline');
    const primary = document.createElement('button');
    primary.className = 'swiper-button-fullscreen';
    primary.setAttribute('aria-label', 'Open fullscreen');
    primary.style.cssText = 'position:absolute;top:10px;right:10px;width:44px;height:44px';
    const secondary = document.createElement('button');
    secondary.className = 'swiper-button-download';
    secondary.setAttribute('aria-label', 'Download');
    secondary.style.cssText = primary.style.cssText;
    const stack = document.createElement('div');
    stack.className = 'jzsa-info-stack-top';
    const title = document.createElement('div');
    title.className = 'jzsa-info-box';
    title.setAttribute('data-jzsa-layout-role', 'info.title');
    title.textContent = 'Album title';
    title.style.cssText = 'position:absolute;top:10px;width:150px;height:24px;white-space:nowrap';
    stack.append(title);
    host.append(primary, secondary, stack);
    document.body.append(host);
    setRect(host, { x: 0, y: 0, width: 70, height: 70 });
    setRect(primary, { x: 16, y: 10, width: 44, height: 44 });
    setRect(secondary, { x: 16, y: 10, width: 44, height: 44 });
    setRect(stack, { x: 0, y: 0, width: 70, height: 70 });
    setRect(title, { x: 10, y: 10, width: 150, height: 24 });
    return { host, primary, secondary, title };
}

afterEach(() => { document.body.innerHTML = ''; });

describe('inline progressive layout adapter', () => {
    test('applies the essential profile and restores styles, ARIA and keyboard state', () => {
        const { host, primary, secondary, title } = fixture();
        const before = [primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }));
        const plan = adapter.plan(host, engine);
        expect(plan).toMatchObject({ status: 'ok', profile: { profile: 'essential' }, hidden: ['info.title', 'action-1'] });

        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(getComputedStyle(primary).display).not.toBe('none');
        expect(getComputedStyle(secondary).display).toBe('none');
        expect(secondary.getAttribute('aria-hidden')).toBe('true');
        expect(secondary.getAttribute('tabindex')).toBe('-1');
        expect(getComputedStyle(title).display).toBe('none');
        expect(title.getAttribute('aria-hidden')).toBe('true');

        restore();
        expect([primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }))).toEqual(before);
    });

    test('keeps a focused secondary control available rather than hiding it', () => {
        const { host, primary, secondary } = fixture();
        secondary.focus();
        const plan = adapter.plan(host, engine);
        expect(plan.hidden).not.toContain('action-1');
        expect(plan.placements.some(({ id }) => id === 'action-1')).toBe(true);
        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(document.activeElement).toBe(secondary);
        expect(getComputedStyle(secondary).display).not.toBe('none');
        expect(getComputedStyle(primary).display).toBe('none');
        restore();
    });
});
