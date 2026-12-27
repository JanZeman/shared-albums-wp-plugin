import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * Playback of Google's web renditions with the real player: the 720p video, the
 * muted 1080p copy that plays over it, the page's referrer policy meanwhile, and
 * what is left once the player stops or is discarded. Google's video URLs are
 * answered with small local videos: H.264 with sound for 720p, another one for 1080p.
 */

const FIXTURE_URL = '/?pagename=video-fixture';
const ALBUM = '#jzsa-e2e-video-inline';
const PLAYER = `${ALBUM} .swiper-slide-active video.jzsa-video-player`;
const COPY = `${ALBUM} video.jzsa-video-upgrade`;
const NEXT_PLAYER = `${ALBUM} video.jzsa-video-player[src*="jzsa-e2e-video-two"]`;
const VIDEO_720P = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));

/** Referer headers a visitor's browser sends to this site and to another one. */
type Sent = { own: 'none' | 'origin' | 'full'; other: 'none' | 'origin' | 'full' };
/** "missing" holds "name=rendition" entries that Google does not have. */
type Google = { requests: string[]; missing: Set<string> };

/**
 * Answer Google's video URLs, with byte ranges, and note which renditions are requested.
 * Like Google, refuse a web rendition (not the original) to a request with a Referer.
 */
async function serveGoogleVideos(page: Page): Promise<Google> {
    const google: Google = { requests: [], missing: new Set() };
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const [, name, rendition] = /\/([^/=]+)=(\w+)$/.exec(route.request().url())!;
        google.requests.push(`${name}=${rendition}`);
        if (rendition !== 'dv' && (await route.request().allHeaders()).referer) {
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

/** Send the fixture page with this Referrer-Policy header. */
async function sendPolicyHeader(page: Page, policy: string): Promise<void> {
    await page.route((url) => /^\/(video-fixture\/)?$/.test(url.pathname) && url.host !== 'other.example', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), 'referrer-policy': policy } });
    });
}

