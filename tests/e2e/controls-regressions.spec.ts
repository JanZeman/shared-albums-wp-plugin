import { test, expect, type Locator, type Page } from '@playwright/test';
import { resolve } from 'node:path';

// CSS regressions: load the actual release styles in their enqueue order. Keep
// the markup local so album fetching, cache state and slideshow timers cannot
// mask a CSS failure. Existing viewer/gallery E2E tests cover the JS lifecycle.
const STYLES = ['soft', 'circular', 'outline'] as const;
const TEXT = 'A long sample photo title with enough metadata to fill the available info box '.repeat(5);

type Skin = typeof STYLES[number] | 'classic';
type Viewer = 'inline' | 'fullscreen' | 'lightbox';

async function mountControls(page: Page, skin: Skin, options: {
    width?: number;
    viewer?: Viewer;
    dual?: boolean;
    slideshow?: boolean;
    narrowViewer?: boolean;
} = {}): Promise<Locator> {
    const { width = 400, viewer = 'inline', dual = false, slideshow = false, narrowViewer = false } = options;
    const viewerClasses = viewer === 'fullscreen' ? 'jzsa-is-fullscreen jzsa-pseudo-fullscreen' :
        viewer === 'lightbox' ? 'jzsa-is-fullscreen jzsa-lightbox-active' : '';
    const action = dual ? 'true' : 'false';
    const album = `<div id="controls-regression" class="jzsa-album swiper jzsa-loaded ${viewerClasses} ${slideshow ? 'jzsa-inline-slideshow-controls' : ''}"
        data-mode="slider" data-jzsa-controls-style="${skin}" data-show-navigation="true"
        data-fullscreen-show-navigation="true" data-lightbox-show-navigation="true"
        data-show-link-button="${action}" data-show-download-button="${action}"
        data-fullscreen-show-link-button="${action}" data-fullscreen-show-download-button="${action}"
        data-lightbox-show-link-button="${action}" data-lightbox-show-download-button="${action}"
        data-lightbox-fullscreen="button" data-slideshow="${slideshow ? 'manual' : 'disabled'}"
        data-has-active-bottom-center="false"
        style="width:${width}px;height:300px;--jzsa-lightbox-max-width:${narrowViewer ? 320 : 640}px;--jzsa-lightbox-max-height:420px;--jzsa-new-control-active-border:rgb(255,0,0)">
        <div class="swiper-wrapper"><div class="swiper-slide swiper-slide-active"></div></div>
        <button type="button" class="swiper-button-prev" aria-label="Previous"></button>
        <button type="button" class="swiper-button-next" aria-label="Next"></button>
        <button type="button" class="swiper-button-external-link" aria-label="Open"></button>
        <button type="button" class="swiper-button-download" aria-label="Download"></button>
        <button type="button" class="swiper-button-fullscreen" aria-label="Fullscreen"></button>
        <button type="button" class="swiper-button-play-pause" aria-label="Play/Pause"></button>
        ${viewer === 'lightbox' ? '<button type="button" class="jzsa-lightbox-close" aria-label="Close"></button>' : ''}
        <div class="jzsa-info-stack jzsa-info-stack-top"><div class="jzsa-info-box jzsa-info-top">${TEXT}</div></div>
        <div class="jzsa-info-stack jzsa-info-stack-bottom"><div class="jzsa-info-box jzsa-info-bottom">${TEXT}</div></div>
    </div>`;
    const mosaic = `<div class="jzsa-gallery-wrapper jzsa-mosaic-bottom" data-jzsa-controls-style="${skin}">
        <div class="jzsa-mosaic swiper jzsa-mosaic-has-arrows" style="width:400px;height:60px">
            <button type="button" class="swiper-button-prev jzsa-mosaic-arrow jzsa-mosaic-arrow-prev" aria-label="Previous thumbnail"></button>
        </div></div>`;
    const body = viewer === 'lightbox' ? `<div class="jzsa-lightbox-backdrop jzsa-lightbox-visible" style="display:flex">${album}</div>` : album;
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.setContent(`<!doctype html><html><body>${body}${mosaic}</body></html>`);
    for (const file of ['assets/vendor/swiper/swiper-bundle.min.css', 'assets/css/swiper-style.css', 'assets/css/controls-tokens.css', 'assets/css/controls-styles.css']) {
        await page.addStyleTag({ path: resolve(process.cwd(), file) });
    }
    return page.locator('#controls-regression');
}

