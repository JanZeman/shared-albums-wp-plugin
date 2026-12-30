import { test, expect, type Page, type Locator } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from './support/navigation';

const FIXTURE_URL = '/?pagename=video-fixture';
const VIDEO = readFileSync(resolve(__dirname, 'fixtures/video-14s.mp4'));

async function installPlyrStub(page: Page): Promise<void> {
    await page.route('**/assets/vendor/plyr/plyr.min.js?**', async (route) => {
        await route.fulfill({
            contentType: 'application/javascript',
            body: `
                window.__jzsaVideoEvents = [];
                window.Plyr = class {
                    constructor(media, config) {
                        this.media = media;
                        this.config = config || {};
                        this.options = config || {};
                        this.playing = false;
                        this.currentTime = 0;
                        this.handlers = {};
                        const wrapper = media.closest('.jzsa-video-wrapper');
                        if (wrapper && !wrapper.querySelector('.plyr__control--overlaid')) {
                            const overlay = document.createElement('button');
                            overlay.type = 'button';
                            overlay.className = 'plyr__control plyr__control--overlaid';
                            overlay.setAttribute('aria-label', 'Play');
                            overlay.style.display = 'block';
                            overlay.style.position = 'absolute';
                            overlay.style.left = '50%';
                            overlay.style.top = '50%';
                            overlay.style.width = '44px';
                            overlay.style.height = '44px';
                            wrapper.appendChild(overlay);
                        }
                        if (wrapper && !wrapper.querySelector('.plyr__controls')) {
                            const controls = document.createElement('div');
                            controls.className = 'plyr__controls';
                            controls.style.display = 'block';
                            controls.style.width = '120px';
                            controls.style.height = '24px';
                            wrapper.appendChild(controls);
                        }
                        const mediaPause = media.pause;
                        media.pause = () => {
                            mediaPause.call(media);
                            this.playing = false;
                            this.currentTime = 0;
                            window.__jzsaVideoEvents.push({ type: 'native-pause', src: media.getAttribute('src') });
                            this.emit('pause');
                        };
                        media.addEventListener('pause', () => {
                            this.playing = false;
                            this.currentTime = 0;
                            window.__jzsaVideoEvents.push({ type: 'native-pause', src: media.getAttribute('src') });
                            this.emit('pause');
                        });
                    }
                    on(name, callback) {
                        this.handlers[name] = this.handlers[name] || [];
                        this.handlers[name].push(callback);
                    }
                    emit(name) {
                        (this.handlers[name] || []).forEach((callback) => callback());
                    }
                    play() {
                        this.playing = true;
                        this.currentTime = 0.2;
                        try { this.media.currentTime = 0.2; } catch (e) {}
                        window.__jzsaVideoEvents.push({ type: 'play', src: this.media.getAttribute('src') });
                        setTimeout(() => {
                            this.emit('playing');
                            this.emit('timeupdate');
                        }, 0);
                        return Promise.resolve();
                    }
                    pause() {
                        this.playing = false;
                        window.__jzsaVideoEvents.push({ type: 'plyr-pause', src: this.media.getAttribute('src') });
                        this.emit('pause');
                    }
                    stop() {
                        this.playing = false;
                        this.currentTime = 0;
                        try { this.media.currentTime = 0; } catch (e) {}
                        window.__jzsaVideoEvents.push({ type: 'stop', src: this.media.getAttribute('src') });
                        this.emit('pause');
                    }
                    destroy() {
                        window.__jzsaVideoEvents.push({ type: 'destroy', src: this.media.getAttribute('src') });
                    }
                };
            `,
        });
    });
}

