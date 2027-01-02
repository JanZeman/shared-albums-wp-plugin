import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * Recovery of a video that fails (Step 3): one regression test for each defect the
 * recovery review confirmed. The browser itself waits out gaps in the connection; the
 * player only steps in on an error or when no data comes for too long, keeps the
 * rendition and the moment once the video has played, never falls back to the original,
 * ends its work for good with the session (pause, stop, new start), gives up after a
 * bounded number of attempts, and then plays nothing under its error.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const PLAYER = `${ALBUM} .swiper-slide-active video.jzsa-video-player`;
const BIG = `${ALBUM} .swiper-slide-active .plyr__control--overlaid`;
const VIDEO_720P = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));

type Google = { requests: string[]; missing: Set<string>; broken: Set<string>; held: Set<string>; release: () => void };

/** Google's video URLs, with byte ranges; requests for a held name wait until released. */
async function serveGoogleVideos(page: Page): Promise<Google> {
    let release = () => {};
    let released = new Promise<void>((done) => { release = done; });
    const google: Google = { requests: [], missing: new Set(), broken: new Set(), held: new Set(), release: () => release() };
    google.release = () => { release(); released = new Promise<void>((done) => { release = done; }); };
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
        const key = `${name}=${rendition}`;
        google.requests.push(key);
        if (google.held.has(name)) {
            await released;
        }
        if (google.missing.has(key) || google.broken.has(key)) {
            // Google lets the page read these answers.
            await route.fulfill({ status: google.missing.has(key) ? 404 : 500, body: '', headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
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
        }).catch(() => {});
    });
    return google;
}

/** Answer the request for fresh album URLs with this address for the first video. */
async function refreshFirstVideoTo(page: Page, name: string): Promise<{ count: () => number }> {
    const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
    photos[0].video = photos[0].video.replace('jzsa-e2e-video-one', name);
    let count = 0;
    await page.route('**/admin-ajax.php', async (route) => {
        if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
        count++;
        await route.fulfill({ json: { success: true, data: { photos } } });
    });
    return { count: () => count };
}

async function ready(page: Page): Promise<void> {
    await gotoFixture(page, FIXTURE_URL);
    await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
}

async function play(page: Page): Promise<void> {
    await page.locator(BIG).click();
    await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
}

const timeOf = (page: Page) => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.currentTime);

/** The browser reports that the connection broke (MediaError 2, as Chromium and Firefox do part way). */
async function breakConnection(page: Page): Promise<void> {
    await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
        const error = Object.getOwnPropertyDescriptor(video, 'error');
        Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
        video.dispatchEvent(new Event('error'));
        if (error) {
            Object.defineProperty(video, 'error', error);
        } else {
            delete (video as any).error;
        }
    });
}

/**
 * Data that comes at `speed` seconds of video per second, from 0.3 s after each new source,
 * as the video element reports it (the real data is held back meanwhile).
 */
async function slowData(page: Page, speed: number): Promise<void> {
    await page.locator(PLAYER).evaluate((video: HTMLVideoElement, speed) => {
        const buffered = Object.getOwnPropertyDescriptor(video, 'buffered');
        const duration = Object.getOwnPropertyDescriptor(video, 'duration');
        let src = '';
        let from = 0;
        Object.defineProperty(video, 'duration', { configurable: true, get: () => 14 });
        Object.defineProperty(video, 'buffered', {
            configurable: true,
            get: () => {
                const now = performance.now();
                if (video.getAttribute('src') !== src) {
                    src = video.getAttribute('src') || '';
                    from = now + 300;
                }
                const end = Math.max(0, ((now - from) / 1000) * speed);
                return { length: end > 0 ? 1 : 0, start: () => 0, end: () => end };
            },
        });
        (window as any).jzsaE2eRealData = () => {
            for (const [name, own] of [['buffered', buffered], ['duration', duration]] as const) {
                if (own) { Object.defineProperty(video, name, own); } else { delete (video as any)[name]; }
            }
        };
    }, speed);
}

const CONTROLS_STYLES = ['classic', 'outline', 'soft', 'circular'];

/** What the big button shows in every controls style: triangle, ring, retry arrow. */
async function buttonLooks(page: Page): Promise<Record<string, { triangle: boolean; ring: boolean; retry: boolean; size: string }>> {
    const looks: Record<string, { triangle: boolean; ring: boolean; retry: boolean; size: string }> = {};
    for (const style of CONTROLS_STYLES) {
        await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
        looks[style] = await page.locator(BIG).evaluate((button) => {
            const shown = (el: Element | null) => !!el && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
            const before = getComputedStyle(button, '::before');
            const after = getComputedStyle(button, '::after');
            const plyrIcon = button.querySelector('svg:not(.jzsa-video-retry-icon)');
            return {
                triangle: shown(plyrIcon) || (before.display !== 'none' && before.content !== 'none' && before.visibility !== 'hidden'),
                ring: after.content !== 'none' && after.display !== 'none',
                retry: shown(button.querySelector('.jzsa-video-retry-icon')),
                size: `${(button as HTMLElement).offsetWidth}x${(button as HTMLElement).offsetHeight}`, // Layout size, not the breathing scale.
            };
        });
    }
    return looks;
}

/** How far the middle of an icon in the big button is from the button's middle, in px, in every style; and its size. */
async function iconCentering(page: Page, icon: string): Promise<Record<string, { dx: number; dy: number; width: number }>> {
    const result: Record<string, { dx: number; dy: number; width: number }> = {};
    for (const style of CONTROLS_STYLES) {
        await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
        result[style] = await page.locator(BIG).evaluate((button, selector) => {
            const el = button.querySelector(selector) as SVGElement;
            // At rest: a turn around the middle keeps the middle, but its box would grow.
            const animations = el.getAnimations();
            animations.forEach((a) => { a.pause(); a.currentTime = 0; });
            const b = button.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            animations.forEach((a) => a.play());
            const round = (n: number) => Math.round(n * 100) / 100;
            return { dx: round(r.x + r.width / 2 - (b.x + b.width / 2)), dy: round(r.y + r.height / 2 - (b.y + b.height / 2)), width: round(r.width) };
        }, icon);
    }
    await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
    return result;
}

