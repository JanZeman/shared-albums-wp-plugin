import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { gotoFixture } from '../support/navigation';
import { describe, layoutViolations, reveal, useAssetsRevision, waitForAlbum } from './layout-rules';

/**
 * Video layout: a slider of videos in every style and in small sizes. The
 * controls of the video (play button, control bar) share the photo with the
 * album's own controls, so every layout rule is checked on a video slide
 *   - before it plays,
 *   - while it plays,
 *   - after the visitor paused it,
 * inline and in the lightbox. Google's video URLs are answered with a small
 * local video; the page is seeded by tests/e2e/layout/layout-fixtures.php.
 */

const VIDEO = readFileSync(resolve(__dirname, 'fixtures/video.webm'));

async function serveLocalVideo(page: Page): Promise<void> {
    await page.route(/googleusercontent\.com\/.*(=dv|=m\d+)/, (route) => route.fulfill({
        body: VIDEO,
        contentType: 'video/webm',
        headers: { 'accept-ranges': 'bytes' },
    }));
}

/** Move to the next video slide; returns false when the album has none. */
async function showVideoSlide(album: Locator): Promise<boolean> {
    for (let i = 0; i < 9; i++) {
        if (await album.locator('.swiper-slide-active.jzsa-slide-video').count()) return true;
        await album.locator(':scope > .swiper-button-next').evaluate((element: HTMLElement) => element.click());
        await album.evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
    }
    return false;
}

async function checkVideoStates(page: Page, album: Locator, caseId: string, where: string, viewer: boolean, problems: string[]): Promise<void> {
    if (!(await showVideoSlide(album))) {
        problems.push(`${caseId} [${where}] the album has no video slide to check`);
        return;
    }
    const slide = album.locator('.swiper-slide-active.jzsa-slide-video');
    await reveal(page, album);
    problems.push(...describe(caseId, `${where} video at rest`, await layoutViolations(album, { viewer, hiddenNeedsNoRoom: true })));

    await slide.locator('.plyr__control--overlaid').evaluate((element: HTMLElement) => element.click());
    await expect(album).toHaveClass(/jzsa-video-playing/, { timeout: 10_000 });
    await reveal(page, album);
    await album.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
    problems.push(...describe(caseId, `${where} video playing`, await layoutViolations(album, { viewer, hiddenNeedsNoRoom: true })));

    // The control bar's own play button pauses the video again.
    await slide.locator('.plyr__controls [data-plyr="play"]').first().evaluate((element: HTMLElement) => element.click());
    await album.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
    await reveal(page, album);
    problems.push(...describe(caseId, `${where} video paused`, await layoutViolations(album, { viewer, hiddenNeedsNoRoom: true })));
}

async function closeViewer(page: Page): Promise<void> {
    for (let i = 0; i < 4; i++) {
        if (!(await page.locator('.jzsa-album.jzsa-lightbox-active, .jzsa-album.jzsa-pseudo-fullscreen').count())) return;
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
    }
    const close = page.locator('.jzsa-album.jzsa-lightbox-active > .jzsa-lightbox-close');
    if (await close.count()) await close.evaluate((element: HTMLElement) => element.click());
}

for (const device of ['phone', 'desktop'] as const) {
    test(`video controls on a ${device}: every size keeps the layout rules`, async ({ page }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(device === 'phone' ? { width: 390, height: 760 } : { width: 1280, height: 800 });
        await useAssetsRevision(page);
        await serveLocalVideo(page);
        await gotoFixture(page, '/?pagename=layout-situation-video');
        const cases = page.locator('.jzsa-layout-case');
        const total = await cases.count();
        expect(total).toBeGreaterThan(0);
        const problems: string[] = [];
        for (let i = 0; i < total; i++) {
            const container = cases.nth(i);
            const caseId = `video/${await container.getAttribute('data-case')}`;
            const album = container.locator('.jzsa-album').first();
            await album.scrollIntoViewIfNeeded();
            await waitForAlbum(album);
            await page.mouse.move(1, 1);
            await checkVideoStates(page, album, caseId, 'inline', false, problems);

            await page.mouse.move(1, 1);
            await reveal(page, album);
            const button = album.locator(':scope > .swiper-button-lightbox');
            if (await button.isVisible().catch(() => false)) {
                await button.evaluate((element: HTMLElement) => element.click());
                const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
                await expect(viewer).toBeVisible({ timeout: 10_000 });
                await viewer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
                await checkVideoStates(page, viewer, caseId, 'lightbox', true, problems);
                // Fullscreen entered from the lightbox keeps the same rules.
                const fullscreen = viewer.locator(':scope > .swiper-button-fullscreen');
                if (await fullscreen.isVisible().catch(() => false)) {
                    await fullscreen.evaluate((element: HTMLElement) => element.click());
                    await viewer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
                    await checkVideoStates(page, viewer, caseId, 'lightbox fullscreen', true, problems);
                }
                await closeViewer(page);
            }
        }
        expect(problems, problems.join('\n')).toEqual([]);
    });
}

