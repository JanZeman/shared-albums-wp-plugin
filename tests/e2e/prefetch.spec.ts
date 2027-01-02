import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * What loads ahead (Step 4).
 *
 * Photos: full-resolution photos load only in a viewer, for the slides -1, 0, +1 and +2,
 * one after another in the order 0, +1, -1, +2. One that leaves that window before it has
 * loaded is cancelled, and so is everything still loading when the viewer closes.
 *
 * Videos: the next video loads its start only once the playing one has loaded in full,
 * one on the page at a time, never trying another rendition, and its frame closes when
 * another video plays.
 */

const FULL_PHOTO = /=w1920-h1440$/;

type Full = { requested: string[]; failed: string[]; held: Route[] };

/** Every full photo request, in order; held until released, so each one stays pending. */
async function holdFullPhotos(page: Page): Promise<Full> {
    const full: Full = { requested: [], failed: [], held: [] };
    page.on('request', (request) => {
        if (FULL_PHOTO.test(request.url())) {
            full.requested.push(request.url());
        }
    });
    page.on('requestfailed', (request) => {
        if (FULL_PHOTO.test(request.url())) {
            full.failed.push(request.url());
        }
    });
    await page.route(FULL_PHOTO, (route) => {
        full.held.push(route);
    });
    return full;
}

/** Let the held requests for this URL (all if none given) go on. */
async function release(full: Full, url?: string): Promise<void> {
    const keep: Route[] = [];
    for (const route of full.held) {
        if (!url || route.request().url() === url) {
            await route.continue().catch(() => {});
        } else {
            keep.push(route);
        }
    }
    full.held = keep;
}

async function slider(page: Page, index: number): Promise<Locator> {
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(index);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    return page.locator('#' + (await album.getAttribute('id')));
}

async function openLightbox(page: Page, album: Locator): Promise<void> {
    await album.locator('.swiper-slide.swiper-slide-active').click();
    await expect(album).toHaveClass(/jzsa-lightbox-active/);
}

/** The full photo URLs of the slides at these offsets from the current one (none past an end). */
function fullAt(album: Locator, offsets: number[]): Promise<string[]> {
    return album.evaluate((el: any, offsets: number[]) => {
        const swiper = el.swiper;
        return offsets.map((offset) => {
            const slide = swiper.slides[swiper.activeIndex + offset];
            const img = slide && slide.querySelector('img.jzsa-progressive-image');
            return img ? img.getAttribute('data-full-src') || '' : '';
        }).filter(Boolean);
    }, offsets);
}

/** One step in the viewer, done once the next slide is the current one. */
async function step(page: Page, album: Locator, key: 'ArrowRight' | 'ArrowLeft'): Promise<void> {
    const index = () => album.evaluate((el: any) => el.swiper.realIndex);
    const before = await index();
    // A key pressed before the viewer owns the keyboard is lost.
    await expect.poll(() => album.evaluate((el: any) => el.swiper.keyboard.enabled), { timeout: 5_000 }).toBe(true);
    await page.keyboard.press(key);
    await expect.poll(index, { timeout: 5_000 }).not.toBe(before);
    await expect.poll(() => album.evaluate((el: any) => el.swiper.animating), { timeout: 5_000 }).toBe(false);
}

async function activeSrc(album: Locator): Promise<string> {
    return album.evaluate((el: any) => {
        const swiper = el.swiper;
        const img = swiper.slides[swiper.activeIndex].querySelector('img.jzsa-progressive-image');
        return img ? img.getAttribute('src') || '' : '';
    });
}

