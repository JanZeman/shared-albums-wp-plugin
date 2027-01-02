import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { gotoFixture } from './support/navigation';

// A viewer slide whose smaller version is already loaded shows it at once and swaps in the
// full photo when that arrives; the "Loading full-resolution photo..." screen is only for a
// slide with nothing to show yet. Full photos are held back here, so every check runs while
// the full photo is still on its way (slow network) or after it failed.
//
// Fixture (lightbox-fixture):
//   #0  slider  lightbox-toggle="click"        fullscreen-toggle="disabled"
//   #2  slider  lightbox-toggle="button-only"  fullscreen-toggle="button-only"  (dual)
//   #3  gallery lightbox-toggle="button-only"  fullscreen-toggle="disabled"
const FIXTURE_URL = '/?pagename=lightbox-fixture';
const FULL_PHOTO = /=w1920-h1440$/;
const PREVIEW_PHOTO = /=w800-h600$/;
const SLIDER_FULLSCREEN_BUTTON = '.swiper-button-fullscreen:not(.jzsa-gallery-thumb-fs-btn)';
const SLIDER_LIGHTBOX_BUTTON = '.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)';

type Gate = { mode: 'pass' | 'hold' | 'fail'; held: Route[] };

// Full photos are held (or failed) from page load on, so no preload can sneak them in.
async function controlFullPhotos(page: Page, mode: Gate['mode']): Promise<Gate> {
    const gate: Gate = { mode, held: [] };
    await page.route(FULL_PHOTO, async (route) => {
        if (gate.mode === 'hold') {
            gate.held.push(route);
        } else if (gate.mode === 'fail') {
            await route.abort();
        } else {
            await route.continue();
        }
    });
    return gate;
}

async function releaseHeld(gate: Gate, matching?: string): Promise<void> {
    const keep: Route[] = [];
    for (const route of gate.held) {
        if (!matching || route.request().url() === matching) {
            await route.continue().catch(() => {});
        } else {
            keep.push(route);
        }
    }
    gate.held = keep;
}

async function topAlbum(page: Page, index: number): Promise<Locator> {
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(index);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    // The lightbox moves the album into its backdrop, which shifts nth(); pin it by id.
    return page.locator('#' + (await album.getAttribute('id')));
}

async function openSliderLightbox(page: Page, album: Locator): Promise<void> {
    await album.locator('.swiper-slide.swiper-slide-active').click();
    await expect(page.locator('.jzsa-lightbox-backdrop')).toBeVisible();
    await expect(album).toHaveClass(/jzsa-is-fullscreen/);
}

// State of the active slide image of an open viewer element.
async function activeImage(viewer: Locator) {
    return viewer.evaluate((el: any) => {
        const swiper = el.swiper;
        const img = swiper.slides[swiper.activeIndex].querySelector('img.jzsa-progressive-image');
        return {
            // Progressive sliders prepend slides, so the slide index can shift; the photo index does not.
            index: Number(swiper.slides[swiper.activeIndex].getAttribute('data-jzsa-global-index')),
            src: img ? img.getAttribute('src') || '' : '',
            full: img ? img.getAttribute('data-full-src') || '' : '',
            shown: !!img && img.complete && img.naturalWidth > 0,
            ratio: img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : 0,
            error: !!img && img.classList.contains('jzsa-image-error'),
            waiting: el.classList.contains('jzsa-fullscreen-waiting'),
            wrapperVisible: getComputedStyle(el.querySelector('.swiper-wrapper')).visibility === 'visible',
        };
    });
}

async function expectPreviewShown(viewer: Locator) {
    await expect.poll(async () => (await activeImage(viewer)).shown, { timeout: 10_000 }).toBe(true);
    const state = await activeImage(viewer);
    expect(state.waiting).toBe(false);
    expect(state.wrapperVisible).toBe(true);
    expect(state.src).toMatch(PREVIEW_PHOTO);
    expect(state.error).toBe(false);
    return state;
}

