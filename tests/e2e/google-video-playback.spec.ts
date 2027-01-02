import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * Playback of Google's web renditions with the real player: one video in one rendition,
 * the frame that keeps the Referer from Google
 * without touching the page's own referrer policy, and what is left once the player
 * stops or is discarded. Google's video URLs are answered with small local videos:
 * H.264 with sound for 720p, another one for 1080p.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const PLAYER = `${ALBUM} .swiper-slide-active video.jzsa-video-player`;
/** The frame that a Google video plays in. */
const FRAME = '.swiper-slide-active .jzsa-video-frame';
const inFrame = (page: Page, album = ALBUM) => page.frameLocator(`${album} ${FRAME}`);
const NEXT_PLAYER = `${ALBUM} video.jzsa-video-player[src*="jzsa-e2e-video-two"]`;
const VIDEO_720P = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));

/** Referer headers a visitor's browser sends to this site and to another one. */
type Sent = { own: 'none' | 'origin' | 'full'; other: 'none' | 'origin' | 'full' };
/** Entries are "name=rendition": requested, not available, and requested with a Referer. */
type Google = { requests: string[]; missing: Set<string>; refused: string[] };

/**
 * Answer Google's video URLs, with byte ranges, and note which renditions are requested.
 * Like Google, refuse a web rendition (not the original) to a request with a Referer.
 */
async function serveGoogleVideos(page: Page): Promise<Google> {
    const google: Google = { requests: [], missing: new Set(), refused: [] };
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
        google.requests.push(`${name}=${rendition}`);
        if (rendition !== 'dv' && (await route.request().allHeaders()).referer) {
            google.refused.push(`${name}=${rendition}`);
            await route.fulfill({ status: 403, body: '' });
            return;
        }
        if (google.missing.has(`${name}=${rendition}`)) {
            await route.fulfill({ status: 404, body: '' });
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
    return google;
}

async function refererOf(page: Page, url: string): Promise<string> {
    const [request] = await Promise.all([
        page.waitForRequest(url),
        page.evaluate((target) => { fetch(target).catch(() => {}); }, url),
    ]);
    return (await request.allHeaders()).referer || '';
}

/** Referer that a request to another site would carry right now. */
async function crossSiteReferer(page: Page): Promise<string> {
    return refererOf(page, `https://other.example/${Math.random()}`);
}

/** What requests to this site and to another site carry right now. */
async function sentReferers(page: Page): Promise<Sent> {
    const origin = new URL(page.url()).origin;
    const kind = (referer: string) => (!referer ? 'none' : referer.replace(/\/$/, '') === origin ? 'origin' : 'full');
    return {
        own: kind(await refererOf(page, `${origin}/jzsa-e2e-echo-${Math.random()}`)),
        other: kind(await crossSiteReferer(page)),
    };
}

/** Send the fixture page with this response header. */
async function sendHeader(page: Page, name: string, value: string): Promise<void> {
    await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname) && url.host !== 'other.example', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), [name]: value } });
    });
}

/** A real click on the play button, as browsers ask for before a video with sound may start. */
async function play(page: Page): Promise<void> {
    await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await resume(page);
    await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
}