/** A real click on the play button, as browsers ask for before a video with sound may start. */
async function play(page: Page): Promise<void> {
    await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
    await expect(page.locator(ALBUM)).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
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
        await page.route('**/jzsa-e2e-echo-*', (route) => route.fulfill({ status: 204 }));
    });

    test('plays 720p with a silent 1080p copy and restores the referrer policy at the end @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        const before = await crossSiteReferer(page);
        expect(before).not.toBe('');

        await play(page);
        expect(await crossSiteReferer(page)).toBe('');
        await waitForCopyPlaying(page);
        expect(await page.locator(COPY).evaluate((copy: HTMLVideoElement) => [copy.muted, copy.videoHeight])).toEqual([true, 1080]);
        expect(await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => [video.muted, video.videoHeight])).toEqual([false, 720]);
        // The copy stays in step without stopping again.
        await page.waitForTimeout(2000);
        const apart = await page.evaluate(([main, copy]) => {
            const time = (selector: string) => document.querySelector<HTMLVideoElement>(selector)!.currentTime;
            return Math.abs(time(main) - time(copy));
        }, [PLAYER, COPY]);
        expect(apart).toBeLessThan(0.25);
        await expect(page.locator(COPY)).toHaveCSS('opacity', '1');

        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 13; });
        await expect(page.locator(COPY)).toHaveCount(0, { timeout: 10_000 });
        await expect.poll(() => crossSiteReferer(page)).toBe(before);
        expect(google.requests).not.toContain('jzsa-e2e-video-one=dv');
    });

    const RANK = { none: 0, origin: 1, full: 2 };
    for (const [policy, own, other, otherAfter] of [
        ['', 'full', 'origin', 'origin'],
        ['no-referrer', 'none', 'none', 'none'],
        ['same-origin', 'full', 'none', 'none'],
        ['origin', 'origin', 'origin', 'origin'],
        ['strict-origin', 'origin', 'origin', 'origin'],
        ['strict-origin-when-cross-origin', 'full', 'origin', 'origin'],
    ] as const) {
        test(`keeps what the header "${policy}" allows during and after playback @cross-browser`, async ({ page }) => {
            const askedAgain: string[] = [];
            page.on('request', (request) => { if (request.method() === 'HEAD') askedAgain.push(request.url()); });
            if (policy) await sendPolicyHeader(page, policy);
            await gotoFixture(page, FIXTURE_URL);
            await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
            expect(await sentReferers(page)).toEqual({ own, other });

            await play(page);
            const during = await sentReferers(page);
            expect(during.other).toBe('none');
            expect(RANK[during.own]).toBeLessThanOrEqual(RANK[own]);

            await pause(page);
            await expect.poll(() => sentReferers(page)).toEqual({ own, other: otherAfter });
            expect(askedAgain).toEqual([]);
        });
    }

    test('a visitor who plays at once, on a page that forbids frames, never sends more than before', async ({ page }) => {
        await page.route(/plyr\.svg/, (route) => (route.request().resourceType() === 'document' ? route.abort() : route.continue()));
        google.missing.add('jzsa-e2e-video-one=m22');
        await sendPolicyHeader(page, 'same-origin');
        await gotoFixture(page, FIXTURE_URL);

        await play(page);
        expect((await sentReferers(page)).other).toBe('none');
        await pause(page);
        await page.waitForTimeout(500);
        expect((await sentReferers(page)).other).toBe('none');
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

    test('the 1080p copy stops with the video in a hidden browser tab @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await waitForCopyPlaying(page);

        // The browser may hold back "timeupdate" in a hidden tab, so do not wait for one.
        await page.evaluate(() => window.addEventListener('timeupdate', (event) => event.stopImmediatePropagation(), true));
        await hideTab(page);
        expect(await page.locator(COPY).evaluate((copy: HTMLVideoElement) => copy.paused)).toBe(true);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => video.pause());
        await page.waitForTimeout(500);
        expect(await page.locator(COPY).evaluate((copy: HTMLVideoElement) => copy.paused)).toBe(true);
    });

    test('removing the album ends the 1080p copy and its download @cross-browser', async ({ page }) => {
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

    test('loads the start of the next video ahead @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => page.locator(NEXT_PLAYER).evaluate((video: HTMLVideoElement) => video.readyState))
            .toBeGreaterThan(0);
    });

    test('loading ahead never downloads an original, but a click still plays it @cross-browser', async ({ page }) => {
        for (const rendition of ['m22', 'm37', 'm18']) google.missing.add(`jzsa-e2e-video-two=${rendition}`);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect(page.locator(NEXT_PLAYER)).toHaveAttribute('src', /=m18$/, { timeout: 10_000 });
        await page.waitForTimeout(1500);
        expect(google.requests).not.toContain('jzsa-e2e-video-two=dv');

        await showVideoTwo(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.2);
        expect(google.requests).toContain('jzsa-e2e-video-two=dv');
    });

    test('a video that breaks part way continues from the same moment @cross-browser', async ({ page }) => {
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

    test('a video that stalls after a pause continues from the same moment @cross-browser', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await refreshFirstVideoTo(page, 'jzsa-e2e-video-fresh');
        await play(page);
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(4);
        await pause(page);
        // The address has expired meanwhile: the browser waits for data and reports no error.
        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => {
            const nativePlay = video.play;
            const expired = video.src;
            video.play = () => (video.src === expired ? new Promise(() => {}) : nativePlay.call(video));
        });
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();

        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-fresh/, { timeout: 10_000 });
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(3.9);
        await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
    });

    test('a video that only has its original plays on the first click @cross-browser', async ({ page }) => {
        for (const rendition of ['m22', 'm37', 'm18']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect(page.locator(PLAYER)).toHaveAttribute('src', /video-one=dv/);
    });

    test('leaving a video while it recovers does not start it later @cross-browser', async ({ page }) => {
        for (const rendition of ['m22', 'm37', 'm18', 'dv']) google.missing.add(`jzsa-e2e-video-one=${rendition}`);
        await gotoFixture(page, FIXTURE_URL);
        const photos = JSON.parse((await page.locator(ALBUM).getAttribute('data-all-photos'))!);
        photos[0].video = photos[0].video.replace('jzsa-e2e-video-one', 'jzsa-e2e-video-fresh');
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
        await expect(page.locator(ALBUM)).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await asked;
        await page.locator(`${ALBUM} > .swiper-button-next`).click();
        await expect(page.locator(`${ALBUM} .swiper-pagination`)).toContainText('2 / 3');
        const answered = page.waitForResponse('**/admin-ajax.php');
        answer();
        await answered;
        await page.waitForTimeout(1000);

        expect(await page.locator(`${ALBUM} video.jzsa-video-player`).evaluateAll(
            (videos) => videos.some((video) => (video as HTMLVideoElement).currentTime > 0),
        )).toBe(false);
        expect(google.requests.filter((request) => request.includes('video-fresh'))).toEqual([]);
    });

    test('the second automatic attempt does not accept the same expired address from the cache @cross-browser', async ({ page }) => {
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
        expect(forced).toEqual(['0', '1']);
    });

    for (const [when, seekableAfter] of [['a moment later', 700], ['never', 1e9]] as const) {
        test(`a replaced source that can seek ${when} never hangs`, async ({ page }) => {
            await gotoFixture(page, FIXTURE_URL);
            await play(page);
            await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(5);
            const jumpedTo = await page.locator(PLAYER).evaluate((video: HTMLVideoElement, delay) => new Promise<number>((resolve) => {
                let loadedAt = 0;
                const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seekable')!;
                Object.defineProperty(video, 'seekable', { configurable: true, get: () => {
                    if (loadedAt && Date.now() - loadedAt > delay) return native.get!.call(video);
                    return { length: 0, start: () => 0, end: () => 0 };
                } });
                video.addEventListener('loadedmetadata', () => { loadedAt = Date.now(); }, true);
                video.addEventListener('timeupdate', () => {
                    if (!loadedAt) return;
                    if (video.currentTime > 3.5 && !video.seeking) resolve(video.currentTime);
                    video.dispatchEvent(new Event('progress')); // More of the file arrives.
                });
                // The connection breaks: the player loads another source.
                Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2, message: 'network' }) });
                video.dispatchEvent(new Event('error'));
                Reflect.deleteProperty(video, 'error');
            }), seekableAfter);
            if (seekableAfter < 1000) expect(jumpedTo).toBeGreaterThan(4.5);
            else expect(jumpedTo).toBeLessThan(4.5);
            await expect(page.locator(PLAYER)).toHaveJSProperty('paused', false);
        });
    }

    test('without a 1080p version the 720p video plays on @cross-browser', async ({ page }) => {
        google.missing.add('jzsa-e2e-video-one=m37');
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await expect.poll(() => google.requests.includes('jzsa-e2e-video-one=m37'), { timeout: 10_000 }).toBe(true);
        await expect(page.locator(COPY)).toHaveCount(0);
        const time = await timeOf(page);
        await expect.poll(() => timeOf(page)).toBeGreaterThan(time + 1);
    });

    test('pause, seek, the next video and a return never play two sounds @cross-browser', async ({ page }) => {
        const sounding = () => page.evaluate(() => Array.from(document.querySelectorAll('video'))
            .filter((video) => !video.paused && !video.muted).length);
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        await waitForCopyPlaying(page);
        expect(await sounding()).toBe(1);

        await page.locator(PLAYER).evaluate((video: HTMLVideoElement) => { video.currentTime = 9; });
        await expect.poll(() => timeOf(page)).toBeGreaterThan(9.2);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__controls [data-plyr="play"]`).click();
        await expect.poll(sounding).toBe(0);
        const paused = await timeOf(page);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page)).toBeGreaterThan(paused + 0.3);
        expect(await sounding()).toBe(1);

        await showVideoTwo(page);
        expect(await sounding()).toBe(0);
        await page.locator(`${ALBUM} .swiper-slide-active .plyr__control--overlaid`).click();
        await expect.poll(() => timeOf(page), { timeout: 10_000 }).toBeGreaterThan(0.3);
        expect(await sounding()).toBe(1);
        await expect.poll(async () => (await sentReferers(page)).other).toBe('none');
    });

    test('closing the lightbox ends the video, its copy and the changed policy @cross-browser', async ({ page }) => {
        const album = page.locator('#jzsa-e2e-video-lightbox');
        await gotoFixture(page, FIXTURE_URL);
        const before = await sentReferers(page);
        await album.scrollIntoViewIfNeeded();
        await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        await album.hover();
        await album.locator('.swiper-button-lightbox').click();
        await expect(album).toHaveClass(/jzsa-lightbox-active/);
        await album.locator('.swiper-slide-active .plyr__control--overlaid').click();
        await expect(album.locator('video.jzsa-video-upgrade')).toHaveCSS('opacity', '1', { timeout: 15_000 });

        await page.keyboard.press('Escape');
        await expect(album).not.toHaveClass(/jzsa-lightbox-active/);
        await expect.poll(() => album.locator('video').evaluateAll((videos) =>
            videos.filter((video) => !(video as HTMLVideoElement).paused).length)).toBe(0);
        // The policy comes back once the same video has loaded without a Referer.
        await expect.poll(() => sentReferers(page), { timeout: 20_000 }).toEqual(before);
    });

    test('an album that leaves the page is discarded, one that is only moved is not', async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await play(page);
        const player = (await page.locator(PLAYER).elementHandle())!;
        await page.locator(ALBUM).evaluate((album) => {
            const parent = album.parentNode!;
            album.remove();
            setTimeout(() => parent.appendChild(album), 100);
        });
        await page.waitForTimeout(1500);
        expect(await player.evaluate((video: any) => [!!video._jzsaPlyr, video.hasAttribute('src')])).toEqual([true, true]);

        // As the admin preview and page builders do.
        await page.locator(ALBUM).evaluate((album) => { album.parentElement!.innerHTML = ''; });
        await expect.poll(() => player.evaluate((video: any) =>
            [!!video._jzsaPlyr, video.hasAttribute('src'), (video._jzsaReferrerHolds || []).length, !!video._jzsaDisposePlayback])).toEqual([false, false, 0, false]);
    });
});
