import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * Adaptive quality (video-quality="auto"): one rendition at a time in the real player,
 * picked for the box it plays in and for what the line has shown, lowered during
 * playback when the line cannot keep up, never raised while a video plays.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const PLAYER = `${ALBUM} .swiper-slide-active video.jzsa-video-player`;
const FRAME = '.swiper-slide-active .jzsa-video-frame';
const inFrame = (page: Page, album = ALBUM) => page.frameLocator(`${album} ${FRAME}`);
const VIDEO_720P = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));

/** Entries are "name=rendition". */
type Google = {
    requests: string[];
    missing: Set<string>;
    refused: string[];
    /**
     * Renditions served slower than they play (a few kB per second) from this byte on;
     * the bytes before it come at once, as on a line that turns bad part way.
     */
    slow: Map<string, number>;
};

async function serveGoogleVideos(page: Page): Promise<Google> {
    const google: Google = { requests: [], missing: new Set(), refused: [], slow: new Map() };
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
        const id = `${name}=${rendition}`;
        google.requests.push(id);
        if (rendition !== 'dv' && (await route.request().allHeaders()).referer) {
            google.refused.push(id);
            await route.fulfill({ status: 403, body: '' });
            return;
        }
        if (google.missing.has(id)) {
            await route.fulfill({ status: 404, body: '' });
            return;
        }
        const video = rendition === 'm37' ? VIDEO_1080P : VIDEO_720P;
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
        const from = Number(range[1]);
        let to = range[2] ? Number(range[2]) : video.length - 1;
        const slowFrom = google.slow.get(id);
        if (slowFrom !== undefined) {
            if (from < slowFrom) {
                to = Math.min(to, slowFrom - 1);
            } else {
                // About a third of what the video needs to play on: the browser asks again for the rest.
                to = Math.min(to, from + 4 * 1024 - 1);
                await new Promise((done) => setTimeout(done, 1000));
            }
        }
        await route.fulfill({
            status: 206,
            body: video.subarray(from, to + 1),
            contentType: 'video/mp4',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${video.length}` },
        }).catch(() => {}); // the page may have let go of the request meanwhile
    });
    return google;
}

/** Pretend the album's videos were uploaded at this size (the fixture album says 1280 x 720). */
async function uploadedAs(page: Page, width: number, height: number): Promise<void> {
    await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname), async (route) => {
        const response = await route.fetch();
        const body = (await response.text())
            .replace(/&quot;width&quot;:1280,&quot;height&quot;:720/g, `&quot;width&quot;:${width},&quot;height&quot;:${height}`)
            .replace(/"width":1280,"height":720/g, `"width":${width},"height":${height}`);
        await route.fulfill({ response, body });
    });
}

async function play(page: Page, album = ALBUM): Promise<void> {
    await expect(page.locator(album)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await page.locator(`${album} .swiper-slide-active .plyr__control--overlaid`).click();
    await expect(page.locator(album)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
}

const timeOf = (page: Page) => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime);
const renditionOf = (page: Page, player = PLAYER) => page.locator(player)
    .evaluate((video: HTMLVideoElement) => (/=(\w+)$/.exec(video.getAttribute('src') || '') || [])[1]);

/**
 * Videos that really play, on the page and in its frames. A page video that hands its
 * source to a frame only reports the state of the video in that frame: not counted.
 */
const playingVideos = (page: Page) => page.evaluate(() => {
    const own = Array.from(document.querySelectorAll('video')).filter((video: any) => !video._jzsaRealVideo);
    const framed: HTMLVideoElement[] = [];
    document.querySelectorAll('iframe').forEach((frame) => {
        try { if (frame.contentDocument) framed.push(...Array.from(frame.contentDocument.querySelectorAll('video'))); } catch (e) { /* other origin */ }
    });
    return [...own, ...framed].filter((video) => !video.paused).length;
});

async function showVideoTwo(page: Page): Promise<void> {
    for (const slide of [2, 3]) {
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText(`${slide} / 3`);
    }
    await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-two/);
}

test.describe('Google video renditions - adaptive quality', () => {
    // The fixture album is 400 x 302 px: on a 2x screen its 16:9 video needs 720p (450 px),
    // on a 1x screen 360p would do. This is the carousel of the 400 x 300 example.
    test.use({ deviceScaleFactor: 2 });
    let google: Google;

    test.beforeEach(async ({ page }) => {
        google = await serveGoogleVideos(page);
    });

    test.afterEach(() => { expect(google.refused).toEqual([]); });

    test('plays one 720p video and nothing besides it @cross-browser', async ({ page }) => {
        await uploadedAs(page, 1920, 1080);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
        expect(await renditionOf(page)).toBe('m22');
        expect(await inFrame(page).locator('video').count()).toBe(1);
        expect(await playingVideos(page)).toBe(1);
        // WebKit on macOS asks for a video twice, so compare the renditions, not the requests.
        expect([...new Set(google.requests.filter((id) => id.startsWith('jzsa-e2e-video-one=')))]).toEqual(['jzsa-e2e-video-one=m22']);
    });

    test('a video in a small box plays 360p @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        // 260 px wide: its 16:9 video is 146 px tall, 292 device pixels.
        await page.addStyleTag({ content: `${ALBUM} { width: 260px !important; max-width: 260px !important; }` });
        await play(page);
        await expect.poll(() => renditionOf(page)).toBe('m18');
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=m22');
    });

    test('a video uploaded in 720p never asks for 1080p', async ({ page }) => {
        await page.setViewportSize({ width: 1600, height: 1000 });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 13; });
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        await showVideoTwo(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        expect(google.requests.filter((id) => id.endsWith('=m37'))).toEqual([]);
    });

    test('a missing 720p falls back to 360p, not to the original @cross-browser', async ({ page }) => {
        google.missing.add('jzsa-e2e-video-one=m22');
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 15_000 }).toBeGreaterThan(1);
        expect(await renditionOf(page)).toBe('m18');
        expect(google.requests).not.toContain('jzsa-e2e-video-one=dv');
        expect(google.requests).not.toContain('jzsa-e2e-video-one=m37');
    });

    test('a missing video does not lower the next one', async ({ page }) => {
        google.missing.add('jzsa-e2e-video-one=m22');
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => renditionOf(page), { timeout: 15_000 }).toBe('m18');
        await showVideoTwo(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        expect(await renditionOf(page)).toBe('m22');
    });

    test('a 720p that failed once is tried again when the visitor starts the video again', async ({ page }) => {
        google.missing.add('jzsa-e2e-video-one=m22');
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => renditionOf(page), { timeout: 15_000 }).toBe('m18');
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        // The failure was only for a while. Leaving the video ends its playback.
        google.missing.delete('jzsa-e2e-video-one=m22');
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText('2 / 3');
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText('1 / 3');
        await expect.poll(() => page.locator(ALBUM).evaluate((album: any) => album.swiper.animating)).toBe(false);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        expect(await renditionOf(page)).toBe('m22');
        expect(google.requests.filter((id) => id === 'jzsa-e2e-video-one=m22').length).toBe(2);
    });

    test('a line too slow from the start lowers the video before its first picture @cross-browser', async ({ page }) => {
        google.slow.set('jzsa-e2e-video-one=m22', 0);
        await gotoFixture(page, FIXTURE_URL);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => renditionOf(page), { timeout: 20_000 }).toBe('m18');
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        expect(await playingVideos(page)).toBe(1);
    });

    test('a line that turns bad lowers the video once and it continues from the same moment @cross-browser', async ({ page, browserName }) => {
        // Playwright's WebKit on Linux takes a shortened answer for the whole video: it reports
        // everything loaded and jumps to the end, so this line cannot be built for it here.
        test.skip(browserName === 'webkit', 'WebKit on Linux does not ask again for the rest of a shortened answer');
        // About seven seconds of the video come at once, the rest slower than it plays.
        google.slow.set('jzsa-e2e-video-one=m22', 90 * 1024);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => renditionOf(page), { timeout: 20_000 }).toBe('m18');
        const lowered = await timeOf(page);
        expect(lowered).toBeGreaterThan(1);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(lowered + 1);
        expect(await playingVideos(page)).toBe(1);
        // Lowered once: never back up while it plays.
        await page.waitForTimeout(1500);
        expect(await renditionOf(page)).toBe('m18');
        expect(google.requests.filter((id) => id === 'jzsa-e2e-video-one=m37')).toEqual([]);
    });

    test('the next video starts in 360p after the line turned bad', async ({ page }) => {
        google.slow.set('jzsa-e2e-video-one=m22', 90 * 1024);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => renditionOf(page), { timeout: 20_000 }).toBe('m18');
        await showVideoTwo(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        expect(await renditionOf(page)).toBe('m18');
    });

    test('a pause and a seek keep the rendition and the moment', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 6; });
        await page.waitForTimeout(500);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.muted = true; return video.play(); });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(6.3);
        expect(await renditionOf(page)).toBe('m22');
        expect(google.requests.filter((id) => id.startsWith('jzsa-e2e-video-one=') && id !== 'jzsa-e2e-video-one=m22')).toEqual([]);
    });

    test('the lightbox keeps the playing video and its rendition @cross-browser', async ({ page }) => {
        const album = page.locator('#jzsa-e2e-video-lightbox');
        await gotoFixture(page, FIXTURE_URL);
        await album.scrollIntoViewIfNeeded();
        await play(page, '#jzsa-e2e-video-lightbox');
        const player = album.locator('.swiper-slide-active video.jzsa-video-player');
        const before = await player.evaluate((video: HTMLVideoElement) => video.getAttribute('src'));
        await album.hover();
        await album.locator('.swiper-button-lightbox').click();
        await expect(album).toHaveClass(/jzsa-lightbox-active/);
        await page.waitForTimeout(1500);
        expect(await player.evaluate((video: HTMLVideoElement) => video.getAttribute('src'))).toBe(before);
        expect(await playingVideos(page)).toBeLessThanOrEqual(1);
        expect(await inFrame(page, '#jzsa-e2e-video-lightbox').locator('video').count()).toBe(1);
    });

    test('a video that breaks part way continues from the same moment in the same rendition @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
        const real = inFrame(page).locator('video');
        await real.evaluate((video: HTMLVideoElement) => video.dispatchEvent(new Event('error')));
        await page.waitForTimeout(500);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
        expect(await renditionOf(page)).toBe('m22');
        expect(await playingVideos(page)).toBe(1);
    });

    test('removing the album leaves no player and no download behind @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        const player = (await page.locator(PLAYER).elementHandle())!;
        await page.locator(ALBUM).evaluate((album) => { album.parentElement!.innerHTML = ''; });
        await expect.poll(() => player.evaluate((video: any) => [!!video._jzsaPlyr, !!video._jzsaDisposePlayback])).toEqual([false, false]);
        const requests = google.requests.length;
        await page.waitForTimeout(1500);
        expect(google.requests.length).toBe(requests);
    });
});
