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
    host.id = 'gallery-test';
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
    const warning = document.createElement('div');
    warning.id = 'jzsa-layout-warning-' + host.id;
    warning.className = 'jzsa-layout-degradation-warning';
    warning.hidden = true;
    document.body.append(warning);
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
    test('does not show the administrator notice when a layout suppresses nothing', () => {
        const { host } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const restore = adapter.apply(host, { status: 'ok', placements: [], hidden: [] });

        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(true);
        restore();
    });

    test('uses the warned image-only profile instead of returning a failed plan to overlapping CSS', () => {
        const { host } = fixture();
        const failedEngine = {
            computeLayout: engine.computeLayout,
            classifySurface: engine.classifySurface,
            computeProgressiveLayout: () => ({ status: 'unfit', reason: 'search-limit',
                profile: { profile: 'compact' }, placements: [], hidden: [] })
        };
        const plan = adapter.plan(host, failedEngine);
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);

        expect(plan).toMatchObject({ status: 'ok', reason: 'safe-image-only-fallback',
            hidden: ['action-0', 'action-1', 'info.title'] });
        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(false);
        expect(getComputedStyle(host.querySelector('.swiper-button-fullscreen')).display).toBe('none');
        restore();
    });

    test('applies the essential profile, warns administrators and restores authored state', () => {
        const { host, primary, secondary, title } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const before = [primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }));
        const plan = adapter.plan(host, engine);
        expect(plan).toMatchObject({ status: 'ok', profile: { profile: 'essential' }, hidden: ['info.title', 'action-1'] });
        expect(plan.placements.find(({ id }) => id === 'action-0').rect.width).toBe(44);

        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(false);
        expect(getComputedStyle(primary).display).not.toBe('none');
        expect(getComputedStyle(secondary).display).toBe('none');
        expect(secondary.getAttribute('aria-hidden')).toBe('true');
        expect(secondary.getAttribute('tabindex')).toBe('-1');
        expect(getComputedStyle(title).display).toBe('none');
        expect(title.getAttribute('aria-hidden')).toBe('true');

        restore();
        expect(warning.hidden).toBe(true);
        expect([primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }))).toEqual(before);
    });

    test('keeps the album warning visible until every degraded carousel tile is restored', () => {
        const { host } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const tiles = [0, 1].map(() => {
            const tile = document.createElement('div');
            tile.className = 'swiper-slide';
            const action = document.createElement('button');
            action.className = 'jzsa-gallery-thumb-download-btn';
            action.style.cssText = 'position:absolute;top:10px;right:10px;width:32px;height:32px';
            tile.append(action);
            host.append(tile);
            setRect(tile, { x: 0, y: 0, width: 70, height: 70 });
            setRect(action, { x: 16, y: 10, width: 32, height: 32 });
            return tile;
        });
        const result = { status: 'ok', placements: [], hidden: ['action-0'] };
        const restores = tiles.map((tile) => adapter.apply(tile, result));

        expect(warning.hidden).toBe(false);
        restores[0]();
        expect(warning.hidden).toBe(false);
        restores[1]();
        expect(warning.hidden).toBe(true);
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

    test('applies PDL to Classic only when its authored layout does not fit', () => {
        const { host, primary, secondary } = fixture();
        host.setAttribute('data-jzsa-controls-style', 'classic');

        const plan = adapter.plan(host, engine);
        expect(plan).toMatchObject({ status: 'ok', profile: { profile: 'essential' }, hidden: ['info.title', 'action-1'] });
        expect(plan.placements.find(({ id }) => id === 'action-0').rect.width).toBe(44);
        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(getComputedStyle(secondary).display).toBe('none');
        expect(getComputedStyle(primary).display).not.toBe('none');
        restore();
    });

    test('pins the lightbox close control so degradation never removes the exit action', () => {
        const { host } = fixture();
        host.classList.add('jzsa-lightbox-active');
        const close = document.createElement('button');
        close.className = 'jzsa-lightbox-close';
        close.style.cssText = 'position:absolute;top:10px;right:10px;width:44px;height:44px';
        host.append(close);
        setRect(close, { x: 16, y: 10, width: 44, height: 44 });

        const input = adapter.snapshot(host, true);
        const closeItem = input.items.find(({ id }) => id === 'action-2');
        expect(closeItem).toMatchObject({ pinned: true, priority: 110 });
    });

    test('keeps layout planning active around visible video player controls', () => {
        const { host } = fixture();
        host.setAttribute('data-mode', 'carousel');
        const tile = document.createElement('div');
        tile.className = 'swiper-slide';
        const player = document.createElement('div');
        player.className = 'plyr';
        const controls = document.createElement('div');
        controls.className = 'plyr__controls';
        controls.style.cssText = 'position:absolute;left:0;top:40px;width:70px;height:30px';
        player.append(controls);
        tile.append(player);
        host.append(tile);
        setRect(tile, { x: 0, y: 0, width: 70, height: 70 });
        setRect(controls, { x: 0, y: 40, width: 70, height: 30 });

        const input = adapter.snapshot(tile);
        expect(input).not.toBeNull();
        expect(input.obstacles).toContainEqual({ x: 0, y: 40, width: 70, height: 30 });
    });
});
