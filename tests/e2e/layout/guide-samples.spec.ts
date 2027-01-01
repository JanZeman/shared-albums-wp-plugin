import { test, expect, type Locator, type Page } from '@playwright/test';
import { gotoFixture } from '../support/navigation';
import { describe, layoutViolations, reveal, useAssetsRevision, waitForAlbum } from './layout-rules';

/**
 * Every Guide sample, on a frontend page, at a phone, tablet and desktop
 * width. Each sample is checked at rest and with its controls revealed; its
 * viewer is opened on the phone and the desktop. The samples are copied from
 * the Guide by tests/e2e/layout/layout-fixtures.php, so a new sample is
 * covered without changing this file.
 */

const WIDTHS = [['phone', 390, 760], ['tablet', 768, 1024], ['desktop', 1280, 800]] as const;
const MAX_PAGES = 20;

async function samplePages(page: Page): Promise<number> {
    let count = 0;
    for (let i = 1; i <= MAX_PAGES; i++) {
        const response = await page.request.get(`/?pagename=layout-guide-samples-${i}`);
        if (!response.ok()) break;
        count = i;
    }
    return count;
}

async function checkAlbum(page: Page, album: Locator, caseId: string, phase: string, problems: string[]): Promise<void> {
    const mode = await album.getAttribute('data-mode');
    if (mode === 'gallery') {
        const tiles = album.locator('.jzsa-gallery-item:visible');
        const count = Math.min(await tiles.count(), 4);
        for (let i = 0; i < count; i++) {
            const tile = tiles.nth(i);
            await tile.scrollIntoViewIfNeeded();
            await tile.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            if (phase === 'revealed') await reveal(page, tile);
            problems.push(...describe(caseId, `${phase} tile ${i + 1}`, await layoutViolations(tile)));
        }
        return;
    }
    if (phase === 'revealed') await reveal(page, album);
    problems.push(...describe(caseId, phase, await layoutViolations(album)));
}

async function checkViewer(page: Page, album: Locator, caseId: string, problems: string[]): Promise<void> {
    const mode = await album.getAttribute('data-mode');
    let opened = false;
    if (mode === 'gallery' && await album.getAttribute('data-lightbox-toggle') !== 'disabled') {
        // The tile's own lightbox button. A click elsewhere on a tile can hit its
        // "open in Google Photos" button, whose new tab leaves this page in the
        // background, where every animation frame takes seconds.
        const button = album.locator('.jzsa-gallery-item:visible').first().locator('.jzsa-gallery-thumb-fs-btn.swiper-button-lightbox');
        if (await button.count()) {
            await button.first().evaluate((element: HTMLElement) => element.click());
            opened = true;
        }
    } else {
        await reveal(page, album);
        const button = album.locator(':scope > .swiper-button-lightbox');
        if (await button.isVisible().catch(() => false)) {
            await button.evaluate((element: HTMLElement) => element.click());
            opened = true;
        }
    }
    if (!opened) return;
    const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
    // isVisible() does not wait, so wait for the viewer to open.
    if (!(await viewer.waitFor({ timeout: 3_000 }).then(() => true, () => false))) return;
    await viewer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
    await reveal(page, viewer);
    problems.push(...describe(caseId, 'lightbox', await layoutViolations(viewer, { viewer: true })));
    await page.keyboard.press('Escape');
    await expect(page.locator('.jzsa-album.jzsa-lightbox-active')).toHaveCount(0, { timeout: 5_000 });
}

test.describe('Layout of the Guide samples', () => {
    test.describe.configure({ timeout: 240_000 });

    for (const [device, width, height] of WIDTHS) {
        test(`every Guide sample keeps the layout rules on a ${device}`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await useAssetsRevision(page);
            const pages = await samplePages(page);
            expect(pages, 'Guide sample pages were seeded').toBeGreaterThan(0);
            // A sample's control may open a new tab. Close it, so that this page stays in front.
            page.context().on('page', (popup) => popup.close());
            const problems: string[] = [];
            let checked = 0;
            for (let p = 1; p <= pages; p++) {
                await gotoFixture(page, `/?pagename=layout-guide-samples-${p}`);
                const cases = page.locator('.jzsa-layout-case');
                const total = await cases.count();
                for (let i = 0; i < total; i++) {
                    const container = cases.nth(i);
                    const caseId = `${await container.getAttribute('data-case')} @${width}`;
                    const album = container.locator('.jzsa-album:not(.jzsa-gallery-slideshow)').first();
                    if (!(await album.count())) continue;
                    await album.scrollIntoViewIfNeeded();
                    // A sample can show an error on purpose (Sample 94) and never load.
                    const loadStarted = Date.now();
                    const loaded = await waitForAlbum(album).then(() => true, () => false);
                    if (process.env.JZSA_LAYOUT_TIMING) console.log(`${caseId} load ${Date.now() - loadStarted} ms ${loaded}`);
                    if (!loaded) continue;
                    checked++;
                    await page.mouse.move(1, 1);
                    await checkAlbum(page, album, caseId, 'rest', problems);
                    await checkAlbum(page, album, caseId, 'revealed', problems);
                    const started = Date.now();
                    if (device !== 'tablet') await checkViewer(page, album, caseId, problems);
                    if (process.env.JZSA_LAYOUT_TIMING) console.log(`${caseId} viewer ${Date.now() - started} ms`);
                }
            }
            expect(checked, 'Guide samples checked').toBeGreaterThan(60);
            expect(problems, problems.join('\n')).toEqual([]);
        });
    }
});
