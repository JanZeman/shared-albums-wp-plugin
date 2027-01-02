import { afterEach, describe, expect, test, vi } from 'vitest';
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
    test('hides the slideshow progress bar only while it runs into a button', () => {
        const host = document.createElement('div');
        host.className = 'jzsa-album';
        const close = document.createElement('button');
        close.className = 'jzsa-lightbox-close';
        const progress = document.createElement('div');
        progress.className = 'swiper-slideshow-progress';
        host.append(close, progress);
        document.body.append(host);
        setRect(close, { x: 94, y: 0, width: 55, height: 55 });
        setRect(progress, { x: 90, y: 20, width: 39, height: 3 });

        const restore = adapter.hideCollidingProgress(host);
        expect(progress.style.getPropertyValue('visibility')).toBe('hidden');
        restore();
        expect(progress.style.getPropertyValue('visibility')).toBe('');

        setRect(progress, { x: 40, y: 140, width: 39, height: 3 });
        expect(adapter.hideCollidingProgress(host)).toBeNull();
        expect(progress.style.getPropertyValue('visibility')).toBe('');
    });

    test('shares the gallery warning with its viewer without either clearing the other', () => {
        const gallery = document.createElement('div');
        gallery.className = 'jzsa-album';
        gallery.id = 'jzsa-gallery-7';
        const viewer = document.createElement('div');
        viewer.className = 'jzsa-album';
        viewer.id = 'jzsa-gallery-7-slideshow';
        const warning = document.createElement('div');
        warning.id = 'jzsa-layout-warning-jzsa-gallery-7';
        warning.hidden = true;
        document.body.append(gallery, viewer, warning);
        const tiles = document.createElement('div');
        const mosaic = document.createElement('div');

        adapter.setExternalDegradation(viewer, mosaic, true);
        expect(warning.hidden).toBe(false);
        adapter.setExternalDegradation(gallery, tiles, true);
        adapter.setExternalDegradation(viewer, mosaic, false);
        expect(warning.hidden).toBe(false);
        adapter.setExternalDegradation(gallery, tiles, false);
        expect(warning.hidden).toBe(true);
    });

    test('prefers a top-row ellipsis for long information beside a corner action', () => {
        const { host, primary, secondary, title } = fixture();
        secondary.remove();
        setRect(host, { x: 0, y: 0, width: 264, height: 198 });
        primary.style.cssText = 'position:absolute;top:4px;right:10px;width:36px;height:36px';
        setRect(primary, { x: 218, y: 4, width: 36, height: 36 });
        title.style.cssText = 'position:absolute;top:4px;width:200px;height:24px;white-space:nowrap';
        setRect(title, { x: 32, y: 4, width: 200, height: 24 });
        Object.defineProperty(title, 'scrollWidth', { configurable: true, get: () => 400 });
        setRect(host.querySelector('.jzsa-info-stack-top'), { x: 0, y: 0, width: 264, height: 198 });

        const plan = adapter.plan(host, engine);
        const titlePlacement = plan.placements.find(({ id }) => id === 'info.title');

        // One line is vertically centered with the 36px action beside it.
        expect(titlePlacement).toMatchObject({ overflow: 'ellipsis', rect: { y: 10, height: 24 } });
        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(title.style.getPropertyValue('text-overflow')).toBe('ellipsis');
        expect(title.style.getPropertyValue('padding-left')).toBe('4px');
        expect(title.style.getPropertyValue('padding-right')).toBe('4px');
        expect(title.style.getPropertyValue('top')).toBe('10px');
        restore();
    });

    test('moves a narrow carousel tile title under the compact action, centered', () => {
        const { host: album } = fixture();
        album.replaceChildren();
        album.setAttribute('data-mode', 'carousel');
        const tile = document.createElement('div');
        tile.className = 'swiper-slide';
        const stack = document.createElement('div');
        stack.className = 'jzsa-info-stack-top';
        const title = document.createElement('div');
        title.className = 'jzsa-info-box jzsa-info-top';
        title.setAttribute('data-jzsa-layout-role', 'info.title');
        title.textContent = 'A very long photo filename';
        title.style.cssText = 'position:absolute;top:4px;width:100px;height:24px;font-size:12px;padding:4px 12px;white-space:nowrap';
        const action = document.createElement('button');
        action.className = 'jzsa-carousel-slide-overlay-btn';
        action.style.cssText = 'position:absolute;top:4px;right:10px;width:36px;height:36px';
        stack.append(title);
        tile.append(stack, action);
        album.append(tile);
        setRect(tile, { x: 0, y: 0, width: 132, height: 300 });
        setRect(stack, { x: 0, y: 0, width: 132, height: 300 });
        setRect(title, { x: 16, y: 4, width: 100, height: 24 });
        setRect(action, { x: 86, y: 4, width: 36, height: 36 });
        Object.defineProperty(title, 'scrollWidth', { configurable: true, get: () => 400 });

        const plan = adapter.plan(tile, engine);
        const titlePlacement = plan.placements.find(({ id }) => id === 'info.title');
        const actionPlacement = plan.placements.find(({ id }) => id === 'action-0');

        // No room is left in the middle of the button row, so the line goes under it.
        expect(titlePlacement.overflow).toBe('ellipsis');
        expect(titlePlacement.rect.x + titlePlacement.rect.width / 2).toBe(66);
        expect(actionPlacement.rect.width).toBe(36);
        expect(titlePlacement.rect.y).toBeGreaterThanOrEqual(actionPlacement.rect.y + actionPlacement.rect.height);
    });

    test('a single-line text keeps the fraction of a pixel the whole-pixel sizes leave out', () => {
        const { host, title } = fixture();
        setRect(host, { x: 0, y: 0, width: 400, height: 300 });
        setRect(title, { x: 10, y: 10, width: 150, height: 24 });
        const atAllowedWidth = title.getBoundingClientRect;
        title.getBoundingClientRect = () => title.style.width === 'max-content' ?
            { x: 0, y: 0, width: 200.4, height: 24 } : atAllowedWidth();
        Object.defineProperty(title, 'scrollWidth', { configurable: true, get: () => 200 });
        Object.defineProperty(title, 'clientWidth', { configurable: true, get: () => 150 });

        const item = adapter.snapshot(host).items.find(({ id }) => id === 'info.title');

        // A width of 200 would already end in "...".
        expect(item.measurement.width).toBe(200.4);
    });

    test('assigns unique layout IDs to pagination and photo bottom information', () => {
        const { host } = fixture();
        const bottomStack = document.createElement('div');
        bottomStack.className = 'jzsa-info-stack-bottom';
        const bottomInfo = document.createElement('div');
        bottomInfo.className = 'jzsa-info-box';
        bottomInfo.setAttribute('data-jzsa-layout-role', 'info.bottom');
        bottomInfo.textContent = 'Photo caption';
        bottomStack.append(bottomInfo);
        const pagination = document.createElement('div');
        pagination.className = 'swiper-pagination';
        pagination.textContent = '1 / 8';
        host.append(bottomStack, pagination);
        setRect(bottomStack, { x: 0, y: 40, width: 70, height: 24 });
        setRect(bottomInfo, { x: 5, y: 40, width: 60, height: 24 });
        setRect(pagination, { x: 20, y: 40, width: 30, height: 18 });

        const ids = adapter.snapshot(host).items.map(({ id }) => id);

        expect(ids).toContain('info.pagination');
        expect(ids).toContain('info.bottom');
        expect(new Set(ids).size).toBe(ids.length);
    });

    test('does not show the administrator notice when a layout suppresses nothing', () => {
        const { host } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const restore = adapter.apply(host, { status: 'ok', placements: [], hidden: [] });

        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(true);
        restore();
    });

    test('keeps a structural degradation warning independent from control layout restores', () => {
        const { host } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const mosaicSurface = document.createElement('div');

        adapter.setExternalDegradation(host, mosaicSurface, true);
        expect(warning.hidden).toBe(false);

        const restore = adapter.apply(host, { status: 'ok', placements: [], hidden: [] });
        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(false);
        restore();
        expect(warning.hidden).toBe(false);

        adapter.setExternalDegradation(host, mosaicSurface, false);
        expect(warning.hidden).toBe(true);
    });

    test('separates overlapping corner action hit targets in fullscreen', () => {
        const { host, primary, secondary, title } = fixture();
        host.setAttribute('data-mode', 'carousel');
        host.classList.add('jzsa-is-fullscreen');
        host.setAttribute('data-jzsa-controls-style', 'classic');
        host.querySelector('.jzsa-info-stack-top').remove();
        title.remove();
        primary.className = 'swiper-button-external-link';
        primary.style.cssText = 'position:absolute;top:0;left:0;width:55px;height:53px';
        secondary.style.cssText = 'position:absolute;top:0;left:44px;width:55px;height:53px';
        setRect(host, { x: 0, y: 0, width: 320, height: 568 });
        setRect(primary, { x: 0, y: 0, width: 55, height: 53 });
        setRect(secondary, { x: 44, y: 0, width: 55, height: 53 });

        const result = adapter.plan(host, engine, true);
        const open = result.placements.find(({ id }) => id === 'action-0').rect;
        const download = result.placements.find(({ id }) => id === 'action-1').rect;

        expect(open.x + open.width).toBeLessThanOrEqual(download.x);
        const restore = adapter.apply(host, result);
        expect(restore).toBeTypeOf('function');
        expect(parseFloat(secondary.style.left)).toBeGreaterThan(parseFloat(primary.style.left) + 55);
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

    test('measuring text adds nothing to the page and leaves the text box as it was', () => {
        const { host, title } = fixture();
        const before = title.getAttribute('style');
        const markup = document.body.innerHTML;
        const append = Node.prototype.appendChild;
        const appended = [];
        Node.prototype.appendChild = function (node) { appended.push(node); return append.call(this, node); };
        try {
            adapter.plan(host, engine);
        } finally {
            Node.prototype.appendChild = append;
        }
        expect(appended).toEqual([]);
        expect(title.getAttribute('style')).toBe(before);
        expect(document.body.innerHTML).toBe(markup);
    });

    test('a theme that animates every button does not animate the way to the planned place', () => {
        const { host, primary, secondary } = fixture();
        primary.style.setProperty('transition-property', 'all');
        primary.style.setProperty('transition-duration', '0.3s');
        secondary.style.setProperty('transition-property', 'opacity');
        secondary.style.setProperty('transition-duration', '0.3s');
        const frames = [];
        const originalRequest = window.requestAnimationFrame;
        window.requestAnimationFrame = (callback) => frames.push(callback);
        const controller = adapter.createController(host, engine);
        frames.forEach((callback) => callback());
        window.requestAnimationFrame = originalRequest;

        expect(primary.style.getPropertyValue('transition-property')).not.toMatch(/all|left|width|opacity/);
        expect(secondary.style.getPropertyValue('transition-property')).toBe('opacity');
        controller.dispose();
    });

    test('a plan the CSS of the site keeps from being applied leaves the controls visible', () => {
        const { host, primary } = fixture();
        setRect(host, { x: 0, y: 0, width: 400, height: 300 });
        const box = { x: 20, y: 10, left: 20, top: 10, right: 140, bottom: 54, width: 120, height: 44 };
        primary.getBoundingClientRect = () => ({ ...box, x: box.x + (primary.style.width === '44px' ? 0 : 5) });

        const frames = [];
        const originalRequest = window.requestAnimationFrame;
        window.requestAnimationFrame = (callback) => frames.push(callback);
        const controller = adapter.createController(host, engine);
        frames.forEach((callback) => callback());
        window.requestAnimationFrame = originalRequest;

        expect(getComputedStyle(primary).display).not.toBe('none');
        expect(primary.getAttribute('aria-hidden')).toBeNull();
        expect(document.getElementById('jzsa-layout-warning-' + host.id).hidden).toBe(true);
        controller.dispose();
    });

    test('shrinks controls and ellipsizes information in small zones before reducing its font', () => {
        const { host, primary, secondary, title } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const before = [primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }));
        const plan = adapter.plan(host, engine);
        expect(plan).toMatchObject({ status: 'ok', profile: { profile: 'small' }, sizePolicy: { controlSize: 28, glyphSize: 14, fontSize: 11 } });
        expect(plan.placements.find(({ id }) => id === 'action-0').rect.width).toBe(28);
        expect(plan.applyFontSize).toBe(false);
        expect(plan.placements.find(({ id }) => id === 'info.title').overflow).toBe('ellipsis');

        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(warning.hidden).toBe(false);
        expect(getComputedStyle(primary).display).not.toBe('none');
        expect(primary.style.getPropertyValue('--jzsa-layout-control-glyph')).toBe('14px');
        expect(title.style.getPropertyValue('text-overflow')).toBe('ellipsis');
        expect(title.style.getPropertyValue('font-size')).toBe('');

        restore();
        expect(warning.hidden).toBe(true);
        expect([primary, secondary, title].map((element) => ({
            style: element.getAttribute('style'), aria: element.getAttribute('aria-hidden'), tabIndex: element.getAttribute('tabindex')
        }))).toEqual(before);
    });

    test('keeps a 24px hit target with a 12px glyph at the micro boundary and warns for resizing alone', () => {
        const { host, primary, secondary, title } = fixture();
        secondary.remove();
        title.remove();
        setRect(host, { x: 0, y: 0, width: 30, height: 30 });
        setRect(primary, { x: 0, y: 0, width: 44, height: 44 });
        const warning = document.getElementById('jzsa-layout-warning-' + host.id);
        const plan = adapter.plan(host, engine);

        expect(plan).toMatchObject({ status: 'ok', profile: { profile: 'micro' }, sizePolicy: { controlSize: 24, glyphSize: 12 } });
        expect(plan.placements.find(({ id }) => id === 'action-0').rect).toMatchObject({ width: 24, height: 24 });
        const restore = adapter.apply(host, plan);
        expect(restore).toBeTypeOf('function');
        expect(primary.style.width).toBe('24px');
        expect(primary.style.getPropertyValue('--jzsa-layout-control-glyph')).toBe('12px');
        expect(warning.hidden).toBe(false);
        restore();
        expect(primary.getAttribute('style')).toContain('width: 44px');
        expect(warning.hidden).toBe(true);
    });

    test('uses image-only below the 24px minimum', () => {
        const { host } = fixture();
        setRect(host, { x: 0, y: 0, width: 20, height: 20 });
        const plan = adapter.plan(host, engine);
        expect(plan.profile).toMatchObject({ profile: 'image-only', maxControls: 0 });
        expect(plan.hidden).toContain('action-0');
    });

    test('does not scale Classic controls', () => {
        const { host } = fixture();
        host.setAttribute('data-jzsa-controls-style', 'classic');
        const plan = adapter.plan(host, engine);
        expect(plan.sizePolicy).toBeUndefined();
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

    test('keeps a focused control and hides the other one rather than moving it out of its row', () => {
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

    test('applies PDL to Classic when its layout does not fit', () => {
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

    test('plans a fitting Classic layout by the same rules as the other styles', () => {
        const { host, primary, secondary, title } = fixture();
        host.setAttribute('data-jzsa-controls-style', 'classic');
        setRect(host, { x: 0, y: 0, width: 320, height: 180 });
        setRect(primary, { x: 10, y: 10, width: 44, height: 44 });
        setRect(secondary, { x: 64, y: 10, width: 44, height: 44 });
        setRect(title, { x: 10, y: 100, width: 150, height: 24 });

        const plan = adapter.plan(host, engine);
        expect(plan).toMatchObject({ status: 'ok', hidden: [] });
        expect(plan.placements.find(({ id }) => id === 'info.title')).toBeDefined();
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

    test('says what is hidden in the language of the site', () => {
        const { host, title } = fixture();
        title.textContent = 'Only $& 5';
        const warning = document.getElementById('jzsa-layout-warning-gallery-test');
        warning.append(document.createElement('p'));
        warning.setAttribute('data-jzsa-texts', JSON.stringify({ affected: 'Betroffen: %s.', hidden: 'Ausgeblendet: %s',
            text: 'Text', download: 'Download-Schaltfläche', mosaic: 'Mosaik' }));

        adapter.apply(host, { status: 'ok', placements: [], hidden: ['action-1', 'info.title'], degraded: [] });
        expect(warning.textContent).toBe('Betroffen: Ausgeblendet: Download-Schaltfläche; Ausgeblendet: Text "Only $& 5".');

        const mosaic = document.createElement('div');
        adapter.setExternalDegradation(host, mosaic, true);
        expect(warning.textContent).toContain('Ausgeblendet: Mosaik');
    });

    test('falls back to English when the notice has no usable texts', () => {
        const { host } = fixture();
        const warning = document.getElementById('jzsa-layout-warning-gallery-test');
        warning.append(document.createElement('p'));
        warning.setAttribute('data-jzsa-texts', 'not json');

        adapter.apply(host, { status: 'ok', placements: [], hidden: ['action-0'], degraded: ['reduce-font-size'] });
        expect(warning.textContent).toBe('Affected: Hidden: fullscreen button; Reduced: text size.');
    });

    test('pins the fullscreen button only while it is the way out of fullscreen', () => {
        const { host } = fixture();
        expect(host.querySelectorAll('.swiper-button-fullscreen')).toHaveLength(1);
        const pinned = () => adapter.snapshot(host, true).items
            .filter((item) => item.kind === 'control' && item.pinned).length;

        expect(pinned()).toBe(0);
        host.classList.add('jzsa-pseudo-fullscreen');
        expect(pinned()).toBe(1);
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

    test('keeps album navigation clear of gallery tile actions', () => {
        const host = document.createElement('div');
        host.className = 'jzsa-album';
        host.id = 'gallery-tile-test';
        host.setAttribute('data-mode', 'gallery');
        const previous = document.createElement('button');
        previous.className = 'swiper-button-prev';
        const wrapper = document.createElement('div');
        wrapper.className = 'jzsa-gallery-shell';
        const tile = document.createElement('div');
        tile.className = 'jzsa-gallery-item';
        const action = document.createElement('button');
        action.className = 'jzsa-gallery-thumb-fs-btn swiper-button-lightbox';
        tile.append(action);
        host.append(tile);
        wrapper.append(host, previous);
        document.body.append(wrapper);
        setRect(host, { x: 24, y: 186, width: 342, height: 171 });
        setRect(previous, { x: 32, y: 168, width: 44, height: 44 });
        setRect(tile, { x: 24, y: 186, width: 110, height: 171 });
        setRect(action, { x: 33, y: 194, width: 44, height: 44 });

        const input = adapter.snapshot(tile);
        expect(input.obstacles).toContainEqual({ x: 32, y: 168, width: 44, height: 44 });
        expect(input.items).toHaveLength(1);
    });

    test('keeps shell-level slideshow controls clear of carousel tile content', () => {
        const wrapper = document.createElement('div');
        wrapper.className = 'jzsa-gallery-shell';
        const host = document.createElement('div');
        host.className = 'jzsa-album';
        host.setAttribute('data-mode', 'carousel');
        const tile = document.createElement('div');
        tile.className = 'swiper-slide';
        const info = document.createElement('div');
        info.className = 'jzsa-info-box jzsa-info-top-secondary';
        info.setAttribute('data-jzsa-layout-role', 'info.top.secondary');
        info.textContent = 'Photo details';
        tile.append(info);
        const playPause = document.createElement('button');
        playPause.className = 'swiper-button-play-pause';
        const progress = document.createElement('div');
        progress.className = 'swiper-slideshow-progress';
        wrapper.append(host, playPause, progress);
        host.append(tile);
        document.body.append(wrapper);
        setRect(host, { x: 0, y: 0, width: 220, height: 140 });
        setRect(tile, { x: 0, y: 0, width: 110, height: 140 });
        setRect(info, { x: 20, y: 20, width: 70, height: 24 });
        setRect(playPause, { x: 0, y: 60, width: 44, height: 44 });
        setRect(progress, { x: 0, y: 100, width: 110, height: 3 });

        const input = adapter.snapshot(tile);
        expect(input.obstacles).toContainEqual({ x: 0, y: 60, width: 44, height: 44 });
        expect(input.obstacles).toContainEqual({ x: 0, y: 100, width: 110, height: 3 });
    });

    test('observes controls and info boxes so viewer visibility changes trigger a fresh layout', async () => {
        const { host, primary, secondary, title } = fixture();
        const observed = [];
        const frames = [];
        const previousResizeObserver = window.ResizeObserver;
        const previousRequestAnimationFrame = window.requestAnimationFrame;
        const previousCancelAnimationFrame = window.cancelAnimationFrame;
        window.ResizeObserver = class {
            constructor(callback) { this.callback = callback; }
            observe(element) { observed.push(element); }
            disconnect() {}
        };
        window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
        window.cancelAnimationFrame = () => {};

        const controller = adapter.createController(host, engine, true);
        try {
            frames.shift()();
            expect(observed).toEqual(expect.arrayContaining([host, primary, secondary, title]));
            host.dispatchEvent(new Event('pointerenter'));
            expect(frames).toHaveLength(1);
        } finally {
            controller.dispose();
            if (previousResizeObserver) window.ResizeObserver = previousResizeObserver;
            else delete window.ResizeObserver;
            window.requestAnimationFrame = previousRequestAnimationFrame;
            window.cancelAnimationFrame = previousCancelAnimationFrame;
        }
    });

    test('each host that leaves the page is given its own moment to come back', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const [stays, leaves] = [fixture().host, fixture().host];
        // A controller asks for one frame at a time.
        const waiting = [];
        const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => waiting.push(callback));
        const controllers = [stays, leaves].map((host) => adapter.createController(host, engine, true));
        /** A disposed controller no longer asks for frames. */
        const alive = (host) => {
            waiting.splice(0).forEach((callback) => callback());
            frames.mockClear();
            host.dispatchEvent(new Event('pointerenter'));
            return frames.mock.calls.length > 0;
        };
        const settle = () => new Promise((resolve) => { queueMicrotask(() => queueMicrotask(resolve)); });
        try {
            leaves.remove();
            await settle();
            vi.advanceTimersByTime(900);
            stays.remove();
            await settle();
            vi.advanceTimersByTime(100);
            vi.advanceTimersByTime(800);
            document.body.append(stays);
            await settle();
            vi.advanceTimersByTime(5000);
            expect([alive(stays), alive(leaves)]).toEqual([true, false]);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            controllers.forEach((controller) => controller.dispose());
            frames.mockRestore();
            vi.useRealTimers();
        }
    });

    test('replans after touch reveal changes control visibility', () => {
        const { host } = fixture();
        const frames = [];
        const previousRequestAnimationFrame = window.requestAnimationFrame;
        const previousCancelAnimationFrame = window.cancelAnimationFrame;
        window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
        window.cancelAnimationFrame = () => {};

        const controller = adapter.createController(host, engine, true);
        try {
            frames.shift()();
            host.dispatchEvent(new Event('pointerup', { bubbles: true }));
            expect(frames).toHaveLength(1);
            frames.shift()();

            host.dispatchEvent(new Event('touchend', { bubbles: true }));
            expect(frames).toHaveLength(1);
        } finally {
            controller.dispose();
            window.requestAnimationFrame = previousRequestAnimationFrame;
            window.cancelAnimationFrame = previousCancelAnimationFrame;
        }
    });

    test('a row that takes too long continues in the next frames, and looks for shared arrows once per frame', () => {
        const gallery = document.createElement('div');
        gallery.className = 'jzsa-gallery-wrapper';
        const album = document.createElement('div');
        album.className = 'jzsa-album';
        album.id = 'large-gallery';
        album.setAttribute('data-mode', 'gallery');
        for (let index = 0; index < 5; index++) {
            const tile = document.createElement('div');
            tile.className = 'jzsa-gallery-item';
            const action = document.createElement('button');
            action.className = 'jzsa-gallery-thumb-fs-btn swiper-button-lightbox';
            tile.append(action);
            album.append(tile);
            setRect(tile, { x: index * 200, y: 0, width: 190, height: 190 });
            setRect(action, { x: index * 200 + 10, y: 10, width: 44, height: 44 });
        }
        gallery.append(album);
        document.body.append(gallery);
        const tiles = Array.from(album.children);
        const frames = [];
        const planned = [];
        let searches = 0;
        let now = 0;
        const query = gallery.querySelectorAll;
        gallery.querySelectorAll = function (selector) { searches++; return query.call(gallery, selector); };
        const slowEngine = { ...engine, computeProgressiveLayout: (input) => { now += 4; planned.push(input); return engine.computeProgressiveLayout(input); } };
        const previous = [window.requestAnimationFrame, window.IntersectionObserver];
        let intersect;
        window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
        window.IntersectionObserver = class {
            constructor(callback) { intersect = callback; }
            observe() {}
            unobserve() {}
            disconnect() {}
        };
        const clock = vi.spyOn(window.performance, 'now').mockImplementation(() => now);

        const controller = adapter.createTileController(album, slowEngine, '.jzsa-gallery-item');
        try {
            while (frames.length) frames.shift()();
            planned.length = 0;
            intersect(tiles.map((target) => ({ target, isIntersecting: true })));
            const perFrame = [];
            while (frames.length && perFrame.length < 10) {
                const before = planned.length;
                searches = 0;
                frames.shift()();
                perFrame.push([planned.length - before, searches]);
            }
            expect(perFrame).toEqual([[2, 1], [2, 1], [1, 1]]);
        } finally {
            controller.dispose();
            clock.mockRestore();
            [window.requestAnimationFrame, window.IntersectionObserver] = previous;
        }
    });
});
