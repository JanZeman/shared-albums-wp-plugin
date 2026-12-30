import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * A video gets its player (Plyr) only when it is to play. Until then it shows a play
 * button of its own that looks exactly like Plyr's, and the first click on it makes the
 * player and starts the video, with sound. The player then stays.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const GALLERY_URL = '/?pagename=video-gallery-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const LIGHTBOX_ALBUM = '#jzsa-e2e-video-lightbox';
const GALLERY = '.jzsa-gallery-album';
const CAROUSEL = '.jzsa-album[data-mode="carousel"]';
const VIDEO_720P = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));

async function serveGoogleVideos(page: Page): Promise<string[]> {
    const refused: string[] = [];
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const rendition = /=(\w+)$/.exec(route.request().url())![1];
        // Like Google: no web rendition for a request with a Referer (a video outside its frame).
        if (rendition !== 'dv' && (await route.request().allHeaders()).referer) {
            refused.push(route.request().url());
            await route.fulfill({ status: 403, body: '' });
            return;
        }
        const video = rendition === 'm37' ? VIDEO_1080P : VIDEO_720P;
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
        const from = Number(range[1]);
        const to = range[2] ? Number(range[2]) : video.length - 1;
        await route.fulfill({
            status: 206,
            body: video.subarray(from, to + 1),
            contentType: 'video/mp4',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${video.length}` },
        });
    });
    return refused;
}

const big = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active .plyr__control--overlaid`);
const playerIn = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active video.jzsa-video-player`);
const timeIn = (page: Page, album: string) => playerIn(page, album).evaluate((video: HTMLVideoElement) => video.currentTime);
/** Players made on the whole page, and Plyr's own elements that come with them. */
const players = (page: Page) => page.evaluate(() => ({
    plyr: Array.from(document.querySelectorAll<any>('video.jzsa-video-player')).filter((video) => video._jzsaPlyr).length,
    bars: document.querySelectorAll('.plyr__controls').length,
}));
/** Videos that play with sound: the real ones in the frames. */
const sounding = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLIFrameElement>('.jzsa-video-frame'))
    .flatMap((frame) => Array.from(frame.contentDocument?.querySelectorAll('video') || []))
    .filter((video) => !video.paused && !video.muted).length);

async function ready(page: Page, album: string): Promise<void> {
    await page.locator(album).first().scrollIntoViewIfNeeded();
    await expect(page.locator(album).first()).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
}

async function playing(page: Page, album: string): Promise<void> {
    await expect(page.locator(album)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
    await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(0.3);
}

test.describe('Video players made on the first play', () => {
    // A Retina screen: the fixture's small sliders then need 720p (a 1x screen gets 360p there).
    test.use({ deviceScaleFactor: 2 });

    let refused: string[];

    test.beforeEach(async ({ page }) => {
        refused = await serveGoogleVideos(page);
    });

    test.afterEach(() => { expect(refused).toEqual([]); });

    test('a page of videos makes no player until one plays @cross-browser', async ({ page }) => {
        for (const url of [FIXTURE_URL, GALLERY_URL]) {
            await gotoFixture(page, url);
            for (const album of await page.locator('.jzsa-album:not(.jzsa-gallery-slideshow), .jzsa-gallery-album').all()) {
                await album.scrollIntoViewIfNeeded();
                await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            }
            await page.waitForTimeout(500);
            expect(await players(page)).toEqual({ plyr: 0, bars: 0 });
            // Every video has its play button, and only one.
            const counts = await page.locator('.jzsa-video-wrapper').evaluateAll((wrappers) => wrappers.map((wrapper) =>
                wrapper.querySelectorAll('.plyr__control--overlaid').length));
            expect(counts.length).toBeGreaterThan(0);
            expect(new Set(counts)).toEqual(new Set([1]));
        }
    });

    test('the first click plays the video with sound, and makes one player only @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, ALBUM);
        await big(page, ALBUM).click();
        await playing(page, ALBUM);

        expect(await sounding(page)).toBe(1);
        // The one that plays, and the next one, which it prepares (prefetch).
        expect(await players(page)).toEqual({ plyr: 2, bars: 2 });
        const wrapper = page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`);
        await expect(wrapper.locator('.plyr')).toHaveCount(1);
        await expect(wrapper.locator('.plyr__control--overlaid')).toHaveCount(1);
        await expect(wrapper.locator('.jzsa-plyr-pending')).toHaveCount(0);
    });

    test('pause, resume, a second start and a replay use the same player @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, ALBUM);
        await big(page, ALBUM).click();
        await playing(page, ALBUM);
        await playerIn(page, ALBUM).evaluate((video: any) => { (window as any).__e2ePlyr = video._jzsaPlyr; });
        const bar = page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`);

        await bar.click();
        await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
        const pausedAt = await timeIn(page, ALBUM);
        await bar.click();
        await expect.poll(() => timeIn(page, ALBUM)).toBeGreaterThan(pausedAt + 0.3);

        // Away and back: the video starts again from the beginning.
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        await expect(playerIn(page, ALBUM)).toHaveAttribute('src', /video-one/);
        await big(page, ALBUM).click();
        await playing(page, ALBUM);

        // To the end and once more.
        await playerIn(page, ALBUM).evaluate((video: HTMLVideoElement) => { video.currentTime = video.duration - 0.5; });
        // At its end the player goes back to its start button.
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        await big(page, ALBUM).click();
        await playing(page, ALBUM);

        expect(await playerIn(page, ALBUM).evaluate((video: any) => video._jzsaPlyr === (window as any).__e2ePlyr)).toBe(true);
        expect(await players(page)).toEqual({ plyr: 2, bars: 2 });
        expect(await sounding(page)).toBe(1);
    });

    test('the play button works from the keyboard and speaks as a button @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, ALBUM);
        const button = big(page, ALBUM);
        await expect(button).toHaveAttribute('aria-label', 'Play');
        await expect(button).toHaveJSProperty('type', 'button');
        await button.focus();
        await page.keyboard.press('Enter');
        await playing(page, ALBUM);
        // Focus stays on the play button, now the player's own.
        expect(await page.evaluate(() => {
            const active = document.activeElement!;
            return active.matches('.plyr__control--overlaid') && !active.closest('.jzsa-plyr-pending');
        })).toBe(true);

        await ready(page, LIGHTBOX_ALBUM);
        await big(page, LIGHTBOX_ALBUM).focus();
        await page.keyboard.press('Space');
        await playing(page, LIGHTBOX_ALBUM);
        expect(await sounding(page)).toBe(1);
    });

    for (const style of ['classic', 'soft', 'circular', 'outline'] as const) {
        test(`the ${style} play button keeps its place and size when the player takes over`, async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await ready(page, ALBUM);
            for (const width of [200, 600, 1000]) {
                await page.locator(ALBUM).evaluate((album: any, [name, size]) => {
                    album.setAttribute('data-jzsa-controls-style', name);
                    album.style.width = `${size}px`;
                    album.style.height = `${Math.round(Number(size) * 0.75)}px`;
                    album.swiper.update();
                }, [style, width] as const);
                await page.waitForTimeout(300);
                const box = () => big(page, ALBUM).evaluate((button) => {
                    const rect = button.getBoundingClientRect();
                    const css = getComputedStyle(button);
                    const icon = getComputedStyle(button, '::before');
                    return [rect.x, rect.y, rect.width, rect.height, css.backgroundColor, css.borderRadius, icon.maskImage, css.opacity, css.visibility].join(' ');
                });
                const before = await box();
                const duration = await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`).evaluate((wrapper) => wrapper.classList.contains('jzsa-show-duration'));
                await playerIn(page, ALBUM).evaluate((video: any) => {
                    if (!video._jzsaPlyr) video.load(); // Makes the player without playing.
                });
                expect(await box()).toBe(before);
                expect(duration).toBe(true);
                await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-show-duration/);
            }
        });
    }

    test('a gallery tile plays on the first click, and so does its viewer @cross-browser', async ({ page }) => {
        await gotoFixture(page, GALLERY_URL);
        await ready(page, GALLERY);
        const tile = page.locator(`${GALLERY} .jzsa-gallery-item-video`).first();
        await tile.locator('.plyr__control--overlaid').click();
        await expect.poll(() => tile.locator('video.jzsa-video-player').evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.3);
        expect(await players(page)).toMatchObject({ plyr: 1 });

        // The second video, straight in the viewer: no player for it until then.
        const second = page.locator(`${GALLERY} .jzsa-gallery-item-video`).nth(1);
        await second.hover();
        await second.locator('.jzsa-gallery-thumb-fs-btn').click();
        const viewer = '.jzsa-lightbox-backdrop .jzsa-gallery-slideshow';
        await expect(page.locator(viewer)).toBeVisible();
        await expect(playerIn(page, viewer)).toHaveAttribute('src', /video-two/);
        await big(page, viewer).click();
        await expect.poll(() => timeIn(page, viewer), { timeout: 10_000 }).toBeGreaterThan(0.3);
        expect(await sounding(page)).toBe(1);
    });

    test('a video in a lightbox or fullscreen viewer plays on the first click', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, LIGHTBOX_ALBUM);
        await page.locator(LIGHTBOX_ALBUM).hover();
        await page.locator(`${LIGHTBOX_ALBUM} .swiper-button-lightbox`).click();
        await expect(page.locator(LIGHTBOX_ALBUM)).toHaveClass(/jzsa-lightbox-active/);
        await big(page, LIGHTBOX_ALBUM).click();
        await playing(page, LIGHTBOX_ALBUM);
        await page.keyboard.press('Escape');

        await ready(page, ALBUM);
        await page.locator(ALBUM).hover();
        await page.locator(`${ALBUM} .swiper-button-fullscreen`).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await page.waitForTimeout(500);
        await big(page, ALBUM).click();
        await playing(page, ALBUM);
        expect(await sounding(page)).toBe(1);
    });

    test('a carousel with viewer-video-autoplay starts the video when its viewer opens @cross-browser', async ({ page }) => {
        await gotoFixture(page, GALLERY_URL);
        await ready(page, CAROUSEL);
        expect(await page.locator(`${CAROUSEL} video.jzsa-video-player`).evaluateAll((videos) => videos.filter((video: any) => video._jzsaPlyr).length)).toBe(0);
        const slide = page.locator(`${CAROUSEL} .swiper-slide[data-media-type="video"]:not(.swiper-slide-duplicate)`).first();
        await slide.hover();
        await slide.locator('.swiper-button-lightbox').click();
        await expect(page.locator(CAROUSEL)).toHaveClass(/jzsa-lightbox-active/);
        await playing(page, CAROUSEL);
        expect(await sounding(page)).toBe(1);
    });

    test('another script that plays a video gets it in its frame, with its player @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, ALBUM);
        await playerIn(page, ALBUM).evaluate((video: HTMLVideoElement) => { video.play().catch(() => {}); });
        await playing(page, ALBUM);
        expect(await players(page)).toEqual({ plyr: 2, bars: 2 });
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(1);
    });

    test('an album without players leaves the page and comes back, and its videos still play @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await ready(page, ALBUM);
        // Alone on the page (another album would drop a slider that is out of the page).
        await page.locator('.jzsa-album').evaluateAll((albums, own) => albums.forEach((album) => {
            if (album.id !== own) album.remove();
        }), ALBUM.slice(1));
        await page.locator(ALBUM).evaluate((album) => new Promise<void>((resolve) => {
            const parent = album.parentNode!;
            album.remove();
            setTimeout(() => { parent.appendChild(album); resolve(); }, 1500);
        }));
        await expect(big(page, ALBUM)).toHaveCount(1);
        await big(page, ALBUM).click();
        await playing(page, ALBUM);
        expect(await players(page)).toEqual({ plyr: 2, bars: 2 });
    });

    test('a gallery that redraws its markup gets play buttons again, without players @cross-browser', async ({ page }) => {
        await gotoFixture(page, GALLERY_URL);
        await ready(page, GALLERY);
        const tile = page.locator(`${GALLERY} .jzsa-gallery-item-video`).first();
        await tile.locator('.plyr__control--overlaid').click();
        await expect.poll(() => tile.locator('video.jzsa-video-player').evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.3);
        // A narrower window draws the gallery again, once the video has ended.
        await page.setViewportSize({ width: 700, height: 900 });
        await tile.locator('video.jzsa-video-player').evaluate((video: HTMLVideoElement) => { video.currentTime = video.duration - 0.5; });
        await expect.poll(() => page.locator(`${GALLERY} .jzsa-gallery-item-video video.jzsa-video-player`).evaluateAll((videos) =>
            videos.filter((video: any) => video._jzsaPlyr).length), { timeout: 10_000 }).toBe(0);
        const counts = await page.locator(`${GALLERY} .jzsa-gallery-item-video .jzsa-video-wrapper`).evaluateAll((wrappers) =>
            wrappers.map((wrapper) => wrapper.querySelectorAll('.plyr__control--overlaid').length));
        expect(new Set(counts)).toEqual(new Set([1]));
        await page.locator(`${GALLERY} .jzsa-gallery-item-video`).first().locator('.plyr__control--overlaid').click();
        await expect.poll(() => page.locator(`${GALLERY} .jzsa-gallery-item-video`).first().locator('video.jzsa-video-player')
            .evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.3);
    });
});