test.describe('Full photos load only in a viewer, around the current one', () => {
    const FIXTURE_URL = '/?pagename=lightbox-fixture';

    test('an album that is only looked at, and browsed, loads no full photo @cross-browser', async ({ page }) => {
        const full = await holdFullPhotos(page);
        await gotoFixture(page, FIXTURE_URL);
        const album = await slider(page, 1);
        await album.hover();
        await album.locator('.swiper-button-next').click();
        await album.locator('.swiper-button-next').click();
        await page.waitForTimeout(1_500);
        expect(full.requested).toEqual([]);
    });

    test('the viewer loads current, next, previous and second next, one after another @cross-browser', async ({ page }) => {
        const full = await holdFullPhotos(page);
        await gotoFixture(page, FIXTURE_URL);
        const album = await slider(page, 0);
        await openLightbox(page, album);
        const order = [...new Set(await fullAt(album, [0, 1, -1, 2]))];
        expect(order.length).toBeGreaterThanOrEqual(3);

        for (let i = 0; i < order.length; i++) {
            // Only this one is on its way: the ones before it have loaded, the next waits.
            await expect.poll(() => full.requested.length, { timeout: 5_000 }).toBe(i + 1);
            await page.waitForTimeout(300);
            expect(full.requested).toEqual(order.slice(0, i + 1));
            await release(full);
        }
        await page.waitForTimeout(800);
        expect(full.requested).toEqual(order); // Nothing further ahead.
        await expect.poll(() => activeSrc(album), { timeout: 5_000 }).toBe(order[0]);
    });

    test('moving on cancels the photos left behind; going back loads them again @cross-browser', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit goes on loading an image whose source is removed (measured), so nothing is dropped there.');
        const full = await holdFullPhotos(page);
        await gotoFixture(page, FIXTURE_URL);
        const album = await slider(page, 0);
        await openLightbox(page, album);
        const [first] = await fullAt(album, [0]);
        await expect.poll(() => full.requested, { timeout: 5_000 }).toEqual([first]);

        for (let i = 0; i < 3; i++) {
            await step(page, album, 'ArrowRight');
        }
        const [current] = await fullAt(album, [0]);
        const window = await fullAt(album, [0, 1, -1, 2]);
        expect(window).not.toContain(first);
        // The first photo was dropped by the browser, not left to load on.
        await expect.poll(() => full.failed, { timeout: 5_000 }).toContain(first);
        await expect.poll(() => full.requested, { timeout: 5_000 }).toContain(current);
        // Only the current photo of the window waits: the others come after it.
        const pending = full.held.filter((route) => !full.failed.includes(route.request().url()))
            .map((route) => route.request().url());
        expect(pending.every((url) => window.includes(url))).toBe(true);

        // Back to the first photo: it loads anew and is shown in full.
        for (let i = 0; i < 3; i++) {
            await step(page, album, 'ArrowLeft');
        }
        expect((await fullAt(album, [0]))[0]).toBe(first);
        await expect.poll(() => full.requested.filter((url) => url === first).length, { timeout: 5_000 }).toBe(2);
        await release(full, first);
        await expect.poll(() => activeSrc(album), { timeout: 5_000 }).toBe(first);
        await expect(album).not.toHaveClass(/jzsa-fullscreen-waiting/);
    });

    test('closing the viewer cancels what still loads; the same photo opens in another album @cross-browser', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'WebKit goes on loading an image whose source is removed (measured), so nothing is dropped there.');
        const full = await holdFullPhotos(page);
        await gotoFixture(page, FIXTURE_URL);
        const album = await slider(page, 0);
        await openLightbox(page, album);
        const [first] = await fullAt(album, [0]);
        await expect.poll(() => full.requested, { timeout: 5_000 }).toEqual([first]);

        await page.keyboard.press('Escape');
        await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
        await expect.poll(() => full.failed, { timeout: 5_000 }).toContain(first);
        await page.waitForTimeout(500);
        expect(full.requested).toEqual([first]);

        // Another album with the same photos: its viewer loads the photo and shows it.
        const other = await slider(page, 1);
        await other.locator('.swiper-button-lightbox').click({ force: true });
        await expect(other).toHaveClass(/jzsa-lightbox-active/);
        expect((await fullAt(other, [0]))[0]).toBe(first);
        await expect.poll(() => full.requested.filter((url) => url === first).length, { timeout: 5_000 }).toBe(2);
        await release(full);
        await expect.poll(() => activeSrc(other), { timeout: 5_000 }).toBe(first);
    });
});