/** Paused part way it goes on with its control bar; the big button is only for the start. */
async function resume(page: Page): Promise<void> {
    if (await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper.jzsa-video-paused`).count()) {
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
    } else {
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
    }
}

async function pause(page: Page): Promise<void> {
    await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
    await expect(page.locator(PLAYER)).toHaveJSProperty('paused', true);
}

/** The album holds a video, a photo and another video. */
async function showVideoTwo(page: Page): Promise<void> {
    for (const slide of [2, 3]) {
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText(`${slide} / 3`);
    }
    await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-two/);
}

/** Answer the request for fresh album URLs with this address for the first video. */
async function refreshFirstVideoTo(page: Page, name: string): Promise<void> {
    const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
    photos[0].video = photos[0].video.replace('jzsa-e2e-video-one', name);
    await page.route('**/admin-ajax.php', async (route) => {
        if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
        await route.fulfill({ json: { success: true, data: { photos } } });
    });
}

const timeOf = (page: Page) => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime);

async function waitForPlaying(page: Page): Promise<void> {
    await expect.poll(() => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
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
    // A Retina screen: the fixture's small sliders then need 720p (a 1x screen gets 360p there).
    test.use({ deviceScaleFactor: 2 });

    let google: Google;

    test.beforeEach(async ({ page }) => {
        google = await serveGoogleVideos(page);
        await page.route('https://other.example/**', (route) => route.fulfill({ status: 204 }));
        await page.route('**/jzsa-e2e-echo-*', (route) => route.fulfill({ status: 204 }));
    });

    test.afterEach(() => { expect(google.refused).toEqual([]); });

    test('plays one 720p video in its own frame and leaves the referrer policy alone @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        expect(before).not.toBe('');

        await play(page);
        expect(await crossSiteReferer(page)).toBe(before);
        await waitForPlaying(page);
        // One player with its sound: no second, silent copy in another rendition.
        expect(await inFrame(page).locator('video').evaluateAll((videos) =>
            videos.map((video) => [(video as HTMLVideoElement).muted, (video as HTMLVideoElement).videoHeight]))).toEqual([[false, 720]]);

        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 13; });
        await page.waitForTimeout(1000);
        expect(await inFrame(page).locator('video').count()).toBe(1);
        expect(await crossSiteReferer(page)).toBe(before);
        // Only the 720p rendition; WebKit's test route has no ranges, so a seek may ask it again.
        expect([...new Set(google.requests.filter((key) => key.startsWith('jzsa-e2e-video-one=')))]).toEqual(['jzsa-e2e-video-one=m22']);
    });

    for (const [policy, own, other] of [
        ['', 'full', 'origin'],
        ['no-referrer', 'none', 'none'],
        ['same-origin', 'full', 'none'],
        ['origin', 'origin', 'origin'],
        ['strict-origin', 'origin', 'origin'],
        ['strict-origin-when-cross-origin', 'full', 'origin'],
    ] as const) {
        test(`the header "${policy}" counts unchanged before, during and after playback @cross-browser`, async ({ page }) => {
            if (policy) await sendHeader(page, 'referrer-policy', policy);
            await gotoFixture(page, FIXTURE_URL);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            expect(await sentReferers(page)).toEqual({ own, other });

            await play(page);
            expect(await sentReferers(page)).toEqual({ own, other });
            await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 6; });
            expect(await sentReferers(page)).toEqual({ own, other });

            await pause(page);
            expect(await sentReferers(page)).toEqual({ own, other });
            await expect(page.locator('meta[name="referrer"]')).toHaveCount(0);
        });
    }

    test('plays on a page that forbids frames @cross-browser', async ({ page }) => {
        await sendHeader(page, 'content-security-policy', "frame-src 'none'; child-src 'none'");
        await gotoFixture(page, FIXTURE_URL);

        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
    });

    test('only the video that plays and the next one get a frame @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        await expect(page.locator('.jzsa-video-frame')).toHaveCount(0);
        expect(google.requests).toEqual([]);

        await play(page);
        await expect.poll(() => page.locator(NEXT_PLAYER).evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
        await expect(page.locator('.jzsa-video-frame')).toHaveCount(2);
        await pause(page);
        await resume(page);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        await expect(page.locator('.jzsa-video-frame')).toHaveCount(2);
    });

    test('a stopped video shows its poster, not its frame @cross-browser', async ({ page }) => {
        const frameShown = (wrapper: string) => page.locator(`${wrapper} .jzsa-video-frame`).evaluate((frame) => getComputedStyle(frame).visibility === 'visible');
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
        await expect(page.locator('.jzsa-video-frame')).toHaveCount(2);
        // The one that plays shows its frame; the next one, ready but not started, its poster.
        expect(await frameShown(`${ALBUM} .swiper-slide-active`)).toBe(true);
        expect(await frameShown(`${ALBUM} .swiper-slide:has(video[src*="jzsa-e2e-video-two"])`)).toBe(false);

        // Leaving the video stops and rewinds it: its frame stays, out of sight.
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        const previous = `${ALBUM} .swiper-slide-prev`;
        await expect(page.locator(`${previous} .jzsa-video-frame`)).toHaveCount(1);
        await expect.poll(() => frameShown(previous)).toBe(false);
        // Played again, it shows its frame again.
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
        expect(await frameShown(`${ALBUM} .swiper-slide-active`)).toBe(true);
    });

    test('an original plays in the page itself, without a frame @cross-browser', async ({ page }) => {
        await page.addInitScript(() => {
            document.addEventListener('readystatechange', () => {
                document.getElementById('jzsa-e2e-video-inline')?.setAttribute('data-video-quality', 'original');
            });
        });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        await expect(page.locator(`${ALBUM} .jzsa-video-frame`)).toHaveCount(0);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=dv$/);
        expect(google.requests.filter((request) => /video-one=m/.test(request))).toEqual([]);
    });

    test('a policy that another script sets during playback wins afterwards', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await page.evaluate(() => {
            const tag = document.createElement('meta');
            tag.name = 'referrer';
            tag.content = 'no-referrer';
            document.head.appendChild(tag);
        });
        await pause(page);

        await page.waitForTimeout(300);
        expect(await sentReferers(page)).toEqual({ own: 'none', other: 'none' });
    });

    test('another source that replaces a playing video loads without a Referer @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        await play(page);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            video.src = video.src.replace('video-one', 'video-new');
            video.load();
        });

        await expect.poll(() => google.requests).toContain('jzsa-e2e-video-new=m22');
        expect(await crossSiteReferer(page)).toBe(before);
    });

    test('removing the album ends the video and its download @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        await play(page);
        await waitForPlaying(page);
        // The page keeps the videos: a handle to them would end with their frame.
        await page.locator(`${ALBUM} ${FRAME}`).evaluate((frame: HTMLIFrameElement) => {
            (window as any).kept = Array.from(frame.contentDocument!.querySelectorAll('video'));
        });
        // Paused, or without its media: WebKit leaves "paused" as it was when a frame ends.
        const stopped = () => page.evaluate(() => (window as any).kept.map((video: HTMLVideoElement) =>
            video.paused || video.currentTime === 0));
        expect(await stopped()).toEqual([false]);

        await page.locator(ALBUM).evaluate((album) => album.remove());

        await expect.poll(stopped).toEqual([true]);
        const requests = google.requests.length;
        await page.waitForTimeout(1500);
        expect(google.requests.length).toBe(requests);
        expect(await crossSiteReferer(page)).toBe(before);
    });

    test('a visitor who saves data gets neither 1080p nor the next video early', async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
        });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 })
            .toBeGreaterThan(5);

        expect(await inFrame(page).locator('video').count()).toBe(1);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=m37');
        await expect(page.locator(NEXT_PLAYER)).toHaveAttribute('preload', 'none');
        await expect(page.locator(NEXT_PLAYER)).toHaveJSProperty('readyState', 0);
    });

    test('loads the start of the next video ahead @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => page.locator(NEXT_PLAYER).evaluate((video: HTMLVideoElement) => video.readyState))
            .toBeGreaterThan(0);
    });

    test('loading ahead never downloads an original, and neither does a click @cross-browser', async ({ page, browserName }) => {
        test.setTimeout(60_000); // The click's own error may take up to its 45 s below.
        for (const rendition of ['m22', 'm37']) google.missing.add(`jzsa-e2e-video-two=${rendition}`);
        // One rendition fails without being missing, so the original stays out of it.
        await page.route(/jzsa-e2e-video-two=m18$/, (route) => {
            google.requests.push('jzsa-e2e-video-two=m18');
            return route.fulfill({ status: 500, body: '', headers: { 'access-control-allow-origin': '*' } });
        });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        // A failed load ahead tries no other rendition. WebKit gets no byte ranges from a
        // mocked route, so the playing video never counts as loaded and nothing loads ahead.
        if (browserName !== 'webkit') {
            await expect.poll(() => google.requests, { timeout: 10_000 }).toContain('jzsa-e2e-video-two=m22');
        }
        await page.waitForTimeout(1500);
        for (const rendition of ['m37', 'm18', 'dv']) {
            expect(google.requests).not.toContain(`jzsa-e2e-video-two=${rendition}`);
        }

        // A video element reports a missing rendition, a server error and a lost connection
        // alike: unless all renditions answer 404, the visitor gets the error to try again,
        // not a download of the original.
        await showVideoTwo(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect(page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`)).toHaveClass(/jzsa-plyr-error/, { timeout: 45_000 });
        expect(google.requests).not.toContain('jzsa-e2e-video-two=dv');
    });

    test('a video that breaks part way continues from the same moment @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        const player = page.locator(PLAYER);
        await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(4);
        const continuedAt = await player.evaluate((video: HTMLVideoElement) => new Promise<number>((resolve) => {
            // The connection breaks: the browser reports an error and the player loads again.
            const error = Object.getOwnPropertyDescriptor(video, 'error')!;
            Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
            video.dispatchEvent(new Event('error'));
            Object.defineProperty(video, 'error', error);
            video.addEventListener('playing', () => resolve(video.currentTime), { once: true });
        }));

        expect(continuedAt).toBeGreaterThan(3.5);
    });

    for (const how of ['its lightbox', 'its video'] as const) {
    test(`a video that breaks part way after another album played ${how} still continues @cross-browser`, async ({ page }) => {
        // A viewer switch stops every video on the page, a start every other one. The
        // error that a later playback reports is a real one and must reach the recovery.
        const other = page.locator('#jzsa-e2e-video-lightbox');
        await gotoFixture(page, FIXTURE_URL);
        if (how === 'its video') {
            await play(page);
        }
        await other.scrollIntoViewIfNeeded();
        await expect(other).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        if (how === 'its lightbox') {
            await other.hover();
            await other.locator('.swiper-button-lightbox').click();
            await expect(other).toHaveClass(/jzsa-lightbox-active/);
            await page.keyboard.press('Escape');
            await expect(other).not.toHaveClass(/jzsa-lightbox-active/);
        } else {
            await other.locator('.swiper-slide-active .plyr__control--overlaid').click();
            await expect(other).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
            await expect(page.locator(PLAYER)).toHaveJSProperty('paused', true);
        }
        await page.locator(ALBUM).scrollIntoViewIfNeeded();
        await play(page);
        const player = page.locator(PLAYER);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        const continuedAt = await player.evaluate((video: HTMLVideoElement) => new Promise<number>((resolve) => {
            const error = Object.getOwnPropertyDescriptor(video, 'error')!;
            Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
            video.dispatchEvent(new Event('error'));
            Object.defineProperty(video, 'error', error);
            video.addEventListener('playing', () => resolve(video.currentTime), { once: true });
            setTimeout(() => resolve(-1), 8000);
        }));

        expect(continuedAt).toBeGreaterThan(3.5);
    });
    }

    test('a video that stalls after a pause continues from the same moment @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await refreshFirstVideoTo(page, 'jzsa-e2e-video-fresh');
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        await pause(page);
        // The address has expired meanwhile. The first play waits for data and reports no
        // error (as Safari does); loaded again, the expired address answers with an error.
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const nativePlay = video.play;
            const nativeLoad = video.load;
            let loadedAgain = false;
            video.load = () => {
                loadedAgain = true;
                return nativeLoad.call(video);
            };
            // As in Safari, the play begins (its event fires) but never gets data.
            video.play = () => {
                if (loadedAgain) return nativePlay.call(video);
                video.dispatchEvent(new Event('play'));
                return new Promise(() => {});
            };
        });
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();

        // No data for the stall limit (10 s): the same address again, then fresh ones.
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-fresh/, { timeout: 16_000 });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3.9);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
    });

    test('a video set to its original plays it on the first click @cross-browser', async ({ page }) => {
        await page.route((url) => url.searchParams.get('pagename') === 'video-fixture', async (route) => {
            const response = await route.fetch();
            const body = (await response.text()).replace('id="jzsa-e2e-video-inline"', 'id="jzsa-e2e-video-inline" data-video-quality="original"');
            await route.fulfill({ response, body });
        });
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=dv/);
        expect(google.requests.filter((request) => /video-one=m/.test(request))).toEqual([]);
    });

    for (const how of ['the next slide', 'a pause', 'closing the lightbox'] as const) {
        test(`${how} during a recovery ends it for good @cross-browser`, async ({ page }) => {
            const inLightbox = how === 'closing the lightbox';
            const selector = inLightbox ? '#jzsa-e2e-video-lightbox' : ALBUM;
            const album = page.locator(selector);
            await gotoFixture(page, FIXTURE_URL);
            const photos = JSON.parse((await album.getAttribute('data-all-photos'))!);
            const first = /\/([^/=]+)=\w+$/.exec(photos.find((photo: { video?: string }) => photo.video).video)![1];
            for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`${first}=${rendition}`);
            for (const photo of photos) if (photo.video) photo.video = photo.video.replace(first, 'jzsa-e2e-video-fresh');
            let answer = () => {};
            const left = new Promise<void>((resolve) => { answer = resolve; });
            const asked = new Promise<void>((resolve) => {
                void page.route('**/admin-ajax.php', async (route) => {
                    if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
                    resolve();
                    await left;
                    await route.fulfill({ json: { success: true, data: { photos } } });
                });
            });
            await album.scrollIntoViewIfNeeded();
            await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            if (inLightbox) {
                await album.hover();
                await album.locator('.swiper-button-lightbox').click();
                await expect(album).toHaveClass(/jzsa-lightbox-active/);
            }
            await album.locator('.swiper-slide-active .plyr__control--overlaid').click();
            await asked;
            if (how === 'the next slide') {
                await page.locator(`${ALBUM} > .swiper-button-next`).click();
                await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText('2 / 3');
            } else if (inLightbox) {
                await page.keyboard.press('Escape');
                await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
            } else {
                await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
            }
            const answered = page.waitForResponse('**/admin-ajax.php');
            answer();
            await answered;
            await page.waitForTimeout(1000);

            expect(await page.locator('video.jzsa-video-player').evaluateAll(
                (videos) => videos.some((video) => (video as HTMLVideoElement).currentTime > 0),
            )).toBe(false);
            expect(google.requests.filter((request) => request.includes('video-fresh'))).toEqual([]);
            await expect(album.locator('.jzsa-video-loading')).toHaveCount(0);
        });
    }

    test('a late refusal of an earlier start does not disturb the next start of the same video @cross-browser', async ({ page }) => {
        let refreshes = 0;
        await page.route('**/admin-ajax.php', async (route) => {
            if ((route.request().postData() || '').includes('jzsa_refresh_urls')) refreshes++;
            await route.fallback();
        });
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        const button = page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`);
        await page.locator(PLAYER).evaluate((video: any) => {
            video.load(); // Its player comes first; the start below is that player's.
            let starts = 0;
            // Neither start gets going, and the first one is refused only during the second.
            video.play = () => new Promise((resolve, reject) => {
                if (++starts === 1) video.refuse = () => reject(new DOMException('interrupted', 'AbortError'));
            });
        });
        await button.click();
        await page.locator(PLAYER).evaluate((video: any) => video.pause()); // Ends that start.
        await button.click();
        await page.locator(PLAYER).evaluate((video: any) => video.refuse());
        await page.waitForTimeout(1000);

        expect(refreshes).toBe(0);
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-loading`)).toHaveCount(1);
    });

    test('fresh album URLs never come from the cache, where the expired address is @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
        const original = photos[0].video;
        const forced: string[] = [];
        await page.route('**/admin-ajax.php', async (route) => {
            const posted = new URLSearchParams(route.request().postData() || '');
            if (posted.get('action') !== 'jzsa_refresh_urls') return route.fallback();
            forced.push(posted.get('force_refresh')!);
            // Another visitor refreshed the album moments ago, and that address does not work either.
            const name = posted.get('force_refresh') === '1' ? 'jzsa-e2e-video-fresh' : 'jzsa-e2e-video-expired';
            photos[0].video = original.replace('jzsa-e2e-video-one', name);
            await route.fulfill({ json: { success: true, data: { photos } } });
        });
        for (const name of ['one', 'expired']) {
            for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-${name}=${rendition}`);
        }
        await play(page);

        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-fresh/);
        expect(forced).toEqual(['1']);
    });

    for (const [when, seekableAfter] of [['a moment later', 700], ['never', 1e9]] as const) {
        test(`a replaced source that can seek ${when} never hangs`, async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await play(page);
            await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
            const jumpedTo = await page.locator(PLAYER).evaluate((video: HTMLVideoElement, delay) => new Promise<number>((resolve) => {
                let loadedAt = 0;
                // What the video in the page hands over from the one in the frame.
                const real = Object.getOwnPropertyDescriptor(video, 'seekable')!;
                Object.defineProperty(video, 'seekable', { configurable: true, get: () => {
                    if (loadedAt && Date.now() - loadedAt > delay) return real.get!.call(video);
                    return { length: 0, start: () => 0, end: () => 0 };
                } });
                video.addEventListener('loadedmetadata', () => { loadedAt = Date.now(); }, true);
                video.addEventListener('timeupdate', () => {
                    if (!loadedAt) return;
                    if (video.currentTime > 3.5 && !video.seeking) resolve(video.currentTime);
                    video.dispatchEvent(new Event('progress')); // More of the file arrives.
                });
                // The connection breaks: the player loads another source.
                const error = Object.getOwnPropertyDescriptor(video, 'error')!;
                Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
                video.dispatchEvent(new Event('error'));
                Object.defineProperty(video, 'error', error);
            }), seekableAfter);
            // The source loaded again starts at its moment (the browser's own start position),
            // whatever the video in the page tells about seeking.
            expect(jumpedTo).toBeGreaterThan(4.5);
            await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        });
    }

    test('a start without its 720p plays the nearest lower rendition, never the original @cross-browser', async ({ page }) => {
        google.missing.add('jzsa-e2e-video-one=m22');
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m18$/);
        const time = await timeOf(page);
        await expect.poll(() => timeOf(page)).toBeGreaterThan(time + 1);
        // WebKit on macOS asks for a video twice, so compare the renditions, not the requests.
        expect([...new Set(google.requests.filter((key) => key.startsWith('jzsa-e2e-video-one=')))]).toEqual(['jzsa-e2e-video-one=m22', 'jzsa-e2e-video-one=m18']);
    });

    test('pause, seek, the next video and a return never play two sounds @cross-browser', async ({ page }) => {
        // The videos in the frames make the sound; the ones in the page only pass on their state.
        const sounding = () => page.evaluate(() => Array.from(document.querySelectorAll<HTMLIFrameElement>('.jzsa-video-frame'))
            .flatMap((frame) => Array.from(frame.contentDocument!.querySelectorAll('video')))
            .filter((video) => !video.paused && !video.muted).length);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await waitForPlaying(page);
        expect(await sounding()).toBe(1);

        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 9; });
        await expect.poll(() => timeOf(page)).toBeGreaterThan(9.2);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
        await expect.poll(sounding).toBe(0);
        const paused = await timeOf(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
        await expect.poll(() => timeOf(page)).toBeGreaterThan(paused + 0.3);
        expect(await sounding()).toBe(1);

        await showVideoTwo(page);
        expect(await sounding()).toBe(0);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
        expect(await sounding()).toBe(1);
    });

    test('closing the lightbox carries the video on with one sound, and leaves no other video playing @cross-browser', async ({ page }) => {
        // A playing video goes on from the same moment after a switch of viewer (3.0.8).
        const album = page.locator('#jzsa-e2e-video-lightbox');
        const player = album.locator('.swiper-slide-active video.jzsa-video-player');
        const playingInFrames = (muted: boolean) => album.locator('.jzsa-video-frame').evaluateAll((frames, wanted) => frames
            .flatMap((frame) => Array.from((frame as HTMLIFrameElement).contentDocument!.querySelectorAll('video')))
            .filter((video) => !video.paused && video.muted === wanted).length, muted);
        await gotoFixture(page, FIXTURE_URL);
        const before = await sentReferers(page);
        await album.scrollIntoViewIfNeeded();
        await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        await album.hover();
        await album.locator('.swiper-button-lightbox').click();
        await expect(album).toHaveClass(/jzsa-lightbox-active/);
        await album.locator('.swiper-slide-active .plyr__control--overlaid').click();
        await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
        const closedAt = await player.evaluate((video: HTMLVideoElement) => video.currentTime);

        await page.keyboard.press('Escape');
        await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
        await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 10_000 }).toBeGreaterThan(closedAt + 0.5);
        expect(await playingInFrames(false)).toBe(1);
        expect(await playingInFrames(true)).toBe(0);
        expect(await page.locator('video.jzsa-video-player').evaluateAll((videos) =>
            videos.filter((video) => !(video as HTMLVideoElement).paused).length)).toBe(1);
        expect(await sentReferers(page)).toEqual(before);
    });

    test('a slide change that keeps the same slide does not stop its video @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        // Swiper does this when a new size renumbers the slides of an endless slider.
        await page.locator(ALBUM).evaluate((album: any) => album.swiper.emit('slideChange'));
        const time = await timeOf(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(time + 0.5);
    });

    test.describe('on a touch screen', () => {
        test.use({ hasTouch: true });

        test('a tap on a playing video reaches the page, not the frame @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await play(page);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-touch-active/, { timeout: 10_000 });
            const box = (await page.locator(ALBUM).boundingBox())!;
            await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.2);
            // This is what shows the album's buttons.
            await expect(page.locator(ALBUM)).toHaveClass(/jzsa-touch-active/, { timeout: 2_000 });
        });
    });

    test('an album that leaves the page is discarded, one that is only moved is not @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        // Alone on the page: when the mouse enters another album, or one appears, the plugin
        // drops every slider that is out of the page at that moment.
        await page.locator('.jzsa-album, .jzsa-gallery-album').evaluateAll((albums, own) => albums.forEach((album) => {
            if (album.id !== own) album.remove();
        }), ALBUM.slice(1));
        const player = (await page.locator(PLAYER).elementHandle())!;
        await page.locator(ALBUM).evaluate((album) => {
            const parent = album.parentNode!;
            album.remove();
            setTimeout(() => parent.appendChild(album), 100);
        });
        await page.waitForTimeout(1500);
        expect(await player.evaluate((video: any) => [!!video._jzsaPlyr, video.hasAttribute('src')])).toEqual([true, true]);

        // Something else left the page almost a second before the album did.
        await page.locator(ALBUM).evaluate((album) => new Promise<void>((resolve) => {
            const parent = album.parentNode!;
            const other = parent.appendChild(document.createElement('p'));
            setTimeout(() => other.remove(), 50);
            setTimeout(() => album.remove(), 950);
            setTimeout(() => { parent.appendChild(album); resolve(); }, 1250);
        }));
        expect(await player.evaluate((video: any) => [!!video._jzsaPlyr, video.hasAttribute('src')])).toEqual([true, true]);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.muted = true; return video.play(); });
        const time = await timeOf(page);
        await expect.poll(() => timeOf(page)).toBeGreaterThan(time + 0.3);

        // Put back after its players have been discarded: it gets new ones.
        await page.locator(ALBUM).evaluate((album) => new Promise<void>((resolve) => {
            const parent = album.parentNode!;
            album.remove();
            setTimeout(() => { parent.appendChild(album); resolve(); }, 1600);
        }));
        expect(await player.evaluate((video: any) => [!!video._jzsaPlyr, video.isConnected])).toEqual([false, false]);
        await expect(page.locator(PLAYER)).toHaveCount(1);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
        const last = (await page.locator(PLAYER).elementHandle())!;

        // As the admin preview and page builders do.
        await page.locator(ALBUM).evaluate((album) => { album.parentElement!.innerHTML = ''; });
        await expect.poll(() => last.evaluate((video: any) =>
            [!!video._jzsaPlyr, !!video._jzsaRealVideo(), !!video._jzsaDisposePlayback])).toEqual([false, false, false]);
    });

    // The page keeps at most two frames of watched videos: the one playing and the one
    // before it. A frame that only loaded the next video ahead is not counted.
    test.describe('kept frames', () => {
        // One album on the screen at a time: a paused video on the screen keeps its frame
        // (video-rules.spec.ts), these are about the ones that do not.
        test.use({ viewport: { width: 1280, height: 320 } });
        const OTHER = '#jzsa-e2e-video-lightbox';
        const big = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active .plyr__control--overlaid`);
        const playerIn = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active video.jzsa-video-player`);
        const timeIn = (page: Page, album: string) => playerIn(page, album).evaluate((video: HTMLVideoElement) => video.currentTime);
        /** Frames on the whole page that hold a video that has played. */
        const watchedFrames = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLIFrameElement>('.jzsa-video-frame'))
            .filter((frame) => Array.from(frame.contentDocument?.querySelectorAll('video') || []).some((video) => video.played.length > 0))
            .map((frame) => `${frame.closest('.jzsa-album')!.id} ${frame.closest('.swiper-slide')!.querySelector('video.jzsa-video-player')!.getAttribute('src')!.replace(/.*jzsa-e2e-video-(\w+).*/, '$1')}`)
            .sort());
        const allFrames = (page: Page) => page.locator('.jzsa-video-frame').count();
        /** Every video frame on the page except one that only loaded a video ahead and never played it. */
        const keptFrames = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLIFrameElement>('.jzsa-video-frame'))
            .filter((frame) => {
                const owner = frame.closest('.swiper-slide')!.querySelector('video.jzsa-video-player') as any;
                const real = owner && owner._jzsaRealVideo && owner._jzsaRealVideo();
                // Loaded ahead and never played (the browser may have emptied it since, by a move).
                return !(owner && owner._jzsaPrefetched && (!real || real.played.length === 0));
            }).length);

        async function startIn(page: Page, album: string): Promise<void> {
            await page.locator(album).scrollIntoViewIfNeeded();
            await expect(page.locator(album)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            // Paused part way it goes on with its control bar; the big button is only for the start.
            if (await page.locator(`${album} .swiper-slide-active .jzsa-video-wrapper.jzsa-video-paused`).count()) {
                await page.locator(`${album} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            } else {
                await big(page, album).click();
            }
            await expect(page.locator(album)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
            await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(0.3);
        }

        async function slideTo(page: Page, album: string, video: 'one' | 'two'): Promise<void> {
            await page.locator(album).evaluate((element: any, index) => element.swiper.slideToLoop(index, 0), video === 'one' ? 0 : 2);
            await expect(playerIn(page, album)).toHaveAttribute('src', new RegExp(`video-${video}`));
        }

        test('many videos one after another keep two frames, the newest ones @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            const order: Array<[string, 'one' | 'two']> = [[ALBUM, 'one'], [ALBUM, 'two'], [OTHER, 'one'], [OTHER, 'two'], [ALBUM, 'one'], [OTHER, 'one']];
            const seen: string[] = [];
            for (const [album, video] of order) {
                await slideTo(page, album, video);
                await startIn(page, album);
                const name = `${album.slice(1)} ${video}`;
                seen.splice(seen.indexOf(name) >= 0 ? seen.indexOf(name) : seen.length, seen.indexOf(name) >= 0 ? 1 : 0);
                seen.unshift(name);
                expect(await watchedFrames(page)).toEqual(seen.slice(0, 2).sort());
                expect(await keptFrames(page)).toBe(2 - (seen.length === 1 ? 1 : 0));
                // Plus at most one video loaded ahead.
                expect(await allFrames(page)).toBeLessThanOrEqual(3);
            }
        });

        test('the video before comes back at once, in the frame it had @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            const frame = (await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`).elementHandle())!;
            await frame.evaluate((element: any) => { element._jzsaTestMark = true; });
            await startIn(page, OTHER);
            const requests = google.requests.length;
            // Paused in place by the other one: it goes on with its control bar.
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(0.3);
            expect(await frame.evaluate((element: any) => element.isConnected && element._jzsaTestMark)).toBe(true);
            expect(google.requests.slice(requests).filter((name) => name === 'jzsa-e2e-video-one=m22')).toEqual([]);
        });

        test('an older video loses its frame, keeps its player, and plays again in a new one @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            expect(await watchedFrames(page)).not.toContain(`${ALBUM.slice(1)} one`);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            // Paused where another video interrupted it (video-rules.spec.ts).
            expect(await playerIn(page, ALBUM).evaluate((video: any) => [!!video._jzsaPlyr, video.paused, video.currentTime > 0.3])).toEqual([true, true, true]);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-video-paused/);

            await startIn(page, ALBUM);
            // It goes on from its moment: poll until its new frame has played.
            await expect.poll(() => watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${OTHER.slice(1)} two`].sort());
        });

        test('a video paused part way stays paused there without its frame, and goes on from there @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await playerIn(page, ALBUM).evaluate((video: HTMLVideoElement) => { video.currentTime = 6; });
            await expect.poll(() => timeIn(page, ALBUM)).toBeGreaterThan(6.2);
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            const pausedAt = await timeIn(page, ALBUM);

            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            expect(await timeIn(page, ALBUM)).toBeCloseTo(pausedAt, 1);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-video-paused/);

            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(pausedAt + 0.3);
            expect(await timeIn(page, ALBUM)).toBeLessThan(pausedAt + 5);
            expect(await playerIn(page, OTHER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        });

        test('a video that still downloads loses its frame once another one starts @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            // Some browsers (Firefox) go on loading a paused video. Pretend this one does.
            await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`).evaluate((frame: HTMLIFrameElement) => {
                const video = frame.contentDocument!.querySelector('video')!;
                Object.defineProperty(video, 'networkState', { get: () => 2 });
                Object.defineProperty(video, 'buffered', { get: () => ({ length: 1, start: () => 0, end: () => 3 }) });
            });
            await startIn(page, OTHER);
            expect(await watchedFrames(page)).toEqual([`${OTHER.slice(1)} one`]);
            await expect(big(page, ALBUM)).toBeVisible();
        });

        test('resumed from the control bar, it closes the video before once that one has stopped and still downloads @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            await startIn(page, OTHER);
            await page.locator(`${OTHER} .swiper-slide-active .jzsa-video-frame`).evaluate((frame: HTMLIFrameElement) => {
                const video = frame.contentDocument!.querySelector('video')!;
                Object.defineProperty(video, 'networkState', { get: () => 2 });
                Object.defineProperty(video, 'buffered', { get: () => ({ length: 1, start: () => 0, end: () => 3 }) });
            });
            // Another way to start than the big button: the other video is still playing at play().
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect.poll(() => playerIn(page, OTHER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
            // Off the screen: on it, a paused video keeps its frame (video-rules.spec.ts).
            await page.locator(OTHER).evaluate((album) => window.scrollTo(0, album.getBoundingClientRect().bottom + window.scrollY + 50));
            await expect(page.locator(`${OTHER} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            expect(await keptFrames(page)).toBe(1);
        });

        test('a frame the browser emptied counts, and goes once it is too old @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            // What a move within the page does to a frame: a new, empty document (the player starts over).
            await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`).evaluate((frame: HTMLIFrameElement) => new Promise<void>((resolve) => {
                frame.addEventListener('load', () => resolve(), { once: true });
                frame.src = 'about:blank';
            }));
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            expect(await keptFrames(page)).toBe(2);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
        });

        test('quick clicks on three videos leave one playing and two frames @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            for (const album of [ALBUM, OTHER]) {
                await page.locator(album).scrollIntoViewIfNeeded();
                await expect(page.locator(album)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            }
            // Each click comes before the video before it has started.
            await big(page, ALBUM).click();
            await big(page, OTHER).click();
            await slideTo(page, ALBUM, 'two');
            await big(page, ALBUM).click();
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(0.3);
            await page.waitForTimeout(500);
            expect(await page.evaluate(() => Array.from(document.querySelectorAll<HTMLVideoElement>('video.jzsa-video-player'))
                .filter((video) => !video.paused).length)).toBe(1);
            expect(await keptFrames(page)).toBeLessThanOrEqual(2);

            // The same video again and again, and pause and play in quick turns.
            for (let i = 0; i < 5; i++) {
                await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            }
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect.poll(() => playerIn(page, ALBUM).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
            expect(await keptFrames(page)).toBeLessThanOrEqual(2);
        });

        test('a video that fails to play keeps the one watched before @cross-browser', async ({ page }) => {
            for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-two=${rendition}`);
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await page.locator(OTHER).scrollIntoViewIfNeeded();
            await big(page, OTHER).click();
            await expect(big(page, OTHER)).toHaveClass(/jzsa-plyr-error/, { timeout: 40_000 });
            expect(await keptFrames(page)).toBeLessThanOrEqual(2);
            // The one watched before is still there and comes back at once.
            await slideTo(page, OTHER, 'one');
            await expect(page.locator(`${OTHER} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(1);
            await startIn(page, OTHER);
        });

        test('a gallery that redraws its markup gives up its frames @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, OTHER);
            await startIn(page, ALBUM);
            // As the admin preview and page builders do.
            await page.locator(OTHER).evaluate((album) => { album.outerHTML = '<div id="jzsa-e2e-redrawn"></div>'; });
            await page.waitForTimeout(1300);
            await slideTo(page, ALBUM, 'two');
            await startIn(page, ALBUM);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${ALBUM.slice(1)} two`].sort());
            expect(await keptFrames(page)).toBe(2);
        });

        test('a video playing into the lightbox and back plays on in its own frame @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await startIn(page, OTHER);
            const frame = (await page.locator(`${OTHER} .swiper-slide-active .jzsa-video-frame`).elementHandle())!;
            const album = page.locator(OTHER);
            await album.hover();
            await album.locator('.swiper-button-lightbox').click();
            await expect(album).toHaveClass(/jzsa-lightbox-active/);
            await page.waitForTimeout(800);
            let time = await timeIn(page, OTHER);
            await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(time + 0.5);
            await page.keyboard.press('Escape');
            await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
            await page.waitForTimeout(800);
            time = await timeIn(page, OTHER);
            await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(time + 0.5);
            expect(await keptFrames(page)).toBe(2);
            expect(await frame.evaluate((element) => element.isConnected)).toBe(true);
        });

        test('a video playing into fullscreen and back plays on in its own frame @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, OTHER);
            await startIn(page, ALBUM);
            const frame = (await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`).elementHandle())!;
            await page.locator(ALBUM).hover();
            await page.locator(`${ALBUM} .swiper-button-fullscreen`).click();
            await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
            await page.waitForTimeout(800);
            let time = await timeIn(page, ALBUM);
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(time + 0.5);
            await page.evaluate(() => document.exitFullscreen()); // What Escape does.
            await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
            await page.waitForTimeout(800);
            time = await timeIn(page, ALBUM);
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(time + 0.5);
            expect(await keptFrames(page)).toBe(2);
            expect(await frame.evaluate((element) => element.isConnected)).toBe(true);
        });

        test('without its frame, a paused video still goes back to the start when the visitor moves on @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            expect(await timeIn(page, ALBUM)).toBeGreaterThan(0.3);

            await page.locator(`${ALBUM} > .swiper-button-next`).click();
            await page.locator(`${ALBUM} > .swiper-button-prev`).click();
            await expect(playerIn(page, ALBUM)).toHaveAttribute('src', /video-one/);
            expect(await timeIn(page, ALBUM)).toBe(0);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).not.toHaveClass(/jzsa-video-paused/);
            await expect(big(page, ALBUM)).toBeVisible();
        });

        test('an ended video without its frame plays again from the start @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await playerIn(page, ALBUM).evaluate((video: HTMLVideoElement) => { video.currentTime = video.duration - 0.5; });
            // At its end the player goes back to its start button.
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            await startIn(page, ALBUM);
            expect(await timeIn(page, ALBUM)).toBeLessThan(4);
        });

        test('a video without its frame never hears from its old one @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            const old = (await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`).evaluateHandle((frame: HTMLIFrameElement) =>
                frame.contentDocument!.querySelector('video')!))!;
            await startIn(page, OTHER);
            await slideTo(page, OTHER, 'two');
            await startIn(page, OTHER);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-frame`)).toHaveCount(0);
            await old.evaluate((video: HTMLVideoElement) => ['playing', 'timeupdate', 'error', 'ended'].forEach((type) => video.dispatchEvent(new Event(type))));
            await page.waitForTimeout(300);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing|jzsa-video-loading/);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`)).not.toHaveClass(/jzsa-plyr-error|jzsa-plyr-loading/);
            await expect(page.locator(OTHER)).toHaveClass(/jzsa-video-playing/);
        });

        test('the lightbox there and back keeps the count @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            const album = page.locator(OTHER);
            await album.scrollIntoViewIfNeeded();
            await album.hover();
            await album.locator('.swiper-button-lightbox').click();
            await expect(album).toHaveClass(/jzsa-lightbox-active/);
            await big(page, OTHER).click();
            await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(0.3);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${OTHER.slice(1)} one`].sort());
            await page.keyboard.press('Escape');
            await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
            await page.waitForTimeout(1000);
            await startIn(page, ALBUM);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${OTHER.slice(1)} one`].sort());
            await slideTo(page, ALBUM, 'two');
            await startIn(page, ALBUM);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${ALBUM.slice(1)} two`].sort());
        });

        test('a discarded album gives up its frame; one out of the page for a moment keeps its player @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, OTHER);
            await startIn(page, ALBUM);
            await page.locator(OTHER).evaluate((album) => album.remove());
            await page.waitForTimeout(1300);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`]);

            // Alone on the page (another album would drop a slider that is out of the page).
            await page.locator('.jzsa-album, .jzsa-gallery-album').evaluateAll((albums, own) => albums.forEach((album) => {
                if (album.id !== own) album.remove();
            }), ALBUM.slice(1));
            const player = (await playerIn(page, ALBUM).elementHandle())!;
            await page.locator(ALBUM).evaluate((album) => new Promise<void>((resolve) => {
                const parent = album.parentNode!;
                album.remove();
                setTimeout(() => { parent.appendChild(album); resolve(); }, 100);
            }));
            await page.waitForTimeout(1300);
            expect(await player.evaluate((video: any) => !!video._jzsaPlyr)).toBe(true);
            await slideTo(page, ALBUM, 'two');
            await startIn(page, ALBUM);
            await slideTo(page, ALBUM, 'one');
            await startIn(page, ALBUM);
            expect(await watchedFrames(page)).toEqual([`${ALBUM.slice(1)} one`, `${ALBUM.slice(1)} two`].sort());
        });
    });

    // Only one video plays on the page. Starting one stops every other one that plays
    // or still starts; leaving a video takes it back to the start; the visitor's own
    // pause keeps the moment; a switch of viewer carries a playing video on from the
    // same moment.
    test.describe('one video at a time', () => {
        const OTHER = '#jzsa-e2e-video-lightbox';
        const big = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active .plyr__control--overlaid`);
        const bar = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active .plyr__controls [data-plyr="play"]`);
        const playerIn = (page: Page, album: string) => page.locator(`${album} .swiper-slide-active video.jzsa-video-player`);
        const timeIn = (page: Page, album: string) => playerIn(page, album).evaluate((video: HTMLVideoElement) => video.currentTime);
        /** Videos that make a sound: the ones in the frames, or an original in the page. */
        const sounding = (page: Page) => page.evaluate(() => [
            ...Array.from(document.querySelectorAll<HTMLIFrameElement>('.jzsa-video-frame'))
                .flatMap((frame) => Array.from(frame.contentDocument?.querySelectorAll('video') || [])),
            // A video without a player has not played.
            ...Array.from(document.querySelectorAll<HTMLVideoElement>('video.jzsa-video-player')).filter((video: any) => video._jzsaRealVideo && !video._jzsaRealVideo()),
        ].filter((video) => !video.paused && !video.muted).length);

        async function ready(page: Page, album: string): Promise<void> {
            await page.locator(album).scrollIntoViewIfNeeded();
            await expect(page.locator(album)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        }

        async function startIn(page: Page, album: string): Promise<void> {
            await ready(page, album);
            await big(page, album).click();
            await expect(page.locator(album)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
            await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(0.3);
        }

        async function slideTo(page: Page, album: string, index: number): Promise<void> {
            await page.locator(album).evaluate((element: any, to) => element.swiper.slideToLoop(to, 0), index);
            await expect.poll(() => page.locator(album).evaluate((element: any) => element.swiper.realIndex)).toBe(index);
        }

        /**
         * Note every moment the video plays at from now on. A video that carries on from
         * the same moment never plays from the start in between.
         */
        async function watchPlaying(page: Page, player: string): Promise<() => Promise<number[]>> {
            await page.locator(player).evaluate((video: any) => {
                video._e2ePlayedAt = [];
                const note = () => { if (!video.paused) video._e2ePlayedAt.push(video.currentTime); };
                video.addEventListener('timeupdate', note);
                video.addEventListener('playing', note);
            });
            return () => page.locator(player).evaluate((video: any) => video._e2ePlayedAt);
        }

        for (const control of ['big button', 'control bar', 'script'] as const) {
            test(`a start from the ${control} pauses the video playing in another album where it is @cross-browser`, async ({ page }) => {
                await gotoFixture(page, FIXTURE_URL);
                await ready(page, ALBUM);
                if (control === 'control bar') {
                    // The bar shows once a video has played; this one was paused part way.
                    await startIn(page, OTHER);
                    await bar(page, OTHER).click();
                    await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', true);
                }
                await startIn(page, ALBUM);
                await ready(page, OTHER);
                const pausedAt = await timeIn(page, OTHER);
                if (control === 'big button') {
                    await big(page, OTHER).click();
                } else if (control === 'control bar') {
                    await bar(page, OTHER).click();
                } else {
                    // As viewer-video-autoplay or another script on the page does.
                    await playerIn(page, OTHER).evaluate((video: HTMLVideoElement) => { video.play().catch(() => {}); });
                }

                await expect(page.locator(OTHER)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
                await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(pausedAt + 0.3);
                await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
                // It keeps its moment and its picture there, with its control bar.
                const heldAt = await timeIn(page, ALBUM);
                expect(heldAt).toBeGreaterThan(0.3);
                await page.waitForTimeout(500);
                expect(await timeIn(page, ALBUM)).toBe(heldAt);
                await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-video-paused/);
                // Its picture there is a still, not its frame (Android paints a paused frame black).
                await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-still`)).toBeVisible();
                await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing/);
                expect(await sounding(page)).toBe(1);
            });
        }

        test('a video paused part way keeps its moment while another album plays, and goes back to the start once the visitor moves on @cross-browser', async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await startIn(page, ALBUM);
            await expect.poll(() => timeIn(page, ALBUM), { timeout: 10_000 }).toBeGreaterThan(1);
            await bar(page, ALBUM).click();
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            const pausedAt = await timeIn(page, ALBUM);

            await startIn(page, OTHER);
            await page.waitForTimeout(500);
            expect(await timeIn(page, ALBUM)).toBe(pausedAt);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-video-paused/);
            expect(await sounding(page)).toBe(1);

            await page.locator(`${ALBUM} > .swiper-button-next`).click();
            await page.locator(`${ALBUM} > .swiper-button-prev`).click();
            await expect(playerIn(page, ALBUM)).toHaveAttribute('src', /video-one/);
            expect(await timeIn(page, ALBUM)).toBe(0);
            await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).not.toHaveClass(/jzsa-video-paused/);
            // The one in the other album plays on.
            await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', false);
        });

        test('a start still pending ends for good once another album starts a video @cross-browser', async ({ page }) => {
            let release = () => {};
            const held = new Promise<void>((resolve) => { release = resolve; });
            let asked = false;
            await page.route(/jzsa-e2e-video-one=m22$/, async (route) => {
                asked = true;
                await held;
                await route.fallback();
            });
            await gotoFixture(page, FIXTURE_URL);
            await ready(page, ALBUM);
            await ready(page, OTHER);
            await slideTo(page, OTHER, 2);
            await big(page, ALBUM).click();
            await expect.poll(() => asked).toBe(true);
            await expect(page.locator(`${ALBUM} .jzsa-video-loading`)).not.toHaveCount(0);

            await big(page, OTHER).click();
            await expect(page.locator(OTHER)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
            release();
            await page.waitForTimeout(1500);

            await expect(page.locator(`${ALBUM} .jzsa-video-loading`)).toHaveCount(0);
            await expect(playerIn(page, ALBUM)).toHaveJSProperty('paused', true);
            expect(await timeIn(page, ALBUM)).toBe(0);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing/);
            await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', false);
            expect(await sounding(page)).toBe(1);
        });

        for (const viewer of ['lightbox', 'fullscreen'] as const) {
            test(`a video playing into the ${viewer} and back goes on from the same moment @cross-browser`, async ({ page }) => {
                const album = viewer === 'lightbox' ? OTHER : ALBUM;
                await gotoFixture(page, FIXTURE_URL);
                await startIn(page, album);
                await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(2);
                const playedAt = await watchPlaying(page, `${album} .swiper-slide-active video.jzsa-video-player`);

                for (const step of ['open', 'close']) {
                    const before = await timeIn(page, album);
                    if (viewer === 'lightbox' && step === 'open') {
                        await page.locator(album).hover();
                        await page.locator(`${album} .swiper-button-lightbox`).click();
                        await expect(page.locator(album)).toHaveClass(/jzsa-lightbox-active/);
                    } else if (viewer === 'lightbox') {
                        await page.keyboard.press('Escape');
                        await expect(page.locator(album)).not.toHaveClass(/jzsa-lightbox-active/);
                    } else if (step === 'open') {
                        await page.locator(album).hover();
                        await page.locator(`${album} .swiper-button-fullscreen`).click();
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
                    } else {
                        await page.evaluate(() => document.exitFullscreen()); // What Escape does.
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
                    }
                    await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(before + 0.5);
                    expect(Math.min(...(await playedAt()))).toBeGreaterThan(2 - 0.3);
                    expect(await sounding(page)).toBe(1);
                }
            });
        }

        for (const viewer of ['lightbox', 'fullscreen'] as const) {
            test(`a paused video stays paused at its moment into the ${viewer} and back @cross-browser`, async ({ page }) => {
                const album = viewer === 'lightbox' ? OTHER : ALBUM;
                await gotoFixture(page, FIXTURE_URL);
                await startIn(page, album);
                await expect.poll(() => timeIn(page, album), { timeout: 10_000 }).toBeGreaterThan(1.5);
                await page.locator(`${album} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
                await expect(playerIn(page, album)).toHaveJSProperty('paused', true);
                const moment = await timeIn(page, album);
                for (const step of ['open', 'close']) {
                    if (viewer === 'lightbox' && step === 'open') {
                        await page.locator(album).hover();
                        await page.locator(`${album} .swiper-button-lightbox`).click();
                        await expect(page.locator(album)).toHaveClass(/jzsa-lightbox-active/);
                    } else if (viewer === 'lightbox') {
                        await page.keyboard.press('Escape');
                        await expect(page.locator(album)).not.toHaveClass(/jzsa-lightbox-active/);
                    } else if (step === 'open') {
                        await page.locator(album).hover();
                        await page.locator(`${album} .swiper-button-fullscreen`).click();
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
                    } else {
                        await page.evaluate(() => document.exitFullscreen()); // What Escape does.
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
                    }
                    await page.waitForTimeout(1000);
                    await expect(playerIn(page, album)).toHaveJSProperty('paused', true);
                    expect(Math.abs((await timeIn(page, album)) - moment)).toBeLessThan(0.05);
                    // Its bar stays, as after the visitor's own pause (R4).
                    await expect(page.locator(album)).toHaveClass(/jzsa-video-paused/);
                    expect(await sounding(page)).toBe(0);
                }
            });
        }

        test('with viewer-video-autoplay a video paused part way stays paused when the lightbox opens and closes @cross-browser', async ({ page }) => {
            await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname), async (route) => {
                const response = await route.fetch();
                const body = (await response.text()).replace(/<div[^>]*id="jzsa-e2e-video-lightbox"[^>]*>/, (tag) => tag.replace('<div', '<div data-viewer-video-autoplay="true"'));
                await route.fulfill({ response, body });
            });
            await gotoFixture(page, FIXTURE_URL);
            await expect(page.locator(OTHER)).toHaveAttribute('data-viewer-video-autoplay', 'true');
            await startIn(page, OTHER);
            await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(1.5);
            await bar(page, OTHER).click();
            await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', true);
            const moment = await timeIn(page, OTHER);
            for (const step of ['open', 'close']) {
                if (step === 'open') {
                    await page.locator(OTHER).hover();
                    await page.locator(`${OTHER} .swiper-button-lightbox`).click();
                    await expect(page.locator(OTHER)).toHaveClass(/jzsa-lightbox-active/);
                } else {
                    await page.keyboard.press('Escape');
                    await expect(page.locator(OTHER)).not.toHaveClass(/jzsa-lightbox-active/);
                }
                await page.waitForTimeout(1000);
                await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await timeIn(page, OTHER)) - moment)).toBeLessThan(0.05);
                expect(await sounding(page)).toBe(0);
            }
        });

        for (const paused of [false, true]) {
            test(`a ${paused ? 'paused' : 'playing'} video from the lightbox into fullscreen and back keeps its moment @cross-browser`, async ({ page }) => {
                // The lightbox album as viewer="both" with lightbox-fullscreen="button" renders it:
                // a fullscreen button too, shown inside the lightbox.
                await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname), async (route) => {
                    const response = await route.fetch();
                    const body = (await response.text())
                        .replace(/<div[^>]*id="jzsa-e2e-video-lightbox"[^>]*>/, (tag) => tag
                            .replace('data-fullscreen-toggle="disabled"', 'data-fullscreen-toggle="button-only" data-lightbox-fullscreen="button"'))
                        .replace(/<button[^>]*class="swiper-button-lightbox"/, (button) => '<div class="swiper-button-fullscreen"></div>' + button);
                    await route.fulfill({ response, body });
                });
                await gotoFixture(page, FIXTURE_URL);
                await expect(page.locator(OTHER)).toHaveAttribute('data-lightbox-fullscreen', 'button');
                await startIn(page, OTHER);
                await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(1.5);
                if (paused) {
                    await page.locator(`${OTHER} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
                    await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', true);
                }
                const moment = await timeIn(page, OTHER);
                await page.locator(OTHER).hover();
                await page.locator(`${OTHER} .swiper-button-lightbox`).click();
                await expect(page.locator(OTHER)).toHaveClass(/jzsa-lightbox-active/);
                await page.waitForTimeout(800);
                for (const step of ['open', 'close']) {
                    const before = await timeIn(page, OTHER);
                    if (step === 'open') {
                        await page.locator(OTHER).hover();
                        await page.locator(`${OTHER} > .swiper-button-fullscreen`).click();
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
                    } else {
                        await page.evaluate(() => document.exitFullscreen()); // What Escape does.
                        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
                    }
                    if (paused) {
                        await page.waitForTimeout(1000);
                        await expect(playerIn(page, OTHER)).toHaveJSProperty('paused', true);
                        expect(Math.abs((await timeIn(page, OTHER)) - moment)).toBeLessThan(0.05);
                        expect(await sounding(page)).toBe(0);
                    } else {
                        // The switch stops it and starts it again (roadmap 052): wait for that, then it goes on.
                        await expect.poll(() => sounding(page), { timeout: 10_000 }).toBe(1);
                        const resumed = await timeIn(page, OTHER);
                        expect(resumed).toBeGreaterThan(before - 0.3);
                        await expect.poll(() => timeIn(page, OTHER), { timeout: 10_000 }).toBeGreaterThan(resumed + 0.5);
                        expect(await sounding(page)).toBe(1);
                    }
                }
            });
        }

        test.describe('in a gallery', () => {
            const GALLERY_URL = '/?pagename=video-gallery-fixture';
            const GALLERY = '.jzsa-gallery-album';
            const TILE = `${GALLERY} .jzsa-gallery-item-video`;
            const TILE_PLAYER = `${TILE} >> nth=0 >> video.jzsa-video-player`;
            const VIEWER_PLAYER = '.jzsa-gallery-slideshow .swiper-slide-active video.jzsa-video-player';
            const tileTime = (page: Page) => page.locator(TILE_PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime);
            const viewerTime = (page: Page) => page.locator(VIEWER_PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime);

            test('a video playing in its tile goes on in the viewer and back in the tile from the same moment @cross-browser', async ({ page }) => {
                await gotoFixture(page, GALLERY_URL);
                await ready(page, GALLERY);
                await page.locator(TILE).first().locator('.plyr__control--overlaid').click();
                await expect.poll(() => tileTime(page), { timeout: 10_000 }).toBeGreaterThan(2);
                const tilePlayedAt = await watchPlaying(page, TILE_PLAYER);

                const before = await tileTime(page);
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                await expect(page.locator(VIEWER_PLAYER)).toHaveAttribute('src', /video-one/);
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(before + 0.5);
                const viewerPlayedAt = await watchPlaying(page, VIEWER_PLAYER);
                await expect.poll(async () => (await viewerPlayedAt()).length, { timeout: 5_000 }).toBeGreaterThan(0);
                expect(Math.min(...(await viewerPlayedAt()))).toBeGreaterThan(before - 0.3);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                expect(await sounding(page)).toBe(1);

                const inViewer = await viewerTime(page);
                await page.keyboard.press('Escape');
                await expect(page.locator('.jzsa-lightbox-backdrop.jzsa-lightbox-visible')).toHaveCount(0);
                await expect.poll(() => tileTime(page), { timeout: 10_000 }).toBeGreaterThan(inViewer + 0.5);
                const sinceTile = (await tilePlayedAt()).filter((time) => time > before + 0.5 || time < 0.5);
                expect(Math.min(...sinceTile)).toBeGreaterThan(inViewer - 0.3);
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                expect(await sounding(page)).toBe(1);
            });

            for (const close of ['its button', 'the browser']) {
            test(`a video playing in the fullscreen viewer goes on in its tile when ${close} closes it @cross-browser`, async ({ page }) => {
                await galleryAs(page, { fullscreen: true });
                await page.locator(TILE).first().locator('.plyr__control--overlaid').click();
                await expect.poll(() => tileTime(page), { timeout: 10_000 }).toBeGreaterThan(2);
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
                const before = await tileTime(page);
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(before + 0.5);

                const inViewer = await viewerTime(page);
                if (close === 'its button') await page.locator('.jzsa-gallery-slideshow .swiper-button-fullscreen').click();
                else await page.evaluate(() => document.exitFullscreen());
                await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
                await expect.poll(() => tileTime(page), { timeout: 10_000 }).toBeGreaterThan(inViewer + 0.5);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', false);
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                expect(await sounding(page)).toBe(1);
            });
            }

            const VIEWER_WRAPPER = '.jzsa-gallery-slideshow .swiper-slide-active .jzsa-video-wrapper';
            const TILE_WRAPPER = `${TILE} >> nth=0 >> .jzsa-video-wrapper`;
            const ICLOUD = 'https://cvws.icloud-content.com/B/jzsa-e2e/video-one.mp4';
            // The gallery fixture, with viewer-video-autoplay="true" or its first video from iCloud
            // (played by the page's own video element, without a frame).
            async function galleryAs(page: Page, { autoplay = false, icloud = false, fullscreen = false } = {}): Promise<void> {
                await page.route((url) => /video-gallery-fixture/.test(url.search), async (route) => {
                    const response = await route.fetch();
                    let body = await response.text();
                    // The viewer as fullscreen instead of the lightbox.
                    if (fullscreen) body = body.replace('data-lightbox-toggle="button-only"', 'data-lightbox-toggle="disabled"').replace('data-fullscreen-toggle="disabled"', 'data-fullscreen-toggle="button-only"');
                    if (autoplay) body = body.replace(/<div([^>]*class="[^"]*jzsa-gallery-album)/, '<div data-viewer-video-autoplay="true"$1');
                    if (icloud) body = body.split('https:\\/\\/lh3.googleusercontent.com\\/jzsa-e2e-video-one=dv').join(ICLOUD.replace(/\//g, '\\/'));
                    await route.fulfill({ response, body });
                });
                if (icloud) {
                    await page.route(`${ICLOUD}**`, async (route) => {
                        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
                        const from = Number(range[1]);
                        const to = range[2] ? Number(range[2]) : VIDEO_720P.length - 1;
                        await route.fulfill({
                            status: 206,
                            body: VIDEO_720P.subarray(from, to + 1),
                            contentType: 'video/mp4',
                            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${VIDEO_720P.length}` },
                        }).catch(() => {});
                    });
                }
                await gotoFixture(page, GALLERY_URL);
                await ready(page, GALLERY);
                if (icloud) await expect(page.locator(TILE_PLAYER)).toHaveAttribute('src', ICLOUD);
            }
            async function pauseTileAt(page: Page): Promise<number> {
                await page.locator(TILE).first().locator('.plyr__control--overlaid').click();
                await expect.poll(() => tileTime(page), { timeout: 10_000 }).toBeGreaterThan(2);
                await page.locator(TILE).first().locator('.plyr__controls [data-plyr="play"]').click();
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                return tileTime(page);
            }
            async function openViewer(page: Page): Promise<void> {
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                await expect(page.locator(VIEWER_PLAYER)).toHaveAttribute('src', /video-one/);
                await page.waitForTimeout(1000);
            }
            async function closeViewer(page: Page): Promise<void> {
                await page.keyboard.press('Escape');
                await expect(page.locator('.jzsa-lightbox-backdrop.jzsa-lightbox-visible')).toHaveCount(0);
                await page.waitForTimeout(1000);
            }

            for (const icloud of [false, true]) {
            test(`a ${icloud ? 'iCloud' : 'Google'} video paused in its tile is paused at the same moment in the viewer, with its bar @cross-browser`, async ({ page }) => {
                await galleryAs(page, { icloud });
                const moment = await pauseTileAt(page);
                await openViewer(page);
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await viewerTime(page)) - moment)).toBeLessThan(0.05);
                await expect(page.locator(VIEWER_WRAPPER)).toHaveClass(/jzsa-video-paused/);
                // Not loaded yet: the bar shows the album's length, not 00:00.
                await expect(page.locator(`${VIEWER_WRAPPER} .plyr__time--duration`)).toHaveText('00:14');
                expect(await sounding(page)).toBe(0);
                // Play there goes on from that moment.
                await page.locator(`${VIEWER_WRAPPER} .plyr__controls [data-plyr="play"]`).click();
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(moment + 0.5);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                if (!icloud) expect(await sounding(page)).toBe(1); // iCloud plays in the page's own element.
            });

            test(`a ${icloud ? 'iCloud' : 'Google'} video paused in the viewer is paused at the same moment in its tile, with its bar @cross-browser`, async ({ page }) => {
                await galleryAs(page, { icloud });
                await openViewer(page);
                await page.locator(`${VIEWER_WRAPPER} .plyr__control--overlaid`).click();
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(2);
                await page.locator(`${VIEWER_WRAPPER} .plyr__controls [data-plyr="play"]`).click();
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                const moment = await viewerTime(page);
                await closeViewer(page);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await tileTime(page)) - moment)).toBeLessThan(0.05);
                await expect(page.locator(TILE_WRAPPER)).toHaveClass(/jzsa-video-paused/);
                expect(await sounding(page)).toBe(0);
            });

            }

            // The viewer's other videos, by media index: none of them may take the paused moment.
            const otherViewerVideos = (page: Page) => page.locator('.jzsa-gallery-slideshow video.jzsa-video-player').evaluateAll((videos: HTMLVideoElement[]) =>
                videos.filter((video) => !/video-one/.test(video.getAttribute('src') || '')).map((video) => [video.currentTime > 0.05, video.closest('.jzsa-video-wrapper')!.classList.contains('jzsa-video-paused'), video.paused]));

            test('a paused tile moment goes to its own video only, when the visitor moves on in the viewer at once @cross-browser', async ({ page }) => {
                await galleryAs(page);
                const moment = await pauseTileAt(page);
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                // On to the album's second video before the handoff step, once the viewer is open:
                // Swiper settles on the opened slide a frame or two after the fullscreen resize.
                const early = await page.locator('.jzsa-gallery-slideshow').evaluate((el: any) => new Promise<boolean>((done) => {
                    const frames = (n: number, then: () => void) => (n ? requestAnimationFrame(() => frames(n - 1, then)) : then());
                    const go = () => frames(3, () => {
                        const handedOver = !!el.querySelector('.swiper-slide-active .jzsa-video-paused');
                        el.swiper.slideTo(3, 0);
                        done(!handedOver);
                    });
                    const open = () => document.fullscreenElement === el || el.matches('.jzsa-pseudo-fullscreen, .jzsa-lightbox-active');
                    const wait = () => (open() ? go() : requestAnimationFrame(wait));
                    wait();
                }));
                // Where the browser opens the viewer only after the handoff step (WebKit here),
                // the visitor cannot get there first: nothing to check.
                if (!early) {
                    test.info().annotations.push({ type: 'note', description: 'viewer opened after the handoff step' });
                    return;
                }
                await page.waitForTimeout(1200);
                await expect(page.locator(VIEWER_PLAYER)).toHaveAttribute('src', /video-two/);
                expect((await otherViewerVideos(page)).every(([moved, barred, paused]) => !moved && !barred && paused)).toBe(true);
                expect(await sounding(page)).toBe(0);
                expect(Math.abs((await tileTime(page)) - moment)).toBeLessThan(0.05);
            });

            test('a viewer video left after its paused moment arrived goes back to its start, with the big button @cross-browser', async ({ page }) => {
                await galleryAs(page);
                await pauseTileAt(page);
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                await expect(page.locator(VIEWER_WRAPPER)).toHaveClass(/jzsa-video-paused/);
                // Moved on and back, as with the arrows: leaving a video takes it back to its start.
                const viewer = page.locator('.jzsa-gallery-slideshow');
                const index = await viewer.evaluate((el: any) => el.swiper.activeIndex);
                await viewer.evaluate((el: any, i) => el.swiper.slideTo(i + 1, 0), index);
                await page.waitForTimeout(300);
                await viewer.evaluate((el: any, i) => el.swiper.slideTo(i, 0), index);
                await page.waitForTimeout(800);
                await expect(page.locator(VIEWER_PLAYER)).toHaveAttribute('src', /video-one/);
                expect(await viewerTime(page)).toBe(0);
                await expect(page.locator(VIEWER_WRAPPER)).not.toHaveClass(/jzsa-video-paused/);
                await expect(page.locator(`${VIEWER_WRAPPER} .plyr__control--overlaid`)).toBeVisible();
            });

            test('a paused tile stays where it was when the viewer closes at once @cross-browser', async ({ page }) => {
                await galleryAs(page);
                const moment = await pauseTileAt(page);
                await page.locator(TILE).first().hover();
                await page.locator(TILE).first().locator('.jzsa-gallery-thumb-fs-btn').click();
                await page.keyboard.press('Escape');
                await expect(page.locator('.jzsa-lightbox-backdrop.jzsa-lightbox-visible')).toHaveCount(0);
                await page.waitForTimeout(1200);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await tileTime(page)) - moment)).toBeLessThan(0.05);
                await expect(page.locator(TILE_WRAPPER)).toHaveClass(/jzsa-video-paused/);
                expect(await sounding(page)).toBe(0);
                // Open again on the second video: it starts at its beginning.
                await page.locator(TILE).nth(1).hover();
                await page.locator(TILE).nth(1).locator('.jzsa-gallery-thumb-fs-btn').click();
                await page.waitForTimeout(1200);
                await expect(page.locator(VIEWER_PLAYER)).toHaveAttribute('src', /video-two/);
                expect(await viewerTime(page)).toBe(0);
                await expect(page.locator(VIEWER_WRAPPER)).not.toHaveClass(/jzsa-video-paused/);
            });

            test('a moment paused in the viewer goes back to its own tile only, also when the visitor at once opens another tile @cross-browser', async ({ page }) => {
                await galleryAs(page);
                await openViewer(page);
                await page.locator(`${VIEWER_WRAPPER} .plyr__control--overlaid`).click();
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(2);
                await page.locator(`${VIEWER_WRAPPER} .plyr__controls [data-plyr="play"]`).click();
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                const moment = await viewerTime(page);
                await page.keyboard.press('Escape');
                // Before the tile's handoff step: the second video's tile, started at once.
                await page.locator(TILE).nth(1).locator('.plyr__control--overlaid').click();
                await page.waitForTimeout(1200);
                const tiles = page.locator(`${TILE} video.jzsa-video-player`);
                expect(Math.abs((await tiles.nth(0).evaluate((video: HTMLVideoElement) => video.currentTime)) - moment)).toBeLessThan(0.05);
                await expect(tiles.nth(0)).toHaveJSProperty('paused', true);
                await expect.poll(() => tiles.nth(1).evaluate((video: HTMLVideoElement) => !video.paused), { timeout: 10_000 }).toBe(true);
                expect(await sounding(page)).toBe(1);
            });

            test('with viewer-video-autoplay a tile paused part way stays paused in the viewer and after it @cross-browser', async ({ page }) => {
                await galleryAs(page, { autoplay: true });
                const moment = await pauseTileAt(page);
                await openViewer(page);
                await expect(page.locator(VIEWER_PLAYER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await viewerTime(page)) - moment)).toBeLessThan(0.05);
                expect(await sounding(page)).toBe(0);
                await closeViewer(page);
                await expect(page.locator(TILE_PLAYER)).toHaveJSProperty('paused', true);
                expect(Math.abs((await tileTime(page)) - moment)).toBeLessThan(0.05);
                expect(await sounding(page)).toBe(0);
            });

            test('with viewer-video-autoplay an untouched tile video still starts in the viewer @cross-browser', async ({ page }) => {
                await galleryAs(page, { autoplay: true });
                await openViewer(page);
                await expect.poll(() => viewerTime(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
                expect(await sounding(page)).toBe(1);
            });

            test('the endless slider takes a video round the end and back, and plays it again from the start @cross-browser', async ({ page }) => {
                const SLIDER = '.jzsa-album[data-mode="slider"]:not(.jzsa-gallery-slideshow)';
                await gotoFixture(page, GALLERY_URL);
                await startIn(page, SLIDER);
                const player = (await playerIn(page, SLIDER).elementHandle())!;
                // Past the first slide backwards: Swiper moves slides from the end to the front.
                await page.locator(`${SLIDER} > .swiper-button-prev`).click();
                await expect.poll(() => page.locator(SLIDER).evaluate((element: any) => [element.swiper.realIndex, element.swiper.animating])).toEqual([3, false]);
                expect(await sounding(page)).toBe(0);
                await page.locator(`${SLIDER} > .swiper-button-next`).click();
                await expect.poll(() => page.locator(SLIDER).evaluate((element: any) => element.swiper.realIndex)).toBe(0);
                expect(await player.evaluate((video) => video.closest('.swiper-slide')!.classList.contains('swiper-slide-active'))).toBe(true);
                expect(await timeIn(page, SLIDER)).toBe(0);

                await big(page, SLIDER).click();
                await expect.poll(() => timeIn(page, SLIDER), { timeout: 10_000 }).toBeGreaterThan(0.5);
                expect(await sounding(page)).toBe(1);
                expect(await page.locator(`${SLIDER} video.jzsa-video-player`).count()).toBe(2);
            });
        });
    });
});
