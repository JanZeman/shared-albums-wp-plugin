import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * Playback of Google's web renditions with the real player: the 720p video, the
 * muted 1080p copy that plays over it, the page's referrer policy meanwhile, and
 * what is left once the player stops or is discarded. Google's video URLs are
 * answered with a small local video.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const PLAYER = `${ALBUM} .swiper-slide-active video.jzsa-video-player`;
const COPY = `${ALBUM} video.jzsa-video-upgrade`;
const NEXT_PLAYER = `${ALBUM} video.jzsa-video-player[src*="jzsa-e2e-video-two"]`;
const VIDEO = readFileSync(resolve(__dirname, 'fixtures/video-14s.webm'));

type Google = { requests: string[] };

/** Answer Google's video URLs, with byte ranges, and note which renditions are requested. */
async function serveGoogleVideos(page: Page): Promise<Google> {
    const google: Google = { requests: [] };
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
        google.requests.push(`${name}=${rendition}`);
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
        const from = Number(range[1]);
        const to = range[2] ? Number(range[2]) : VIDEO.length - 1;
        await route.fulfill({
            status: 206,
            body: VIDEO.subarray(from, to + 1),
            contentType: 'video/webm',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${VIDEO.length}` },
        });
    });
    return google;
}

/** Referer that a request to another site would carry right now. */
async function crossSiteReferer(page: Page): Promise<string> {
    const url = `https://other.example/${Math.random()}`;
    const [request] = await Promise.all([
        page.waitForRequest(url),
        page.evaluate((target) => { fetch(target).catch(() => {}); }, url),
    ]);
    return (await request.allHeaders()).referer || '';
}

async function play(page: Page): Promise<void> {
    await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`)
        .evaluate((button: HTMLElement) => button.click());
    await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
}

async function waitForCopyPlaying(page: Page): Promise<void> {
    await expect(page.locator(COPY)).toHaveCSS('opacity', '1', { timeout: 15_000 });
}

/** Pretend the visitor moved to another browser tab: no animation frames there. */
async function hideTab(page: Page): Promise<void> {
    await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        window.requestAnimationFrame = () => 0;
        document.dispatchEvent(new Event('visibilitychange'));
    });
}

test.describe('Google video renditions - playback', () => {
    let google: Google;

    test.beforeEach(async ({ page }) => {
        google = await serveGoogleVideos(page);
        await page.route('https://other.example/**', (route) => route.fulfill({ status: 204 }));
    });

    test('plays 720p with a silent 1080p copy and restores the referrer policy at the end', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        expect(before).not.toBe('');

        await play(page);
        expect(await crossSiteReferer(page)).toBe('');
        await waitForCopyPlaying(page);
        expect(await page.locator(COPY).evaluate((copy: HTMLVideoElement) => copy.muted)).toBe(true);

        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 13; });
        await expect(page.locator(COPY)).toHaveCount(0, { timeout: 10_000 });
        await expect.poll(() => crossSiteReferer(page)).toBe(before);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=dv');
    });

    for (const policy of ['no-referrer', 'same-origin']) {
        test(`never sends a cross-site Referer on a page with the header ${policy}`, async ({ page }) => {
            await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname) && url.host !== 'other.example', async (route) => {
                const response = await route.fetch();
                await route.fulfill({ response, headers: { ...response.headers(), 'referrer-policy': policy } });
            });
            await gotoFixture(page, FIXTURE_URL);
            expect(await crossSiteReferer(page)).toBe('');

            await play(page);
            expect(await crossSiteReferer(page)).toBe('');
            await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
            await expect(page.locator(PLAYER)).toHaveJSProperty('paused', true);
            await page.waitForTimeout(500);
            expect(await crossSiteReferer(page)).toBe('');
        });
    }

    test('restores the referrer policy when another source replaces a playing video', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        await play(page);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            video.src = video.src.replace('video-one', 'video-new');
            video.load();
        });

        await expect.poll(() => crossSiteReferer(page)).toBe(before);
    });

    test('the 1080p copy stops with the video in a hidden browser tab', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await waitForCopyPlaying(page);

        await hideTab(page);
        await expect(page.locator(COPY)).toHaveJSProperty('paused', true);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        await page.waitForTimeout(500);
        expect(await page.locator(COPY).evaluate((copy: HTMLVideoElement) => copy.paused)).toBe(true);
    });

    test('removing the album ends the 1080p copy and its download', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        await play(page);
        await waitForCopyPlaying(page);
        const copy = await page.locator(COPY).elementHandle();

        await page.locator(ALBUM).evaluate((album) => album.remove());

        await expect.poll(() => copy!.evaluate((video: HTMLVideoElement) => video.paused && !video.hasAttribute('src'))).toBe(true);
        await expect.poll(() => crossSiteReferer(page)).toBe(before);
    });

    test('a visitor who saves data gets neither the 1080p copy nor the next video early', async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
        });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 })
            .toBeGreaterThan(5);

        await expect(page.locator(COPY)).toHaveCount(0);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=m37');
        // (Its first bytes are still read for the duration badge, but not by its player.)
        await expect(page.locator(NEXT_PLAYER)).toHaveAttribute('preload', 'none');
        await expect(page.locator(NEXT_PLAYER)).toHaveJSProperty('readyState', 0);
    });

    test('loading the next video ahead never downloads its original', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => page.locator(NEXT_PLAYER).evaluate((video: HTMLVideoElement) => video.readyState))
            .toBeGreaterThan(0);

        // The same again when Google has no rendition of the next video.
        await page.route(/video-two=m\d+$/, (route) => route.fulfill({ status: 404, body: '' }));
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect(page.locator(NEXT_PLAYER)).toHaveAttribute('src', /=dv$/, { timeout: 10_000 });
        await page.waitForTimeout(1000);
        expect(google.requests).not.toContain('jzsa-e2e-video-two=dv');
    });

    test('a video that breaks part way continues from the same moment', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        const player = page.locator(PLAYER);
        await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(4);
        const continuedAt = await player.evaluate((video: HTMLVideoElement) => new Promise<number>((resolve) => {
            // The connection breaks: the browser reports an error and the player loads again.
            Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
            video.dispatchEvent(new Event('error'));
            Reflect.deleteProperty(video, 'error');
            video.addEventListener('playing', () => resolve(video.currentTime), { once: true });
        }));

        expect(continuedAt).toBeGreaterThan(3.5);
    });
});