/** Google's video URLs, with byte ranges, so the video element itself plays. */
async function serveGoogleVideos(page: Page): Promise<void> {
    await page.route(/googleusercontent\.com\/.*=(dv|m\d+)$/, async (route) => {
        const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || 'bytes=0-')!;
        const from = Number(range[1]);
        const to = range[2] ? Number(range[2]) : VIDEO.length - 1;
        await route.fulfill({
            status: 206,
            body: VIDEO.subarray(from, to + 1),
            contentType: 'video/mp4',
            headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${VIDEO.length}` },
        }).catch(() => {});
    });
}

/** Stopped: paused and back at the start (the recovery talks to the video element, not to Plyr). */
async function expectStopped(album: Locator): Promise<void> {
    await expect.poll(() => album.locator('video.jzsa-video-player').evaluateAll((videos: HTMLVideoElement[]) =>
        videos.length > 0 && videos.every((element) => element.paused && element.currentTime === 0))).toBe(true);
}

async function waitForAlbum(page: Page, index: number): Promise<Locator> {
    const album = page.locator('.jzsa-album.swiper:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(index);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    return album;
}

async function playActiveVideo(album: Locator): Promise<void> {
    const activeVideo = album.locator('.swiper-slide-active.jzsa-slide-video');
    await expect(activeVideo.locator('video.jzsa-video-player')).toBeAttached();
    await activeVideo.locator('.plyr__control--overlaid').click({ force: true });
    await expect(album).toHaveClass(/jzsa-video-playing/);
    await expect(activeVideo.locator('.plyr__controls')).toHaveCSS('display', 'block');
}

test.describe('Video - deterministic browser behavior', () => {
    test.beforeEach(async ({ page }) => {
        await installPlyrStub(page);
        await serveGoogleVideos(page);
        await gotoFixture(page, FIXTURE_URL);
    });

    test('mixed album renders video slides, image slides, and Plyr controls', async ({ page }) => {
        const album = await waitForAlbum(page, 0);

        await expect(album.locator('.jzsa-slide-video')).toHaveCount(2);
        await expect(album.locator('.swiper-slide img.jzsa-progressive-image')).toHaveCount(1);

        const activeVideo = album.locator('.swiper-slide-active.jzsa-slide-video');
        const video = activeVideo.locator('video.jzsa-video-player');
        await expect(video).toHaveAttribute('preload', 'none');
        await expect(video).toHaveAttribute('playsinline', '');
        await expect(video).toHaveAttribute('disablepictureinpicture', '');
        // Google videos play in Google's 720p rendition, not as the original file.
        await expect(video).toHaveAttribute('src', /jzsa-e2e-video-one=m22$/);
        // The player comes with the first play; until then only its play button.
        await expect(activeVideo.locator('.plyr__control--overlaid')).toBeAttached();
        await expect(activeVideo.locator('.plyr__controls')).toHaveCount(0);
        await activeVideo.locator('.plyr__control--overlaid').click({ force: true });
        await expect(activeVideo.locator('.plyr__controls')).toBeAttached();
        await expect(activeVideo.locator('.plyr__control--overlaid')).toHaveCount(1);
    });

    test('modern style skins the video overlay play control without changing playback', async ({ page }) => {
        const album = await waitForAlbum(page, 0);
        await album.evaluate((element) => element.setAttribute('data-jzsa-controls-style', 'soft'));
        const overlay = album.locator('.swiper-slide-active .plyr__control--overlaid');
        await expect(overlay).toBeAttached();
        await expect.poll(() => overlay.evaluate((button) => getComputedStyle(button, '::before').maskImage))
            .toContain('play.svg');

        await overlay.click({ force: true });
        await expect(album).toHaveClass(/jzsa-video-playing/);
    });

    test('clicking the video overlay enters playing state and reveals controls', async ({ page }) => {
        const album = await waitForAlbum(page, 0);

        await playActiveVideo(album);

        await expect(album.locator('.swiper-slide-active video.jzsa-video-player')).toHaveJSProperty('paused', false);
    });

    test('navigating away from a playing video stops and resets it', async ({ page }) => {
        const album = await waitForAlbum(page, 0);
        await playActiveVideo(album);

        await album.locator('.swiper-button-next').click({ force: true });

        await expect(album).not.toHaveClass(/jzsa-video-playing/);
        const activeIndex = await album.locator('.swiper-slide-active').getAttribute('data-swiper-slide-index');
        expect(activeIndex).not.toBe('0');
        // Stopped: a pause and a return to the beginning.
        await expectStopped(album);
    });

    test('entering native fullscreen stops inline video playback first', async ({ page }) => {
        const album = await waitForAlbum(page, 0);
        await playActiveVideo(album);

        await album.locator('.swiper-button-fullscreen:not(.jzsa-gallery-thumb-fs-btn)').click({ force: true });

        await expect(album).not.toHaveClass(/jzsa-video-playing/);
        // Paused at its moment, not rewound: the switch carries a playing video on from there.
        await expect.poll(() => album.locator('video.jzsa-video-player').evaluateAll((videos: HTMLVideoElement[]) =>
            videos.length > 0 && videos.every((element) => element.paused))).toBe(true);

        await page.keyboard.press('Escape');
    });

    test('closing lightbox leaves nothing playing inside the overlay, and the video carries on in the page', async ({ page }) => {
        const album = await waitForAlbum(page, 1);
        await album.locator('.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)').click({ force: true });

        const lightboxAlbum = page.locator('.jzsa-lightbox-backdrop .jzsa-album');
        await expect(lightboxAlbum).toBeVisible();
        await playActiveVideo(lightboxAlbum);

        await page.locator('.jzsa-lightbox-close').click();

        await expect(page.locator('.jzsa-lightbox-backdrop')).not.toBeVisible();
        // The video moves back into the page and goes on there (3.0.8): one video plays,
        // none of them inside the closed overlay.
        await expect.poll(() => page.evaluate(() => Array.from(document.querySelectorAll('video.jzsa-video-player'))
            .filter((video) => !(video as HTMLVideoElement).paused)
            .map((video) => !!video.closest('.jzsa-lightbox-backdrop')))).toEqual([false]);
    });
});