async function rect(locator: Locator) {
    return locator.evaluate((element) => {
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
    });
}

async function keyboardFocus(page: Page, control: Locator) {
    await page.keyboard.press('Tab');
    await control.focus();
    await expect(control).toBeFocused();
    await expect.poll(() => control.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
}

for (const skin of STYLES) {
    test.describe(`Controls CSS regressions (${skin})`, () => {
        test('narrow inline slider keeps both info rows readable and below/beside corner controls', async ({ page }) => {
            const album = await mountControls(page, skin, { width: 250, dual: true });
            const top = await rect(album.locator('.jzsa-info-top'));
            const bottom = await rect(album.locator('.jzsa-info-bottom'));
            const download = await rect(album.locator('.swiper-button-download'));
            const fullscreen = await rect(album.locator('.swiper-button-fullscreen'));
            const previous = await rect(album.locator('.swiper-button-prev'));
            const next = await rect(album.locator('.swiper-button-next'));
            expect(download.width).toBeGreaterThan(0);
            expect(top.width).toBeGreaterThanOrEqual(120);
            expect(bottom.width).toBeGreaterThanOrEqual(120);
            expect(top.top).toBeGreaterThanOrEqual(Math.max(download.bottom, fullscreen.bottom) + 4);
            expect(bottom.left).toBeGreaterThanOrEqual(previous.right);
            expect(bottom.right).toBeLessThanOrEqual(next.left);

            // Wide sliders must keep the original first-row placement and not
            // unnecessarily narrow their bottom metadata to the dual-action lane.
            await album.evaluate((el) => { el.style.width = '500px'; });
            const wideTop = await rect(album.locator('.jzsa-info-top'));
            const wideBottom = await rect(album.locator('.jzsa-info-bottom'));
            const wideDownload = await rect(album.locator('.swiper-button-download'));
            expect(wideTop.top).toBeLessThan(wideDownload.bottom);
            expect(wideTop.left).toBeGreaterThanOrEqual(wideDownload.right);
            expect(wideBottom.width).toBeGreaterThan(wideTop.width + 60);
        });

        test('pseudo fullscreen reserves both corner action slots without narrowing bottom metadata', async ({ page }) => {
            const album = await mountControls(page, skin, { viewer: 'fullscreen', dual: true });
            const open = await rect(album.locator('.swiper-button-external-link'));
            const download = await rect(album.locator('.swiper-button-download'));
            const top = await rect(album.locator('.jzsa-info-top'));
            const bottom = await rect(album.locator('.jzsa-info-bottom'));
            expect(open.width).toBeGreaterThan(50);
            expect(download.left - open.right).toBeGreaterThanOrEqual(5);
            expect(top.left - download.right).toBeGreaterThanOrEqual(4);
            expect(bottom.width).toBeGreaterThan(top.width + 60);

            // Inline dual-action settings must not leak into a fullscreen
            // viewer which only enables Download.
            await album.evaluate((el) => { el.dataset.fullscreenShowLinkButton = 'false'; });
            const onlyDownload = await rect(album.locator('.swiper-button-download'));
            const albumRect = await rect(album);
            expect(onlyDownload.left - albumRect.left).toBeCloseTo(10, 0);
        });

        test('lightbox leaves a gap between Close and Fullscreen and clears the metadata', async ({ page }) => {
            const album = await mountControls(page, skin, { viewer: 'lightbox', dual: true });
            const close = album.locator('.jzsa-lightbox-close');
            const closeRect = await rect(close);
            const fullscreen = await rect(album.locator('.swiper-button-fullscreen'));
            const top = await rect(album.locator('.jzsa-info-top'));
            expect(closeRect.width).toBeGreaterThan(50);
            expect(fullscreen.left - closeRect.right).toBeGreaterThanOrEqual(5);
            expect(closeRect.left - top.right).toBeGreaterThanOrEqual(4);
            // The real lightbox JS adds this class when Tab reveals its hidden controls.
            await album.evaluate((el) => el.classList.add('jzsa-lightbox-keyboard'));
            await keyboardFocus(page, close);
            await expect(close).toHaveCSS('outline-style', 'solid');
            await expect(close).toHaveCSS('outline-width', '2px');

            // A width-capped lightbox should use the second row just like a
            // narrow inline slider, rather than reducing the text to a sliver.
            await album.evaluate((el) => { el.style.setProperty('--jzsa-lightbox-max-width', '320px'); });
            const narrowTop = await rect(album.locator('.jzsa-info-top'));
            const narrowClose = await rect(close);
            expect(narrowTop.width).toBeGreaterThanOrEqual(120);
            expect(narrowTop.top).toBeGreaterThanOrEqual(narrowClose.bottom + 4);
        });

        test('keyboard focus and pressed/playing borders survive Classic resets', async ({ page }) => {
            const album = await mountControls(page, skin, { slideshow: true });
            const next = album.locator('.swiper-button-next');
            const play = album.locator('.swiper-button-play-pause');
            await keyboardFocus(page, next);
            await expect(next).toHaveCSS('outline-style', 'solid');
            await expect(next).toHaveCSS('outline-width', '2px');
            await expect(next).not.toHaveCSS('box-shadow', 'none');
            await keyboardFocus(page, play);
            await expect(play).toHaveCSS('outline-width', '2px');
            await expect(play).toHaveCSS('border-top-style', 'solid');
            await expect(play).toHaveCSS('border-top-width', '1px');
            await play.evaluate((el) => el.classList.add('playing'));
            await expect(play).toHaveCSS('border-top-color', 'rgb(255, 0, 0)');
            await next.hover();
            await page.mouse.down();
            try {
                await expect(next).toHaveCSS('border-top-color', 'rgb(255, 0, 0)');
            } finally {
                await page.mouse.up();
            }
            const mosaic = page.locator('.jzsa-mosaic-arrow');
            await keyboardFocus(page, mosaic);
            await expect(mosaic).toHaveCSS('outline-width', '0px');
            await expect(mosaic).toHaveCSS('box-shadow', 'none');
            await expect.poll(() => mosaic.evaluate((el) => getComputedStyle(el, '::before').outlineWidth)).toBe('2px');
        });

        test('effective viewer info color controls blur and border', async ({ page }) => {
            const album = await mountControls(page, skin, { viewer: 'lightbox' });
            const info = album.locator('.jzsa-info-top');
            await album.evaluate((el) => {
                el.dataset.infoBackgroundColor = '#333333';
                el.style.setProperty('--jzsa-info-background-color', 'rgba(0,0,0,0)');
                el.classList.add('jzsa-info-bg-clear');
            });
            await expect(info).toHaveCSS('box-shadow', 'none');
            await expect(info).toHaveCSS('backdrop-filter', 'none');
            await album.evaluate((el) => {
                el.dataset.infoBackgroundColor = 'transparent';
                el.style.setProperty('--jzsa-info-background-color', '#333333');
                el.classList.remove('jzsa-info-bg-clear');
            });
            await expect(info).not.toHaveCSS('box-shadow', 'none');
            await expect(info).not.toHaveCSS('backdrop-filter', 'none');
        });

        test('hundreds of tiles do not each blur the photo behind them', async ({ page }) => {
            const album = await mountControls(page, skin, { viewer: 'lightbox' });
            await album.evaluate((el) => {
                for (const name of ['jzsa-gallery-item', 'swiper-slide']) {
                    const tile = document.createElement('div');
                    tile.className = `${name} test-tile`;
                    tile.innerHTML = '<div class="jzsa-info-box">Title</div>' +
                        '<button class="jzsa-gallery-thumb-fs-btn swiper-button-lightbox"></button>' +
                        '<button class="jzsa-carousel-slide-overlay-btn swiper-button-lightbox"></button>';
                    el.append(tile);
                }
            });
            const filters = await page.locator('.test-tile > *').evaluateAll((elements) =>
                elements.map((element) => getComputedStyle(element).backdropFilter));
            expect(filters).toEqual(Array(6).fill('none'));
            // One album has only a few controls of its own.
            await expect(album.locator('> .jzsa-info-stack-top .jzsa-info-box').first()).not.toHaveCSS('backdrop-filter', 'none');
        });

        test('mosaic keyboard focus reveals the arrow with no mouse hover', async ({ page }) => {
            await mountControls(page, skin);
            const mosaic = page.locator('.jzsa-mosaic-arrow');
            await page.mouse.move(990, 790);
            await expect(mosaic).toHaveCSS('opacity', '0');
            await keyboardFocus(page, mosaic);
            await expect(mosaic).toHaveCSS('opacity', '1');
        });

        test('reduced motion removes inherited icon and mosaic transitions', async ({ page }) => {
            const album = await mountControls(page, skin);
            const next = album.locator('.swiper-button-next');
            const mosaic = page.locator('.jzsa-mosaic-arrow');
            const duration = (locator: Locator, pseudo?: string) => locator.evaluate((el, part) =>
                getComputedStyle(el, part).transitionDuration, pseudo);
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            expect(await duration(next, '::after')).not.toBe('0s');
            expect(await duration(mosaic, '::before')).not.toBe('0s');
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await expect.poll(() => duration(next)).toBe('0s');
            await expect.poll(() => duration(next, '::after')).toBe('0s');
            await expect.poll(() => duration(mosaic, '::before')).toBe('0s');
            await expect.poll(() => duration(mosaic, '::after')).toBe('0s');
        });
    });
}

test('Classic remains outside the new focus, border and narrow-slider layout rules', async ({ page }) => {
    const album = await mountControls(page, 'classic', { width: 250, dual: true });
    const next = album.locator('.swiper-button-next');
    await keyboardFocus(page, next);
    await expect(next).toHaveCSS('outline-style', 'none');
    await expect(next).toHaveCSS('border-top-width', '0px');
    await expect(album).toHaveCSS('container-type', 'normal');
    const top = await rect(album.locator('.jzsa-info-top'));
    const download = await rect(album.locator('.swiper-button-download'));
    expect(top.top).toBeLessThan(download.bottom);
});

test('carousel Lightbox only shows Fullscreen when lightbox-fullscreen enables it', async ({ page }) => {
    for (const skin of ['classic', ...STYLES] as const) {
        const album = await mountControls(page, skin, { viewer: 'lightbox' });
        await album.evaluate((el) => {
            el.dataset.mode = 'carousel';
            el.classList.add('jzsa-carousel-tile-fs-enabled');
            el.removeAttribute('data-lightbox-fullscreen');
        });

        const fullscreen = album.locator(':scope > .swiper-button-fullscreen');
        const close = album.locator(':scope > .jzsa-lightbox-close');
        await expect(fullscreen).toHaveCSS('display', 'none');

        await album.evaluate((el) => { el.dataset.lightboxFullscreen = 'button'; });
        await expect(fullscreen).toHaveCSS('display', 'flex');
        const fullscreenRect = await rect(fullscreen);
        const closeRect = await rect(close);
        expect(
            fullscreenRect.left - closeRect.right,
            `${skin}: Close must sit left of the persistent carousel Fullscreen control`
        ).toBeGreaterThanOrEqual(5);
    }
});
