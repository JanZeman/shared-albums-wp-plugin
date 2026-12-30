import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

/**
 * What every video on a page with several of them shows while the visitor starts one
 * after another. Videos load slowly here, in small pieces, so a video is still loading
 * when the next one starts, as on a phone: that is when the page closes its frame.
 */

const GALLERY_URL = '/?pagename=video-gallery-fixture';
const GALLERY = '.jzsa-gallery-album';
const SLIDER = '.jzsa-album[data-mode="slider"]:not(.jzsa-gallery-slideshow)';
const VIDEO = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));
const VIDEO_1080P = readFileSync(resolve(__dirname, 'fixtures/video-14s-1080p.mp4'));
const PIECE = 16 * 1024;

async function serveSlowly(page: Page): Promise<void> {
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const rendition = /=(\w+)$/.exec(route.request().url())![1];
        if (rendition !== 'dv' && (await route.request().allHeaders()).referer) {
            await route.fulfill({ status: 403, body: '' });
            return;
        }
        const video = rendition === 'm37' ? VIDEO_1080P : VIDEO;
        if (!route.request().headers().range) {
            // Playwright WebKit leaves the Range header out of a routed request: it gets the
            // whole video, late, as a part would make it take the part for all of it.
            await new Promise((done) => setTimeout(done, 500));
            await route.fulfill({ status: 200, body: video, contentType: 'video/mp4' }).catch(() => {});
            return;
        }
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range!)!;
        const from = Number(range[1]);
        const to = Math.min(range[2] ? Number(range[2]) : video.length - 1, from + PIECE - 1);
        await new Promise((done) => setTimeout(done, 250));
        await route.fulfill({
            status: 206,
            body: video.subarray(from, to + 1),
            contentType: 'video/mp4',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${video.length}` },
        }).catch(() => {});
    });
}

type Look = {
    time: number; paused: boolean; button: boolean; duration: boolean; bar: boolean; frame: boolean; still: boolean;
};

/** What the visitor sees of one video. */
function look(wrapper: Locator): Promise<Look> {
    return wrapper.evaluate((element) => {
        const video = element.querySelector('video.jzsa-video-player') as HTMLVideoElement;
        const shown = (node: Element | null, min = 0.5) => {
            if (!node) return false;
            const style = getComputedStyle(node);
            const box = node.getBoundingClientRect();
            return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) >= min && box.width > 0;
        };
        return {
            time: video.currentTime,
            paused: video.paused,
            button: shown(element.querySelector('.plyr__control--overlaid')),
            duration: shown(element.querySelector('.jzsa-video-duration')),
            bar: !!element.querySelector('.plyr__controls') && element.classList.contains('jzsa-video-paused'),
            frame: shown(element.querySelector('.jzsa-video-frame')),
            still: shown(element.querySelector('.jzsa-video-still')),
        };
    });
}

const tile = (page: Page, n: number) => page.locator(`${GALLERY} .jzsa-gallery-item-video .jzsa-video-wrapper`).nth(n);
const sliderVideo = (page: Page) => page.locator(`${SLIDER} .swiper-slide-active .jzsa-video-wrapper`);

async function ready(page: Page): Promise<void> {
    for (const album of [GALLERY, SLIDER]) {
        await page.locator(album).first().scrollIntoViewIfNeeded();
        await expect(page.locator(album).first()).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    }
    await page.locator(GALLERY).scrollIntoViewIfNeeded();
}

async function start(wrapper: Locator): Promise<void> {
    await wrapper.scrollIntoViewIfNeeded();
    await wrapper.locator('.plyr__control--overlaid').click();
}

async function playsPast(wrapper: Locator, seconds: number): Promise<void> {
    await expect.poll(async () => (await look(wrapper)).time, { timeout: 15_000 }).toBeGreaterThan(seconds);
    expect((await look(wrapper)).paused).toBe(false);
}

/** R1: at the start. Polled: buttons fade in and out. */
async function expectAtStart(wrapper: Locator): Promise<void> {
    await expect.poll(() => look(wrapper)).toMatchObject({ paused: true, button: true, duration: true, bar: false, frame: false, still: false });
    expect((await look(wrapper)).time).toBeLessThan(0.05);
}

/** R4/R5/R10: paused where it was, with its picture and its bar. */
async function expectPausedAt(wrapper: Locator, at: number): Promise<Look> {
    await expect.poll(() => look(wrapper)).toMatchObject({ paused: true, button: false, duration: false, bar: true, frame: false, still: true });
    const state = await look(wrapper);
    expect(state.time).toBeGreaterThan(at - 0.5);
    return state;
}

/** Playing: its frame, no button, no duration. */
async function expectPlaying(wrapper: Locator): Promise<void> {
    await expect.poll(() => look(wrapper)).toMatchObject({ paused: false, button: false, duration: false, frame: true, still: false });
}

test.describe('Several videos on a page', () => {
    // A Retina screen: the fixture's small sliders then need 720p (a 1x screen gets 360p there).
    test.use({ deviceScaleFactor: 2 });

    test.beforeEach(async ({ page }) => {
        await serveSlowly(page);
        await gotoFixture(page, GALLERY_URL);
        await ready(page);
    });

    test('R1 R2: a video starts from its button, and button and duration go once it plays @cross-browser', async ({ page }) => {
        await expectAtStart(tile(page, 0));
        await start(tile(page, 0));
        await playsPast(tile(page, 0), 0.5);
        await expectPlaying(tile(page, 0));
    });

    test('R3 R4 R10: starting another video pauses the one playing where it is, with its picture and bar @cross-browser', async ({ page }) => {
        await start(tile(page, 0));
        await playsPast(tile(page, 0), 1);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 0.3);
        const first = await expectPausedAt(tile(page, 0), 1);
        await expectPlaying(tile(page, 1));
        // It stays so while the other plays.
        await page.waitForTimeout(1000);
        expect(await look(tile(page, 0))).toEqual(first);
    });

    test('R5: a paused video whose frame is closed keeps its moment, picture and bar @cross-browser', async ({ page }) => {
        await start(tile(page, 0));
        await playsPast(tile(page, 0), 1);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 1);
        await start(sliderVideo(page));
        await playsPast(sliderVideo(page), 0.3);
        // Scrolled away, one of them loses its frame: the page keeps two, the playing one
        // and the one before (Firefox closes a paused one that still downloads earlier).
        await page.setViewportSize({ width: 1280, height: 400 });
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.locator(`${GALLERY} .jzsa-video-frame`)).toHaveCount(1);
        await tile(page, 0).scrollIntoViewIfNeeded();
        await expectPausedAt(tile(page, 0), 1);
        await expectPausedAt(tile(page, 1), 1);
    });

    test('R4: a video still loading when another starts pauses where it is too @cross-browser', async ({ page, browserName }) => {
        await start(tile(page, 0));
        test.skip(browserName === 'webkit', 'Playwright WebKit sends no Range header to a route: no slow download.');
        await playsPast(tile(page, 0), 0.5);
        // Still loading: the slow server has not sent all of it yet.
        expect(await tile(page, 0).evaluate((element) => (element.querySelector('video.jzsa-video-player') as HTMLVideoElement).networkState)).toBe(2);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 0.3);
        await expectPausedAt(tile(page, 0), 0.5);
    });

    test('R6: a paused video goes on from its moment, without its duration coming back @cross-browser', async ({ page }) => {
        await start(tile(page, 0));
        await playsPast(tile(page, 0), 1);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 1);
        await start(sliderVideo(page));
        await playsPast(sliderVideo(page), 0.3);
        const pausedAt = (await look(tile(page, 0))).time;
        await tile(page, 0).scrollIntoViewIfNeeded();
        await tile(page, 0).locator('.plyr__controls [data-plyr="play"]').click();
        // While it gets going again: no duration, no big button.
        for (let i = 0; i < 10; i++) {
            const state = await look(tile(page, 0));
            expect(state.duration).toBe(false);
            if (!state.paused && state.time > pausedAt + 0.2) break;
            await page.waitForTimeout(100);
        }
        await playsPast(tile(page, 0), pausedAt + 0.3);
        await expectPlaying(tile(page, 0));
        await expectPausedAt(sliderVideo(page), 0.3);
    });

    for (const others of [1, 2]) {
        // Only the control bar goes on: a click on the video itself does nothing (no hidden button).
        for (const control of ['bar'] as const) {
            test(`R6: going on ${others > 1 ? 'without its frame' : 'with its frame'} never shows an earlier picture (${control}) @cross-browser`, async ({ page }) => {
                await start(tile(page, 0));
                await playsPast(tile(page, 0), 2);
                await start(tile(page, 1));
                await playsPast(tile(page, 1), 1);
                if (others > 1) {
                    await start(sliderVideo(page));
                    await playsPast(sliderVideo(page), 0.3);
                }
                let paused = tile(page, 0);
                if (others > 1) {
                    // Scrolled away and back: one of the two has lost its frame meanwhile.
                    await page.setViewportSize({ width: 1280, height: 400 });
                    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
                    await expect(page.locator(`${GALLERY} .jzsa-video-frame`)).toHaveCount(1);
                    if (await tile(page, 1).locator('.jzsa-video-frame').count() === 0) {
                        paused = tile(page, 1);
                    }
                }
                await paused.scrollIntoViewIfNeeded();
                const pausedAt = (await expectPausedAt(paused, 1)).time;
                // What the tile shows on every painted frame until it plays on.
                await paused.evaluate((element) => {
                    const seen: string[] = [];
                    (window as any).jzsaSeen = seen;
                    const shown = (node: Element | null) => !!node && getComputedStyle(node).visibility === 'visible' && getComputedStyle(node).display !== 'none';
                    const watch = () => {
                        const frame = element.querySelector('.jzsa-video-frame') as HTMLIFrameElement | null;
                        const real = frame && frame.contentDocument && frame.contentDocument.querySelector('video:not(.jzsa-video-upgrade)') as HTMLVideoElement | null;
                        if (shown(element.querySelector('.jzsa-video-still'))) seen.push('still');
                        else if (shown(frame)) seen.push('frame@' + (real ? (real.readyState >= 2 ? real.currentTime.toFixed(2) : 'empty') : 'none'));
                        else seen.push('poster');
                        if (seen.length < 600) requestAnimationFrame(watch);
                    };
                    requestAnimationFrame(watch);
                });
                await paused.locator('.plyr__controls [data-plyr="play"]').click();
                await playsPast(paused, pausedAt + 0.5);
                const seen: string[] = await page.evaluate(() => (window as any).jzsaSeen.slice());
                const wrong = seen.filter((what) => what === 'poster' || what === 'frame@empty' || what === 'frame@none' ||
                    (what.startsWith('frame@') && Number(what.slice(6)) < pausedAt - 0.3));
                expect(wrong, `pausedAt ${pausedAt.toFixed(2)}: ${[...new Set(seen)].slice(0, 30).join(' ')}`).toEqual([]);
            });
        }
    }

    test('R11: paused videos on the screen keep their frames and go on at once @cross-browser', async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 1600 });
        const three = [tile(page, 0), tile(page, 1), sliderVideo(page)];
        for (const video of three) {
            await start(video);
            await playsPast(video, 1.5);
        }
        // Three frames: more than the two kept otherwise, because all three are on the screen.
        for (const video of three) {
            await expect(video.locator('.jzsa-video-frame')).toHaveCount(1);
        }
        await expectPausedAt(tile(page, 0), 1.5);
        const pausedAt = (await look(tile(page, 0))).time;
        await tile(page, 0).locator('.plyr__controls [data-plyr="play"]').click();
        // At once: it has what it needs in its frame.
        await expect.poll(async () => (await look(tile(page, 0))).time, { timeout: 1000 }).toBeGreaterThan(pausedAt + 0.1);
        await expectPlaying(tile(page, 0));
    });

    test('R12: paused videos scrolled away lose their frames beyond the two kept @cross-browser', async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 1600 });
        const three = [tile(page, 0), tile(page, 1), sliderVideo(page)];
        for (const video of three) {
            await start(video);
            await playsPast(video, 1.5);
        }
        await three[2].locator('.plyr__controls [data-plyr="play"]').click(); // Paused by the visitor.
        await expect.poll(async () => (await look(three[2])).paused).toBe(true);
        await page.setViewportSize({ width: 1400, height: 400 });
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        // The two most recent keep theirs, the oldest one loses it.
        await expect(tile(page, 0).locator('.jzsa-video-frame')).toHaveCount(0);
        await expect(three[2].locator('.jzsa-video-frame')).toHaveCount(1);
        // Back on the screen: still its picture and moment.
        await tile(page, 0).scrollIntoViewIfNeeded();
        await expectPausedAt(tile(page, 0), 1.5);
    });

    test('R13: when the playing video runs out of data, a paused one that still downloads gives way @cross-browser', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'Playwright WebKit sends no Range header to a route: no slow download.');
        /** A part of a video, as asked for, at most piece bytes. */
        const part = (route: Route, piece: number) => {
            const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
            const from = Number(range[1]);
            return { from, to: Math.min(range[2] ? Number(range[2]) : VIDEO.length - 1, from + piece - 1) };
        };
        const send = (route: Route, from: number, to: number) => route.fulfill({
            status: 206, body: VIDEO.subarray(from, to + 1), contentType: 'video/mp4',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${VIDEO.length}` },
        }).catch(() => {});
        // The first video downloads slowly, so it still downloads once paused.
        await page.route(/jzsa-e2e-video-one=m22$/, async (route) => {
            const { from, to } = part(route, 8 * 1024);
            await new Promise((done) => setTimeout(done, 500));
            await send(route, from, to);
        });
        // The second one gets its first 64 KB at once, and the rest only once the first has
        // given way: until then it runs out of data while it plays.
        let giveWay = () => {};
        const gaveWay = new Promise<void>((done) => { giveWay = done; });
        const FIRST_PART = 64 * 1024;
        await page.route(/jzsa-e2e-video-two=m22$/, async (route) => {
            const { from, to } = part(route, 16 * 1024);
            if (from >= FIRST_PART && from < VIDEO.length - 32 * 1024) {
                await gaveWay;
            }
            await send(route, from, from < FIRST_PART ? Math.min(to, FIRST_PART - 1) : to);
        });

        await start(tile(page, 0));
        await playsPast(tile(page, 0), 1);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 0.3);
        // Not on its start: the paused one on the screen keeps its frame while the other gets going.
        await expect(tile(page, 0).locator('.jzsa-video-frame')).toHaveCount(1);
        await expectPausedAt(tile(page, 0), 1);

        // Out of data while playing: the paused one gives way, with its moment, picture and bar.
        await expect(tile(page, 0).locator('.jzsa-video-frame')).toHaveCount(0, { timeout: 20_000 });
        giveWay();
        await expectPausedAt(tile(page, 0), 1);
        const stoppedAt = (await look(tile(page, 1))).time;
        await playsPast(tile(page, 1), stoppedAt + 0.5);
    });

    test('R7: a start still pending ends once another video starts @cross-browser', async ({ page }) => {
        // The first video gets nothing yet: its start stays pending.
        await page.route(/jzsa-e2e-video-one=m\d+$/, () => { /* never answered */ });
        await start(tile(page, 0));
        await expect(tile(page, 0).locator('.plyr__control--overlaid')).toHaveClass(/jzsa-plyr-loading/);
        await start(tile(page, 1));
        await playsPast(tile(page, 1), 0.3);
        await expect.poll(async () => (await look(tile(page, 0))).button).toBe(true);
        await expectAtStart(tile(page, 0));
    });

    test('R8: browsing away from a video takes it back to the start @cross-browser', async ({ page }) => {
        await start(sliderVideo(page));
        await playsPast(sliderVideo(page), 1);
        const slider = page.locator(SLIDER);
        await expect.poll(() => slider.evaluate((album: any) => album.swiper.animating)).toBe(false);
        await slider.locator(':scope > .swiper-button-next').click();
        await expect.poll(() => slider.evaluate((album: any) => album.swiper.animating)).toBe(false);
        await slider.locator(':scope > .swiper-button-prev').click();
        await expect.poll(() => slider.evaluate((album: any) => album.swiper.animating)).toBe(false);
        await expect.poll(async () => (await look(sliderVideo(page))).time).toBeLessThan(0.05);
        await expectAtStart(sliderVideo(page));
    });

    test('R9: a video at its end goes back to the start @cross-browser', async ({ page }) => {
        await start(tile(page, 0));
        await playsPast(tile(page, 0), 0.5);
        await tile(page, 0).evaluate((element) => {
            const video = element.querySelector('video.jzsa-video-player') as HTMLVideoElement;
            video.currentTime = video.duration - 0.3;
        });
        await expect.poll(async () => { const state = await look(tile(page, 0)); return state.paused && state.time < 0.05; }, { timeout: 15_000 }).toBe(true);
        await expectAtStart(tile(page, 0));
    });
});