test.describe('The next video loads ahead only once the playing one has loaded', () => {
    // At 1x the fixture's player is small enough for adaptive quality to start in 360p.
    // These tests are about the order of loading, so keep the usual first rendition.
    test.use({ deviceScaleFactor: 2 });

    const FIXTURE_URL = '/?pagename=video-fixture';
    const ALBUM = '#jzsa-e2e-video-inline';
    const OTHER = '#jzsa-e2e-video-lightbox';
    const VIDEO = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));

    type Google = { requests: string[]; missing: Set<string>; holdRest: boolean; held: (() => void)[] };

    /**
     * Google's video URLs with byte ranges. With holdRest, a request from the start gets
     * only its first half, and the request for the rest waits until released.
     */
    async function serveGoogleVideos(page: Page): Promise<Google> {
        const google: Google = { requests: [], missing: new Set(), holdRest: false, held: [] };
        await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
            const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
            const key = `${name}=${rendition}`;
            google.requests.push(key);
            if (google.missing.has(key)) {
                await route.fulfill({ status: 404, body: '' }).catch(() => {});
                return;
            }
            const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
            const from = Number(range[1]);
            let to = range[2] ? Number(range[2]) : VIDEO.length - 1;
            if (google.holdRest && from === 0) {
                to = Math.floor(VIDEO.length / 2);
            } else if (google.holdRest) {
                await new Promise<void>((done) => google.held.push(done));
            }
            await route.fulfill({
                status: 206,
                body: VIDEO.subarray(from, to + 1),
                contentType: 'video/mp4',
                headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${VIDEO.length}` },
            }).catch(() => {});
        });
        return google;
    }

    async function ready(page: Page): Promise<void> {
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    }

    async function play(page: Page, album: string): Promise<void> {
        await page.locator(album).scrollIntoViewIfNeeded();
        await page.locator(`${album} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect(page.locator(album)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
    }

    const frames = (page: Page) => page.locator('iframe.jzsa-video-frame').count();
    const loads = (google: Google, name: string) => google.requests.filter((key) => key.startsWith(name + '='));

    test('the next video waits until the playing one has loaded in full @cross-browser', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'Routed requests in Playwright WebKit carry no byte range, so the rest cannot be held back.');
        const google = await serveGoogleVideos(page);
        google.holdRest = true;
        await ready(page);
        await play(page, ALBUM);
        await expect.poll(() => google.held.length, { timeout: 10_000 }).toBeGreaterThan(0);
        await page.waitForTimeout(1_500);
        expect(loads(google, 'jzsa-e2e-video-two')).toEqual([]);

        google.holdRest = false;
        google.held.splice(0).forEach((done) => done());
        await expect.poll(() => loads(google, 'jzsa-e2e-video-two'), { timeout: 15_000 }).toEqual(['jzsa-e2e-video-two=m22']);
        // The playing video and the one ahead.
        expect(await frames(page)).toBe(2);
    });

    test('playing another video than the one ahead closes its frame; one ahead on the page at most @cross-browser', async ({ page }) => {
        const google = await serveGoogleVideos(page);
        await ready(page);
        await play(page, ALBUM);
        await expect.poll(() => loads(google, 'jzsa-e2e-video-two').length, { timeout: 15_000 }).toBeGreaterThan(0);
        expect(await frames(page)).toBe(2);
        const ahead = page.locator(`${ALBUM} video.jzsa-video-player[src*="jzsa-e2e-video-two"]`);

        // The same videos in another album: playing there releases the one loaded ahead.
        await play(page, OTHER);
        await expect.poll(() => ahead.evaluate((video: any) => !!video._jzsaRealVideo && !!video._jzsaRealVideo()), { timeout: 5_000 }).toBe(false);
        // Two watched (the first, the one now playing) and at most one ahead.
        await expect.poll(() => frames(page), { timeout: 15_000 }).toBeLessThanOrEqual(3);
        const aheadCount = await page.evaluate(() => Array.from(document.querySelectorAll('video.jzsa-video-player'))
            .filter((video: any) => video._jzsaRealVideo && video._jzsaRealVideo() && video.paused && video.currentTime === 0).length);
        expect(aheadCount).toBeLessThanOrEqual(1);
    });

    test('a failed load ahead tries nothing else, shows nothing, and the video still plays @cross-browser', async ({ page }) => {
        const google = await serveGoogleVideos(page);
        google.missing.add('jzsa-e2e-video-two=m22');
        await ready(page);
        await play(page, ALBUM);
        await expect.poll(() => loads(google, 'jzsa-e2e-video-two'), { timeout: 15_000 }).toEqual(['jzsa-e2e-video-two=m22']);
        await page.waitForTimeout(1_500);
        expect(loads(google, 'jzsa-e2e-video-two')).toEqual(['jzsa-e2e-video-two=m22']);
        expect(await frames(page)).toBe(1); // Its frame was closed.

        // The visitor plays it: the usual start, which may try the next rendition.
        google.missing.delete('jzsa-e2e-video-two=m22');
        await page.locator(ALBUM).evaluate((el: any) => el.swiper.slideTo(2, 0));
        await expect(page.locator(`${ALBUM} .swiper-slide-active video.jzsa-video-player`)).toHaveAttribute('src', /jzsa-e2e-video-two/);
        await page.waitForTimeout(500);
        await play(page, ALBUM);
        await expect.poll(() => page.locator(`${ALBUM} .swiper-slide-active video.jzsa-video-player`)
            .evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.5);
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-plyr-error`)).toHaveCount(0);
    });
});
