import { test, expect, type Locator, type Page } from '@playwright/test';
import { gotoFixture } from '../support/navigation';
import { describe, layoutViolations, reveal, useAssetsRevision, waitForAlbum } from './layout-rules';

/**
 * Layout situations: each page holds one situation in every size, for the
 * Small Set (Classic) and the Large Set of controls. Every case is checked at
 * rest, with its controls revealed, and in its viewer where it has one.
 * Pages are seeded by tests/e2e/layout/layout-fixtures.php.
 */

const VIEWER_SITUATIONS = new Set(['center', 'left', 'right', 'profiles', 'slideshow', 'mosaic', 'regressions']);

async function checkSurfaces(page: Page, album: Locator, caseId: string, phase: string, problems: string[]): Promise<void> {
    const mode = await album.getAttribute('data-mode');
    if (mode === 'gallery') {
        const tiles = album.locator('.jzsa-gallery-item');
        const count = Math.min(await tiles.count(), 6);
        for (let i = 0; i < count; i++) {
            const tile = tiles.nth(i);
            // Tiles are planned when they come into view, as a visitor scrolls.
            await tile.scrollIntoViewIfNeeded();
            await tile.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            if (phase === 'revealed') await reveal(page, tile);
            problems.push(...describe(caseId, `${phase} tile ${i + 1}`, await layoutViolations(tile)));
        }
        return;
    }
    if (phase === 'revealed') await reveal(page, album);
    problems.push(...describe(caseId, phase, await layoutViolations(album)));
    if (mode === 'carousel') {
        const slides = album.locator('.swiper-slide-visible');
        const count = Math.min(await slides.count(), 4);
        for (let i = 0; i < count; i++) {
            problems.push(...describe(caseId, `${phase} slide ${i + 1}`, await layoutViolations(slides.nth(i))));
        }
    }
}

async function openViewer(page: Page, album: Locator): Promise<Locator | null> {
    const mode = await album.getAttribute('data-mode');
    if (mode === 'gallery') {
        await album.locator('.jzsa-gallery-item').first().click();
    } else {
        await reveal(page, album);
        const button = album.locator(':scope > .swiper-button-lightbox');
        if (!(await button.isVisible().catch(() => false))) return null;
        await button.evaluate((element: HTMLElement) => element.click());
    }
    const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
    await expect(viewer).toBeVisible({ timeout: 10_000 });
    await viewer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
    return viewer;
}

async function checkSituation(page: Page, name: string, viewers: boolean): Promise<string[]> {
    await useAssetsRevision(page);
    await gotoFixture(page, `/?pagename=layout-situation-${name}`);
    const cases = page.locator('.jzsa-layout-case');
    const total = await cases.count();
    expect(total, `situation ${name} has cases`).toBeGreaterThan(0);
    const problems: string[] = [];
    for (let i = 0; i < total; i++) {
        const container = cases.nth(i);
        const caseId = `${name}/${await container.getAttribute('data-case')}`;
        const album = container.locator('.jzsa-album:not(.jzsa-gallery-slideshow)').first();
        await album.scrollIntoViewIfNeeded();
        await waitForAlbum(album);
        await page.mouse.move(1, 1);
        await checkSurfaces(page, album, caseId, 'rest', problems);
        await checkSurfaces(page, album, caseId, 'revealed', problems);
        if (!viewers) continue;
        const viewer = await openViewer(page, album);
        if (!viewer) continue;
        await reveal(page, viewer);
        problems.push(...describe(caseId, 'lightbox', await layoutViolations(viewer, { viewer: true })));
        // Fullscreen entered from the lightbox must keep the same rules.
        const fullscreen = viewer.locator(':scope > .swiper-button-fullscreen');
        if (await fullscreen.isVisible().catch(() => false)) {
            await fullscreen.evaluate((element: HTMLElement) => element.click());
            await viewer.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
            await reveal(page, viewer);
            problems.push(...describe(caseId, 'fullscreen', await layoutViolations(viewer, { viewer: true })));
        }
        // Escape leaves fullscreen first, then the lightbox.
        const open = page.locator('.jzsa-album.jzsa-lightbox-active, .jzsa-album.jzsa-pseudo-fullscreen');
        for (let attempt = 0; attempt < 4 && await open.count(); attempt++) {
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
            if (!(await open.count())) break;
            // Some states ignore Escape until focus is inside; use the buttons then.
            await page.evaluate(() => {
                const fullscreen = document.querySelector('.jzsa-album.jzsa-pseudo-fullscreen > .swiper-button-fullscreen') as HTMLElement | null;
                const close = document.querySelector('.jzsa-album.jzsa-lightbox-active > .jzsa-lightbox-close') as HTMLElement | null;
                (fullscreen ?? close)?.click();
            });
            await page.waitForTimeout(300);
        }
        await expect(open).toHaveCount(0, { timeout: 5_000 });
    }
    return problems;
}

const SITUATIONS = ['regressions', 'collide', 'center', 'wrap', 'left', 'right', 'profiles', 'degrade', 'slideshow', 'mosaic', 'carousel', 'gallery'];

test.describe('Layout situations', () => {
    test.describe.configure({ timeout: 120_000 });

    for (const name of SITUATIONS) {
        test(`${name}: every size keeps the layout rules`, async ({ page }) => {
            await page.setViewportSize({ width: 1280, height: 900 });
            const problems = await checkSituation(page, name, VIEWER_SITUATIONS.has(name));
            expect(problems, problems.join('\n')).toEqual([]);
        });
    }

    for (const [device, width, height] of [['phone', 390, 760], ['desktop', 1280, 800]] as const) {
        test(`viewer on a ${device}: the gallery viewer keeps the layout rules`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            const problems = await checkSituation(page, 'viewer', true);
            expect(problems, problems.join('\n')).toEqual([]);
        });
    }
});