const fillOf = (page: Page) => page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)
    .evaluate((wrapper: HTMLElement) => Number(wrapper.style.getPropertyValue('--jzsa-video-wait-fill') || 0));

test.describe('Video recovery', () => {
    // A Retina screen: the fixture's small sliders then need 720p (a 1x screen gets 360p there).
    test.use({ deviceScaleFactor: 2 });

    let google: Google;

    test.beforeEach(async ({ page }) => {
        google = await serveGoogleVideos(page);
    });

    test('a video that breaks part way keeps its rendition and its moment @cross-browser', async ({ page }) => {
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        const before = google.requests.length;
        await breakConnection(page);

        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m22$/);
        // (A request for 1080p is the silent copy of attachQualityUpgrade, not a fallback.)
        expect(google.requests.slice(before).filter((request) => /video-one=(m18|dv)$/.test(request))).toEqual([]);
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
    });

    test('a video paused part way that fails as it goes on keeps its rendition and its moment @cross-browser', async ({ page }) => {
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        const before = google.requests.length;
        // Going on, the connection breaks before the first new frame.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const nativePlay = video.play;
            const nativeLoad = video.load;
            let loadedAgain = false;
            video.load = () => {
                loadedAgain = true;
                return nativeLoad.call(video);
            };
            video.play = () => {
                if (loadedAgain) {
                    return nativePlay.call(video);
                }
                video.dispatchEvent(new Event('play'));
                return new Promise(() => {});
            };
        });
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).first().click();
        await breakConnection(page);

        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m22$/);
        expect(google.requests.slice(before).filter((request) => /video-one=(m18|dv)$/.test(request))).toEqual([]);
    });

    test('a video that waited once and goes on is not loaded again once it has all its data @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        // A short wait for data, then it goes on (as every browser does on a slow line).
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            video.dispatchEvent(new Event('waiting'));
            video.dispatchEvent(new Event('playing'));
        });
        const loads = () => google.requests.filter((request) => /video-one=m(22|18)$/.test(request)).length;
        const before = loads();
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            (window as any).jzsaE2eEmptied = 0;
            video.addEventListener('emptied', () => { (window as any).jzsaE2eEmptied++; });
        });
        // Well past the stall limit (10 s), with the whole video downloaded: no reload.
        await page.waitForTimeout(11_500);
        expect(loads()).toBe(before);
        expect(await page.evaluate(() => (window as any).jzsaE2eEmptied)).toBe(0);
    });

    test('a video that says it plays but does not move shows that it waits, and stops showing it once it moves @cross-browser', async ({ page }) => {
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        const wrapper = page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`);
        await expect(wrapper).not.toHaveClass(/jzsa-video-buffering/);
        // As Safari on a slow line: no 'waiting', ready to play, but the picture stands still.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const own = Object.getOwnPropertyDescriptor(video, 'currentTime');
            const frozen = video.currentTime;
            Object.defineProperty(video, 'currentTime', { configurable: true, get: () => frozen, set: () => {} });
            (window as any).jzsaE2eThaw = () => { if (own) { Object.defineProperty(video, 'currentTime', own); } else { delete (video as any).currentTime; } };
        });
        await expect(wrapper).toHaveClass(/jzsa-video-buffering/, { timeout: 3_000 });
        await page.evaluate(() => (window as any).jzsaE2eThaw());
        await expect(wrapper).not.toHaveClass(/jzsa-video-buffering/, { timeout: 3_000 });
    });

    test('a start the visitor left does not swallow the next real failure (roadmap 053) @cross-browser', async ({ page }) => {
        await ready(page);
        const refresh = await refreshFirstVideoTo(page, 'jzsa-e2e-video-fresh');
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await page.waitForTimeout(500);
        // Away and back while the start is still stuck: that start ends for good.
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        google.held.clear();
        google.release();
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
        // The address expires: the next failure is a real one and must be repaired.
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await breakConnection(page);

        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-fresh=m22$/, { timeout: 10_000 });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3.5);
        expect(refresh.count()).toBe(1);
    });

    test('an original that breaks part way goes on from its moment, without a frame @cross-browser', async ({ page }) => {
        await page.route((url) => url.searchParams.get('pagename') === 'video-fixture', async (route) => {
            const response = await route.fetch();
            const body = (await response.text()).replace('id="jzsa-e2e-video-inline"', 'id="jzsa-e2e-video-inline" data-video-quality="original"');
            await route.fulfill({ response, body });
        });
        await ready(page);
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=dv$/);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        await breakConnection(page);

        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
        expect(google.requests.filter((request) => /video-one=m/.test(request))).toEqual([]);
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
    });

    for (const [name, broken] of [['all answer an error', ['m22', 'm37', 'm18']], ['are missing except one that answers an error', ['m18']]] as const) {
        test(`a start whose web renditions ${name} shows the error and never downloads the original @cross-browser`, async ({ page }) => {
            for (const rendition of ['m22', 'm37', 'm18']) {
                ((broken as readonly string[]).includes(rendition) ? google.broken : google.missing).add(`jzsa-e2e-video-one=${rendition}`);
            }
            await ready(page);
            await page.locator(BIG).click();

            await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/, { timeout: 45_000 });
            expect(google.requests).not.toContain('jzsa-e2e-video-one=dv');
            expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        });
    }

    test('a video without any web rendition plays its original @cross-browser', async ({ page }) => {
        for (const rendition of ['m22', 'm37', 'm18']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await ready(page);
        await page.locator(BIG).click();

        await expect.poll(() => timeOf(page), { timeout: 20_000 }).toBeGreaterThan(1);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=dv/);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-error/);
    });

    test('a video that fails again after every recovery gives up, paused at its moment, and a click goes on from there @cross-browser', async ({ page }) => {
        test.setTimeout(90_000);
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
        // Each source loaded again plays for a moment, then breaks again: playing must not
        // renew the attempts, or this would go on for ever.
        const breaks = await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => new Promise<number>((done) => {
            let count = 0;
            (window as any).jzsaE2eBreaking = true;
            // A broken source stands still until it is loaded again (a stubbed error alone
            // would let the old one play on from its buffer).
            const own = Object.getOwnPropertyDescriptor(video, 'currentTime')!;
            const thaw = () => Object.defineProperty(video, 'currentTime', own);
            const freeze = () => {
                const at = video.currentTime;
                Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (value) => own.set!.call(video, value) });
            };
            video.addEventListener('loadstart', thaw);
            (window as any).jzsaE2eThaw = thaw;
            const fail = () => {
                if (!(window as any).jzsaE2eBreaking) return;
                count++;
                freeze();
                const error = Object.getOwnPropertyDescriptor(video, 'error')!;
                Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
                video.dispatchEvent(new Event('error'));
                Object.defineProperty(video, 'error', error);
            };
            video.addEventListener('playing', () => { if (count < 30) setTimeout(fail, 300); });
            const button = video.closest('.jzsa-video-wrapper')!.querySelector('.plyr__control--overlaid')!;
            new MutationObserver(() => { if (button.classList.contains('jzsa-plyr-error')) done(count); }).observe(button, { attributes: true });
            fail();
        }));
        expect(breaks).toBeLessThan(12);
        const failedAt = await timeOf(page);
        expect(failedAt).toBeGreaterThan(2.5);
        await page.waitForTimeout(1500);
        // Nothing plays under the error.
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        expect(Math.abs((await timeOf(page)) - failedAt)).toBeLessThan(0.2);

        // The connection is back.
        await page.evaluate(() => { (window as any).jzsaE2eBreaking = false; (window as any).jzsaE2eThaw(); });
        await page.locator(BIG).click();
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-error/);
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).not.toHaveClass(/jzsa-video-note-on/);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(failedAt + 0.5);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=dv');
    });

    test('a start that never gets data gives up after its deadline and stays silent once data comes', async ({ page }) => {
        test.setTimeout(90_000);
        await ready(page);
        const idle = await buttonLooks(page);
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();

        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/, { timeout: 40_000 });
        // A retry arrow at the size of the button before, and one short line, in every controls style.
        await expect(page.locator(`${BIG} .jzsa-video-retry-icon`)).toBeVisible();
        // Exactly in the middle of the button, in every style.
        for (const [style, at] of Object.entries(await iconCentering(page, '.jzsa-video-retry-icon'))) {
            expect(Math.abs(at.dx), `${style} ${JSON.stringify(at)}`).toBeLessThan(0.5);
            expect(Math.abs(at.dy), `${style} ${JSON.stringify(at)}`).toBeLessThan(0.5);
            console.log('RETRY', style, JSON.stringify(at));
        }
        for (const [style, look] of Object.entries(await buttonLooks(page))) {
            expect(look, style).toEqual({ triangle: false, ring: false, retry: true, size: idle[style].size });
        }
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper > .jzsa-video-note`)).toHaveText('Tap to try again');
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).toHaveClass(/jzsa-video-note-on/);
        await expect(page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`)).not.toHaveClass(/jzsa-video-wait-progress|jzsa-video-wait-slow/);
        google.held.clear();
        google.release();
        await page.waitForTimeout(3000);
        expect(await timeOf(page)).toBe(0);
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/);
    });

    test('a long wait spins, then fills its ring, runs a glint round it while it stands, and with the first glint says "Low connectivity" once a page for 5 s @cross-browser', async ({ page }) => {
        test.setTimeout(90_000);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        const NOTE = `${WRAPPER} > .jzsa-video-note`;
        await ready(page);
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();

        await page.waitForTimeout(1500);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-progress/);
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-progress/, { timeout: 4_000 });
        // No data, so the ring stands: 2 s later the glint comes, and with it, at the same
        // moment, "Low connectivity", so the visitor learns what the glint means.
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-stuck|jzsa-video-note-on/);
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-stuck/, { timeout: 4_000 });
        const together = await page.locator(WRAPPER).evaluate((wrapper) => wrapper.classList.contains('jzsa-video-note-on'));
        expect(together).toBe(true);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-slow/);
        await expect(page.locator(NOTE)).toHaveText('Low connectivity');
        // Plyr's own bar waits with the same glint, not its diagonal stripes.
        const stripes = await page.locator(WRAPPER).evaluate((wrapper) => {
            wrapper.querySelector('.plyr')!.classList.add('plyr--loading'); // As Plyr marks a wait.
            const buffer = wrapper.querySelector('.plyr__progress__buffer')!;
            return [getComputedStyle(buffer).animationName, getComputedStyle(buffer).backgroundImage];
        });
        expect(stripes[0]).toBe('jzsa-video-bar-glint');
        expect(stripes[1]).toMatch(/^linear-gradient\(90deg/);
        // A glint runs round the ring (it keeps trying) in every style, and the button
        // itself stays as it is (no pulse).
        for (const style of CONTROLS_STYLES) {
            await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
            const look = await page.locator(BIG).evaluate((button) => [getComputedStyle(button, '::after').animationName, getComputedStyle(button).animationName]);
            expect(look, style).toEqual(['jzsa-video-glint', 'none']);
        }
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
        // Long enough to be read (5 s), then the glint alone tells it.
        await page.waitForTimeout(3500);
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-note-on/);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-note-on/, { timeout: 3_000 });
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-stuck/);

        // Left and started again: the same look, but the line does not come back on this page.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-progress|jzsa-video-wait-slow/);
        await page.locator(BIG).click({ force: true });
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-stuck/, { timeout: 8_000 });
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-slow/, { timeout: 8_000 });
        await page.waitForTimeout(500);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-note-on/);

        google.held.clear();
        google.release();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-progress|jzsa-video-wait-slow/, { timeout: 2_000 });
    });

    test('a start whose data comes slower than it plays changes to 360p before its first frame, and so do the next videos, which load nothing ahead @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        await ready(page);
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await slowData(page, 0.3);

        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m18$/, { timeout: 10_000 });
        await page.evaluate(() => (window as any).jzsaE2eRealData());
        google.held.clear();
        google.release();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1.5);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m18$/);
        expect(google.requests.filter((key) => key.startsWith('jzsa-e2e-video-two'))).toEqual([]);

        for (const slide of [2, 3]) {
            await page.locator(`${ALBUM} > .swiper-button-next`).click();
            await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText(`${slide} / 3`);
        }
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-two=m18$/);
        // WebKit on macOS asks for a video twice, so compare the renditions, not the requests.
        expect([...new Set(google.requests.filter((key) => key.startsWith('jzsa-e2e-video-two')))]).toEqual(['jzsa-e2e-video-two=m18']);
    });

    test('a slow iCloud start keeps its slow look but leaves the next Google videos of the page in 720p @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        const ICLOUD = 'https://cvws.icloud-content.com/B/jzsa-e2e/video.mp4';
        let icloudRequests = 0;
        let releaseICloud = () => {};
        const icloudReleased = new Promise<void>((done) => { releaseICloud = done; });
        await page.route(`${ICLOUD}**`, async (route) => {
            icloudRequests++;
            await icloudReleased;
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
        await ready(page);
        // The first video comes from Apple, which has no 360p to change to.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement, url) => video.setAttribute('src', url), ICLOUD);
        await page.locator(BIG).click();
        await slowData(page, 0.3);

        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-slow/, { timeout: 15_000 });
        await expect(page.locator(PLAYER)).toHaveAttribute('src', ICLOUD);
        expect(icloudRequests).toBeGreaterThan(0);
        await page.evaluate(() => (window as any).jzsaE2eRealData());
        releaseICloud();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });

        for (const slide of [2, 3]) {
            await page.locator(`${ALBUM} > .swiper-button-next`).click();
            await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText(`${slide} / 3`);
        }
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-two=m22$/);
        expect(google.requests.filter((key) => key.startsWith('jzsa-e2e-video-two=m18'))).toEqual([]);
    });

    test('a start whose data comes faster than it plays stays in 720p @cross-browser', async ({ page }) => {
        await ready(page);
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await slowData(page, 1.5);
        await page.waitForTimeout(7_000);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m22$/);
        await page.evaluate(() => (window as any).jzsaE2eRealData());
        google.held.clear();
        google.release();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
    });

    test('a long wait fills its ring by what playing through needs, and does not spin again when the browser says it plays but nothing moves @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        await ready(page);
        // A fixed rendition never changes to 360p, so the wait goes on in 720p.
        await page.evaluate(() => document.getElementById('jzsa-e2e-video-inline')!.setAttribute('data-video-quality', '720p'));
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await slowData(page, 0.5);
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-progress/, { timeout: 5_000 });

        // As Safari: 'playing' with nothing to play, then the picture stands still.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.dispatchEvent(new Event('playing')));
        // One look until the picture moves: the start's circle and ring stay, nothing goes
        // away and comes back, and the control bar does not come yet.
        const looks: string[] = [];
        for (let i = 0; i < 20; i++) {
            looks.push(await page.locator(WRAPPER).evaluate((wrapper) => {
                const button = wrapper.querySelector('.plyr__control--overlaid')!;
                const bar = wrapper.querySelector('.plyr') as HTMLElement | null;
                return [wrapper.classList.contains('jzsa-video-wait-progress'), button.classList.contains('jzsa-plyr-loading'),
                    !wrapper.classList.contains('jzsa-video-buffering'), !bar || getComputedStyle(bar).display === 'none' ||
                    !wrapper.querySelector('.plyr__controls') || getComputedStyle(wrapper.querySelector('.plyr__controls')!).display === 'none' ||
                    getComputedStyle(wrapper.querySelector('.plyr__controls')!).visibility === 'hidden' || +getComputedStyle(wrapper.querySelector('.plyr__controls')!).opacity < 0.05].join();
            }));
            await page.waitForTimeout(100);
        }
        expect(looks.every((look) => look === 'true,true,true,true'), looks.join(' ')).toBe(true);

        // 14 s at half speed needs about 8 s before it can play through: at about 3 s of
        // video it is less than half way, not three quarters of a fixed 4 s.
        await expect.poll(() => page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.buffered.end(0)), { timeout: 10_000 }).toBeGreaterThan(3);
        await page.waitForTimeout(1500); // The ring eases towards its value.
        const fill = await fillOf(page);
        expect(fill).toBeGreaterThan(0.2);
        expect(fill).toBeLessThan(0.55);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=m22$/);
        // Data that trickles in keeps the ring growing: no glint, and "Low connectivity"
        // comes at 10 s at the latest.
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-stuck/);
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-note-on/, { timeout: 8_000 });
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-slow/);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-stuck/);
    });

    test('a start leaves alone the videos of the page that never played (Safari on iOS pays for each pause) @cross-browser', async ({ page }) => {
        await ready(page);
        const others = await page.evaluate(() => {
            (window as any).jzsaE2ePauses = 0;
            const pause = HTMLMediaElement.prototype.pause;
            HTMLMediaElement.prototype.pause = function (this: HTMLVideoElement & { _jzsaPlyr?: unknown }) {
                if (this.classList.contains('jzsa-video-player') && !this._jzsaPlyr) (window as any).jzsaE2ePauses++;
                return pause.call(this);
            };
            return document.querySelectorAll('video.jzsa-video-player').length;
        });
        expect(others).toBeGreaterThan(1);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.5);
        expect(await page.evaluate(() => (window as any).jzsaE2ePauses)).toBe(0);
    });

    test('leaving a slide or switching the viewer stops only the videos that played or are starting, and those still stop and rewind @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        await ready(page);
        const videos = await page.evaluate(() => {
            const w = window as any;
            w.jzsaE2eNeedless = 0;
            w.jzsaE2eStopped = 0;
            const pause = HTMLMediaElement.prototype.pause;
            HTMLMediaElement.prototype.pause = function (this: HTMLVideoElement & { _jzsaPlyr?: unknown }) {
                if (this.classList.contains('jzsa-video-player') && !this._jzsaPlyr) w.jzsaE2eNeedless++;
                return pause.call(this);
            };
            w.jQuery(document).on('jzsa:video-stopped', () => { w.jzsaE2eStopped++; });
            return document.querySelectorAll('video.jzsa-video-player').length;
        });
        expect(videos).toBeGreaterThan(2);
        const counts = () => page.evaluate(() => ({ needless: (window as any).jzsaE2eNeedless, stopped: (window as any).jzsaE2eStopped }));
        const reset = () => page.evaluate(() => { (window as any).jzsaE2eNeedless = 0; (window as any).jzsaE2eStopped = 0; });

        // A slide change with nothing played touches no video.
        await page.locator(ALBUM).hover();
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        expect(await counts()).toEqual({ needless: 0, stopped: 0 });

        // A playing video still stops and rewinds when the visitor leaves it.
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        const played = page.locator(`${ALBUM} video.jzsa-video-player`).first();
        await reset();
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await expect.poll(() => played.evaluate((video: HTMLVideoElement) => video.paused && video.currentTime === 0)).toBe(true);
        const left = await counts();
        expect(left.needless).toBe(0);
        expect(left.stopped).toBeGreaterThan(0);
        // The stop's own event and the pause's, for each video with a player (the one that
        // played, the next one loaded ahead), never one for each video of the page.
        const built = await page.evaluate(() => [...document.querySelectorAll('video.jzsa-video-player')].filter((video: any) => video._jzsaPlyr).length);
        expect(built).toBeLessThan(videos);
        expect(left.stopped).toBeLessThanOrEqual(2 * built);
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        // A forced click lands where the button is: not while the slide still moves.
        await expect.poll(() => page.locator(ALBUM).evaluate((album: any) => album.swiper.animating)).toBe(false);
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText('1 / 3');

        // A start still under way ends when the visitor leaves it.
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click({ force: true });
        await page.locator(`${ALBUM} > .swiper-button-next`).click(); // Started or still starting (a browser may have it all).
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-loading/);
        google.held.clear();
        google.release();
        await page.waitForTimeout(1000);
        expect(await played.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        expect((await counts()).needless).toBe(0);

        // Into fullscreen and back: the viewer switch touches no video that never played.
        await reset();
        await page.locator(`${ALBUM} .swiper-button-fullscreen`).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await page.evaluate(() => document.exitFullscreen()); // As Esc does.
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
        expect((await counts()).needless).toBe(0);
    });

    test('the big button takes the video controls color in every style: triangle, duration and the arc that waits @cross-browser', async ({ page }) => {
        // The fixture sets video-controls-color #00b2ff; nothing on the button may stay white.
        const blue = /0, 178, 255|0\.698039/; // rgb(0, 178, 255), or as color-mix gives it back
        const colors = async () => {
            const result: Record<string, Record<string, string>> = {};
            for (const style of CONTROLS_STYLES) {
                await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
                result[style] = await page.locator(BIG).evaluate((button, classic) => {
                    const wrapper = button.closest('.jzsa-video-wrapper')!;
                    const svg = button.querySelector('svg:not(.jzsa-video-retry-icon):not(.jzsa-video-cancel-icon)');
                    if (!wrapper.querySelector('.jzsa-video-duration')) { // This fixture has no length: the badge as the plugin adds it.
                        wrapper.insertAdjacentHTML('beforeend', '<span class="jzsa-video-duration">0:11</span>');
                    }
                    return {
                        triangle: classic ? getComputedStyle(svg!).color : getComputedStyle(button, '::before').backgroundColor,
                        duration: getComputedStyle(wrapper.querySelector('.jzsa-video-duration')!).color,
                        arc: getComputedStyle(button, '::after').borderTopColor,
                        ring: getComputedStyle(button).borderTopColor,
                        shade: getComputedStyle(wrapper.querySelector('.jzsa-video-duration')!).textShadow,
                    };
                }, style === 'classic');
            }
            await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
            return result;
        };
        await ready(page);
        const idle = await colors();
        for (const [style, look] of Object.entries(idle)) {
            expect(look.triangle, style).toMatch(blue);
            expect(look.duration, style).toMatch(blue);
            expect(look.shade, style).not.toBe('none');
            if (style !== 'classic') expect(look.ring, style).toMatch(blue); // Classic draws no ring.
        }
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-loading/);
        for (const [style, look] of Object.entries(await colors())) {
            expect(look.arc, style).toMatch(blue);
        }

        // The control bar (built with the player, on the first click): times and the dot
        // of the progress bar take the color too.
        for (const style of CONTROLS_STYLES) {
            await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
            const bar = await page.locator(BIG).evaluate((button, classic) => {
                const controls = button.closest('.jzsa-video-wrapper')!.querySelector('.plyr__controls')!;
                const restart = controls.querySelector('[data-plyr="restart"]')!;
                return {
                    icon: classic ? getComputedStyle(restart).color : getComputedStyle(restart, '::before').backgroundColor,
                    ring: getComputedStyle(restart).borderTopColor,
                    dot: getComputedStyle(controls.querySelector('input[data-plyr="seek"]')!).getPropertyValue('--plyr-range-thumb-background'),
                    time: getComputedStyle(controls.querySelector('.plyr__time')!).color,
                    weight: getComputedStyle(controls.querySelector('.plyr__time')!).fontWeight,
                };
            }, style === 'classic');
            expect(bar.icon, style).toMatch(blue);
            if (style !== 'classic') expect(bar.ring, style).toMatch(blue);
            expect(bar.dot, style).toMatch(/00b2ff/i);
            expect(bar.time, style).toMatch(blue);
            expect(bar.weight, style).toBe('600');
        }
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));

        // Playing, a hovered Classic button keeps the color too.
        google.held.clear();
        google.release();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        const restart = page.locator(`${ALBUM} .plyr__controls [data-plyr="restart"]`).first();
        await restart.scrollIntoViewIfNeeded(); // A tall theme header leaves the bar below the window.
        const box = (await restart.boundingBox())!; // The mouse over it, whatever lies on top meanwhile.
        await page.mouse.move(box.x + box.width / 2, box.y - 40);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect.poll(() => restart.evaluate((button) => button.matches(':hover'))).toBe(true);
        await expect(restart).toHaveCSS('color', 'rgb(0, 178, 255)');
    });

    test('the frames of the newer styles take a controls color of the album, and keep their own without one @cross-browser', async ({ page }) => {
        await ready(page);
        const frame = (style: string, color: string) => page.locator(ALBUM).evaluate((album: HTMLElement, [name, value]) => {
            album.setAttribute('data-jzsa-controls-style', name);
            album.style.setProperty('--jzsa-controls-color', value);
            return getComputedStyle(album.querySelector('.swiper-button-fullscreen')!).borderTopColor;
        }, [style, color]);
        for (const style of CONTROLS_STYLES.filter((name) => name !== 'classic')) {
            await expect.poll(() => frame(style, '#00b2ff'), { message: style }).toMatch(/0\.698039|0, 178, 255/); // Polled: the color fades in.
            await expect.poll(() => frame(style, '#ffffff'), { message: style }).toMatch(/^rgba\(255, 255, 255, 0\./); // The default stays.
        }
    });

    test('a start the browser calls playing but that never moves still gives up at its start limit, loads nothing ahead, and never counts as started @cross-browser', async ({ page }) => {
        test.setTimeout(90_000);
        const heal: string[] = [];
        page.on('console', async (message) => {
            if (!message.text().includes('[JZSA_HEAL_TRACE]')) return;
            const [, payload] = await Promise.all(message.args().map((arg) => arg.jsonValue().catch(() => null)));
            heal.push(`${message.text()} ${JSON.stringify(payload)}`);
        });
        await ready(page);
        // A fixed rendition: no change to 360p, the start limit alone decides.
        await page.evaluate(() => document.getElementById('jzsa-e2e-video-inline')!.setAttribute('data-video-quality', '720p'));
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await page.waitForTimeout(1000);
        // As Safari on a slow line: 'playing' with nothing to play, and then no other event.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.dispatchEvent(new Event('playing')));
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/, { timeout: 40_000 });
        expect(heal.filter((line) => line.includes('playback-failed')).join(' ')).toContain('start-timeout');
        expect(google.requests.filter((name) => name.startsWith('jzsa-e2e-video-two'))).toEqual([]);
        expect(await timeOf(page)).toBe(0);
    });

    test('a playing video that stands still while the browser goes on saying playing loads again after its stall limit, and goes on from its moment @cross-browser', async ({ page }) => {
        test.setTimeout(90_000);
        const heal: string[] = [];
        page.on('console', async (message) => {
            if (!message.text().includes('[JZSA_HEAL_TRACE]')) return;
            const [, payload] = await Promise.all(message.args().map((arg) => arg.jsonValue().catch(() => null)));
            heal.push(`${message.text()} ${JSON.stringify(payload)}`);
        });
        await ready(page);
        await play(page);
        // Early enough that the 14 s video is still playing when its 10 s stall limit ends.
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        // The picture stops; the browser says it plays, and sends nothing else.
        const frozenAt = await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const own = Object.getOwnPropertyDescriptor(video, 'currentTime')!;
            const at = video.currentTime;
            (window as any).jzsaE2eThaw = () => Object.defineProperty(video, 'currentTime', own);
            Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (value) => own.set!.call(video, value) });
            video.dispatchEvent(new Event('playing'));
            return at;
        });
        await expect.poll(() => heal.some((line) => line.includes('heal-start')), { timeout: 16_000 }).toBe(true);
        expect(heal.find((line) => line.includes("heal-start"))).toContain("no-data");
        await page.evaluate(() => (window as any).jzsaE2eThaw());
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(frozenAt + 0.5);
        expect(await timeOf(page)).toBeGreaterThan(frozenAt - 0.5);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-error/);
    });

    test('the line under the button shows only where it fits and covers nothing, else the glint alone tells it @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        await ready(page);
        // The text below is placed by viewport position, so the click must not scroll the page.
        await page.locator(WRAPPER).evaluate((wrapper) => wrapper.scrollIntoView({ block: 'center' }));
        // Text of the album lies where the line would go (as in a small carousel tile).
        await page.locator(WRAPPER).evaluate((wrapper) => {
            const box = document.createElement('div');
            box.className = 'jzsa-info-box';
            box.textContent = 'In the way';
            const r = wrapper.getBoundingClientRect();
            Object.assign(box.style, { position: 'fixed', left: `${r.left + r.width / 2 - 80}px`, top: `${r.top + r.height / 2 + 34}px`, width: '160px', height: '30px', zIndex: '30' });
            wrapper.closest('.jzsa-album')!.appendChild(box);
        });
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-stuck/, { timeout: 10_000 });
        // Never on, the whole time the line would have shown.
        for (let i = 0; i < 6; i++) {
            expect(await page.locator(WRAPPER).evaluate((wrapper) => wrapper.classList.contains('jzsa-video-note-on'))).toBe(false);
            await page.waitForTimeout(250);
        }
        expect(await page.locator(BIG).evaluate((button) => getComputedStyle(button, '::after').animationName)).toBe('jzsa-video-glint');
    });

    test('the ring of a wait never goes back, and a glint runs round it only while it stands @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        await ready(page);
        await page.evaluate(() => document.getElementById('jzsa-e2e-video-inline')!.setAttribute('data-video-quality', '720p'));
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await slowData(page, 0.5);
        await expect.poll(() => fillOf(page), { timeout: 12_000 }).toBeGreaterThan(0.2);
        // Growing: no glint.
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-stuck/);
        // Another source starts from nothing (as 360p on a slow line does): far less ahead.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            Object.defineProperty(video, 'buffered', { configurable: true, get: () => ({ length: 1, start: () => 0, end: () => 0.2 }) });
        });
        const before = await fillOf(page);
        const fills: number[] = [];
        for (let i = 0; i < 14; i++) {
            fills.push(await fillOf(page));
            await page.waitForTimeout(250);
        }
        expect(Math.min(...fills), fills.join(' ')).toBeGreaterThanOrEqual(before);
        // Standing 2 s: the glint.
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-video-wait-stuck/);
        // Data again: it grows, and the glint goes.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const at = performance.now();
            Object.defineProperty(video, 'buffered', { configurable: true, get: () => ({ length: 1, start: () => 0, end: () => 0.2 + (performance.now() - at) / 1000 * 3 }) });
        });
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-stuck/, { timeout: 3_000 });
        expect(await fillOf(page)).toBeGreaterThan(before);
    });

    test('from the click on, a start shows only its ring: no triangle and no duration @cross-browser', async ({ page }) => {
        await ready(page);
        const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
        await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-show-duration/);
        const idle = await buttonLooks(page);
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
        for (const [style, look] of Object.entries(idle)) {
            expect(look, style).toEqual({ triangle: true, ring: false, retry: false, size: look.size });
        }
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-loading/);
        await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-show-duration/);
        // The pause sign sits exactly in the middle of the ring, in every style.
        for (const [style, at] of Object.entries(await iconCentering(page, '.jzsa-video-cancel-icon'))) {
            expect(Math.abs(at.dx), `${style} ${JSON.stringify(at)}`).toBeLessThan(0.5);
            expect(Math.abs(at.dy), `${style} ${JSON.stringify(at)}`).toBeLessThan(0.5);
        }
        await expect(page.locator(`${BIG} svg`).first()).toBeHidden();
        // The same in every controls style (the newer ones draw the triangle as ::before).
        // The video owns the album: its counter is gone at once and stays gone once it plays.
        const counterShown = () => page.locator(`${ALBUM} > .swiper-pagination`).evaluate((el) => getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none');
        expect(await counterShown()).toBe(false);
        // The button itself never pulses.
        expect(await page.locator(BIG).evaluate((button) => getComputedStyle(button).animationName)).toBe('none');
        // The same size as before the click: the ring does not jump.
        for (const [style, look] of Object.entries(await buttonLooks(page))) {
            expect(look, style).toEqual({ triangle: false, ring: true, retry: false, size: idle[style].size });
        }
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
        google.held.clear();
        google.release();
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        for (let i = 0; i < 10; i++) {
            expect(await counterShown()).toBe(false);
            await page.waitForTimeout(100);
        }
    });

    for (const saysPlaying of [false, true]) {
        test(`a start shows a pause sign in its ring in every controls style, and a click cancels it${saysPlaying ? ' also when the browser already says it plays' : ''} @cross-browser`, async ({ page }) => {
            const WRAPPER = `${ALBUM} .swiper-slide-active .jzsa-video-wrapper`;
            const CANCEL = `${BIG} .jzsa-video-cancel-icon`;
            await ready(page);
            google.held.add('jzsa-e2e-video-one');
            await page.locator(BIG).click();
            await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-loading/);
            if (saysPlaying) {
                await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.dispatchEvent(new Event('playing')));
            }
            for (const style of CONTROLS_STYLES) {
                await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
                const box = await page.locator(CANCEL).evaluate((icon) => {
                    const r = icon.getBoundingClientRect();
                    const b = icon.closest('.plyr__control--overlaid')!.getBoundingClientRect();
                    return { shown: getComputedStyle(icon).display !== 'none' && getComputedStyle(icon).visibility !== 'hidden' && r.width > 4,
                        dx: Math.abs(r.x + r.width / 2 - (b.x + b.width / 2)), dy: Math.abs(r.y + r.height / 2 - (b.y + b.height / 2)) };
                });
                expect(box.shown, style).toBe(true);
                expect(box.dx, style).toBeLessThan(1);
                expect(box.dy, style).toBeLessThan(1);
            }
            await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));

            await page.locator(BIG).click({ force: true }); // Its ring moves, so it is never "stable".
            await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-loading/);
            await expect(page.locator(CANCEL)).toBeHidden();
            await expect(page.locator(WRAPPER)).toHaveClass(/jzsa-show-duration/);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-video-playing|jzsa-video-starting/);
            // It lets go of its frame: nothing downloads any more.
            await expect(page.locator(`${WRAPPER} .jzsa-video-frame`)).toHaveCount(0);
            const requests = google.requests.length;
            google.held.clear();
            google.release();
            await page.waitForTimeout(2000);
            expect(google.requests.length).toBe(requests);
            expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
            await expect(page.locator(WRAPPER)).not.toHaveClass(/jzsa-video-wait-progress|jzsa-video-buffering/);

            // And it starts again with a click.
            await play(page);
        });
    }

    test('a click on a playing or paused video does nothing, in the slider and in fullscreen, in every style @cross-browser', async ({ page }) => {
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
        // The invisible big button takes no clicks in any style.
        for (const style of CONTROLS_STYLES) {
            await page.locator(ALBUM).evaluate((album, name) => album.setAttribute('data-jzsa-controls-style', name), style);
            expect(await page.locator(BIG).evaluate((button) => getComputedStyle(button).pointerEvents), style).toBe('none');
        }
        await page.locator(ALBUM).evaluate((album) => album.removeAttribute('data-jzsa-controls-style'));
        await page.locator(`${ALBUM} .swiper-button-fullscreen`).click();
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        // Carried on into fullscreen, it starts again in its frame: wait until it plays steadily.
        await page.waitForTimeout(1000);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-loading/, { timeout: 10_000 });
        const before = await timeOf(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(before + 0.5);
        const src = await page.locator(PLAYER).getAttribute('src');
        const box = (await page.locator(`${ALBUM} .swiper-slide-active .jzsa-video-wrapper`).boundingBox())!;
        // Every class the big button gets after the clicks.
        await page.locator(BIG).evaluate((button) => {
            const seen: string[] = [];
            (window as any).jzsaSeenLook = seen;
            const watch = () => {
                seen.push((button.classList.contains('jzsa-plyr-loading') ? 'loading ' : '') + (+getComputedStyle(button).opacity > 0.5 ? 'visible' : ''));
                if (seen.length < 120) requestAnimationFrame(watch);
            };
            requestAnimationFrame(watch);
        });
        const points = [[0.5, 0.5], [0.15, 0.4], [0.85, 0.4]];
        const clickAll = async () => {
            for (const [x, y] of points) {
                await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
                await page.waitForTimeout(400);
            }
        };
        await clickAll();
        expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', src!);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        expect(((await page.evaluate(() => (window as any).jzsaSeenLook.slice())) as string[]).filter((look) => look !== '')).toEqual([]);

        // Paused part way with the control bar: a click still does nothing.
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', true);
        const pausedAt = await timeOf(page);
        await clickAll();
        expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', src!);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', true);
        expect(await timeOf(page)).toBe(pausedAt);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-loading/);
    });

    test('a slow start that gets its data late plays, without showing the error first @cross-browser', async ({ page }) => {
        await ready(page);
        google.held.add('jzsa-e2e-video-one');
        await page.locator(BIG).click();
        await page.waitForTimeout(12_000);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-error/);
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-loading/);
        google.held.clear();
        google.release();

        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-error/);
    });

    test('a video that gave up and that the visitor left and came back to starts from its beginning, as every left video does @cross-browser', async ({ page }) => {
        test.setTimeout(90_000);
        await page.route('**/admin-ajax.php', (route) => {
            if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
            return route.fulfill({ status: 500, body: '' });
        });
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3);
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await breakConnection(page);
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/, { timeout: 60_000 });

        // Away and back: leaving rewinds a video, the one that gave up too.
        google.missing.clear();
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await page.locator(`${ALBUM} > .swiper-button-prev`).click();
        await page.locator(BIG).click({ force: true });
        await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
        expect(await timeOf(page)).toBeLessThan(1.5);
    });

    test('a refresh of the album URLs that never answers does not hold the recovery: it goes on and ends within its limits @cross-browser', async ({ page }) => {
        test.setTimeout(120_000);
        const heal: string[] = [];
        page.on('console', (message) => { if (message.text().includes('[JZSA_HEAL_TRACE]')) heal.push(message.text()); });
        await page.route('**/admin-ajax.php', (route) => {
            if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
            // Never answered.
        });
        await ready(page);
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await breakConnection(page);
        await expect.poll(() => heal.some((line) => line.includes('heal-refresh-failed')), { timeout: 20_000 }).toBe(true);
        // The attempts go on to their end: an error the visitor can retry, at its moment.
        await expect(page.locator(BIG)).toHaveClass(/jzsa-plyr-error/, { timeout: 60_000 });
        expect(heal.some((line) => line.includes('playback-failed'))).toBe(true);
    });

    test('a visitor who pauses while fresh album URLs are on their way is not restarted by their late answer @cross-browser', async ({ page }) => {
        test.setTimeout(60_000);
        let answer: () => void = () => {};
        let asked = 0;
        await ready(page);
        const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
        photos[0].video = photos[0].video.replace('jzsa-e2e-video-one', 'jzsa-e2e-video-one-fresh');
        await page.route('**/admin-ajax.php', async (route) => {
            if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
            asked++;
            await new Promise<void>((done) => { answer = done; setTimeout(done, 5_000); }); // Late, within the time limit.
            await route.fulfill({ json: { success: true, data: { photos } } }).catch(() => {});
        });
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await breakConnection(page);
        await expect.poll(() => asked, { timeout: 15_000 }).toBe(1);
        // The visitor pauses with the bar while the answer is still on its way.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        const src = await page.locator(PLAYER).getAttribute('src');
        answer();
        await page.waitForTimeout(2_000);
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
        expect(await page.locator(PLAYER).getAttribute('src')).toBe(src);
        await expect(page.locator(BIG)).not.toHaveClass(/jzsa-plyr-loading/);
    });

    test('fresh album URLs leave a video that has loaded alone', async ({ page }) => {
        await ready(page);
        const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
        for (const photo of photos) if (photo.video) photo.video = photo.video.replace(/video-(one|two)/, 'video-$1-fresh');
        await page.route('**/admin-ajax.php', async (route) => {
            if (!(route.request().postData() || '').includes('jzsa_refresh_urls')) return route.fallback();
            await route.fulfill({ json: { success: true, data: { photos } } });
        });
        await play(page);
        // The next video has loaded its start ahead (prefetchNextVideo).
        const next = page.locator(`${ALBUM} video.jzsa-video-player[src*="jzsa-e2e-video-two"]`);
        await expect.poll(() => next.evaluate((video: HTMLVideoElement) => video.readyState), { timeout: 10_000 }).toBeGreaterThan(0);
        const nextBefore = await next.getAttribute('src');
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await breakConnection(page);

        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one-fresh=m22$/, { timeout: 10_000 });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(2);
        expect(await next.getAttribute('src')).toBe(nextBefore);
    });
});