test.describe('Viewer shows the preview while the full photo loads', () => {
    test('slider lightbox: preview at once, browsing works, full photo replaces it', async ({ page }) => {
        const gate = await controlFullPhotos(page, 'hold');
        await gotoFixture(page, FIXTURE_URL);
        const album = await topAlbum(page, 0);
        await openSliderLightbox(page, album);

        const first = await expectPreviewShown(album);
        const previewRatio = first.ratio;

        // Browsing stays possible while the full photo is still loading.
        await page.keyboard.press('ArrowRight');
        await expect.poll(async () => (await activeImage(album)).index).toBe(first.index + 1);
        await expectPreviewShown(album);
        // Swiper ignores keys while a slide transition is still running.
        await expect.poll(() => album.evaluate((el: any) => el.swiper.animating)).toBe(false);
        await page.keyboard.press('ArrowLeft');
        await expect.poll(async () => (await activeImage(album)).index).toBe(first.index);

        // Watch every frame while the full photo replaces the preview: never an empty image.
        await album.evaluate((el: any) => {
            const w = window as any;
            w.jzsaBlankFrames = 0;
            w.jzsaWatchFrames = true;
            const tick = () => {
                const swiper = el.swiper;
                const img = swiper.slides[swiper.activeIndex].querySelector('img.jzsa-progressive-image');
                if (!img || !img.complete || !img.naturalWidth) {
                    w.jzsaBlankFrames++;
                }
                if (w.jzsaWatchFrames) {
                    requestAnimationFrame(tick);
                }
            };
            requestAnimationFrame(tick);
        });
        await releaseHeld(gate);
        gate.mode = 'pass';
        await expect.poll(async () => (await activeImage(album)).src, { timeout: 15_000 }).toMatch(FULL_PHOTO);
        await page.waitForTimeout(300);
        const blankFrames = await page.evaluate(() => {
            (window as any).jzsaWatchFrames = false;
            return (window as any).jzsaBlankFrames;
        });
        expect(blankFrames).toBe(0);
        const after = await activeImage(album);
        expect(after.waiting).toBe(false);
        expect(Math.abs(after.ratio - previewRatio)).toBeLessThan(0.02);
    });

    test('gallery lightbox: the viewer built from the gallery shows the preview at once', async ({ page }) => {
        await controlFullPhotos(page, 'hold');
        await gotoFixture(page, FIXTURE_URL);
        const gallery = await topAlbum(page, 3);
        const item = gallery.locator('.jzsa-gallery-item').nth(1);
        await item.hover();
        await item.locator('.jzsa-gallery-thumb-fs-btn').click();
        const viewer = page.locator('.jzsa-gallery-slideshow.jzsa-lightbox-active');
        await expect(viewer).toBeVisible();
        await expectPreviewShown(viewer);
        await page.keyboard.press('ArrowRight');
        await expectPreviewShown(viewer);
    });

    test('direct fullscreen and lightbox then fullscreen keep the preview on screen', async ({ page }) => {
        await controlFullPhotos(page, 'hold');
        await gotoFixture(page, FIXTURE_URL);
        const album = await topAlbum(page, 2);

        await album.locator(SLIDER_FULLSCREEN_BUTTON).click({ force: true });
        await expect(album).toHaveClass(/jzsa-is-fullscreen/);
        await expectPreviewShown(album);
        await page.evaluate(() => document.exitFullscreen && document.exitFullscreen());
        await expect(album).not.toHaveClass(/jzsa-is-fullscreen/);
        await expect(album).not.toHaveClass(/jzsa-fullscreen-waiting/);

        await album.locator(SLIDER_LIGHTBOX_BUTTON).click({ force: true });
        await expect(album).toHaveClass(/jzsa-lightbox-active/);
        await expectPreviewShown(album);
        await album.locator(SLIDER_FULLSCREEN_BUTTON).click({ force: true });
        await expectPreviewShown(album);
    });

    test('a failed full photo leaves the preview usable and browsing possible', async ({ page }) => {
        await controlFullPhotos(page, 'fail');
        await gotoFixture(page, FIXTURE_URL);
        const album = await topAlbum(page, 0);
        await openSliderLightbox(page, album);

        const first = await expectPreviewShown(album);
        await page.waitForTimeout(500); // let the aborted request report its error
        await expectPreviewShown(album);
        await page.keyboard.press('ArrowRight');
        await expect.poll(async () => (await activeImage(album)).index).toBe(first.index + 1);
        await expectPreviewShown(album);
    });

    test('late full photo of the previous slide does not change the current one', async ({ page }) => {
        const gate = await controlFullPhotos(page, 'hold');
        await gotoFixture(page, FIXTURE_URL);
        const album = await topAlbum(page, 0);
        await openSliderLightbox(page, album);
        const first = await expectPreviewShown(album);

        await page.keyboard.press('ArrowRight');
        await expect.poll(async () => (await activeImage(album)).index).toBe(first.index + 1);
        const second = await expectPreviewShown(album);

        await releaseHeld(gate, first.full);
        // The earlier slide gets its own full photo, however long it takes to arrive.
        await expect.poll(() => album.evaluate((el: any, i: number) => {
            return el.querySelector('.swiper-slide[data-jzsa-global-index="' + i + '"] img.jzsa-progressive-image').getAttribute('src');
        }, first.index), { timeout: 15_000 }).toBe(first.full);
        await page.waitForTimeout(500);
        const now = await activeImage(album);
        expect(now.index).toBe(second.index);
        expect(now.src).toBe(second.src);
        expect(now.waiting).toBe(false);
    });

    test('a slide with nothing loaded yet shows the loader until its preview arrives', async ({ page }) => {
        const gate = await controlFullPhotos(page, 'hold');
        const heldPreviews: Route[] = [];
        let holdPreviews = false;
        await page.route(PREVIEW_PHOTO, async (route) => {
            if (holdPreviews) {
                heldPreviews.push(route);
            } else {
                await route.continue();
            }
        });
        await gotoFixture(page, FIXTURE_URL);
        const album = await topAlbum(page, 0);
        await openSliderLightbox(page, album);
        await expectPreviewShown(album);

        // Jump far ahead, to a slide whose preview was never requested.
        holdPreviews = true;
        const target = await album.evaluate((el: any) => {
            const swiper = el.swiper;
            for (let i = swiper.slides.length - 1; i > swiper.activeIndex + 4; i--) {
                const img = swiper.slides[i].querySelector('img.jzsa-progressive-image');
                if (img && !(img.complete && img.naturalWidth > 0)) {
                    swiper.slideTo(i, 0);
                    return i;
                }
            }
            return -1;
        });
        expect(target).toBeGreaterThan(0);
        await expect.poll(async () => (await activeImage(album)).waiting).toBe(true);

        holdPreviews = false;
        for (const route of heldPreviews.splice(0)) {
            await route.continue().catch(() => {});
        }
        await expectPreviewShown(album);
        expect(gate.held.length).toBeGreaterThan(0);
    });
});