test('video tiles and carousel slides keep the layout rules', async ({ page }) => {
    test.setTimeout(240_000);
    await useAssetsRevision(page);
    await serveLocalVideo(page);
    await gotoFixture(page, '/?pagename=layout-situation-video-tiles');
    const cases = page.locator('.jzsa-layout-case');
    const total = await cases.count();
    expect(total).toBeGreaterThan(0);
    const problems: string[] = [];
    let videosChecked = 0;
    for (let i = 0; i < total; i++) {
        const container = cases.nth(i);
        const caseId = `video-tiles/${await container.getAttribute('data-case')}`;
        const album = container.locator('.jzsa-album:not(.jzsa-gallery-slideshow)').first();
        await album.scrollIntoViewIfNeeded();
        await waitForAlbum(album);
        const mode = await album.getAttribute('data-mode');
        const surfaces = mode === 'gallery'
            ? album.locator('.jzsa-gallery-item-video')
            : album.locator('.swiper-slide.jzsa-slide-video');
        const albumBox = await album.boundingBox();
        let played = 0;
        for (let n = 0; n < await surfaces.count() && played < 3; n++) {
            const surface = surfaces.nth(n);
            // Only the slides that can be seen in the carousel.
            const box = await surface.boundingBox();
            if (mode !== 'gallery' && (!box || !albumBox || box.x + box.width <= albumBox.x + 1 || box.x >= albumBox.x + albumBox.width - 1)) continue;
            played++;
            await surface.scrollIntoViewIfNeeded();
            await surface.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            await reveal(page, surface);
            problems.push(...describe(caseId, `video ${n + 1} at rest`, await layoutViolations(surface, { hiddenNeedsNoRoom: true })));
            const overlay = surface.locator('.plyr__control--overlaid').first();
            if (!(await overlay.count())) continue;
            await overlay.evaluate((element: HTMLElement) => element.click());
            await surface.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1200)));
            await reveal(page, surface);
            problems.push(...describe(caseId, `video ${n + 1} playing`, await layoutViolations(surface, { hiddenNeedsNoRoom: true })));
            videosChecked++;
            // Bottom text never moves up over the picture for the video's control bar: it is hidden while the bar is shown.
            const movedUp = await surface.evaluate((host) => {
                const bar = host.querySelector('.plyr__controls');
                if (!bar || !(bar as HTMLElement).offsetWidth) return [];
                const barTop = bar.getBoundingClientRect().top;
                return Array.from(host.querySelectorAll(':scope > .jzsa-info-stack-bottom > .jzsa-info-box, :scope > .jzsa-carousel-tile-info-box.jzsa-info-bottom'))
                    .filter((box) => getComputedStyle(box).display !== 'none' && getComputedStyle(box).visibility !== 'hidden' && box.getBoundingClientRect().height > 0 &&
                        box.getBoundingClientRect().bottom <= barTop + 1)
                    .map((box) => (box.textContent || '').trim());
            });
            if (movedUp.length) problems.push(`${caseId} [video ${n + 1} playing] bottom text moved up above the control bar: ${movedUp.join(', ')}`);
            await page.keyboard.press('Escape');
        }
    }
    expect(videosChecked, 'videos that were played').toBeGreaterThan(0);
    expect(problems, problems.join('\n')).toEqual([]);
});
