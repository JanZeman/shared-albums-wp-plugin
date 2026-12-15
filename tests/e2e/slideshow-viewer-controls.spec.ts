import { test, expect, type Locator, type Page } from '@playwright/test';
import { gotoFixture } from './support/navigation';

const FIXTURE_URL = '/?pagename=slideshow-viewer-controls-fixture';
const LIGHTBOX_BUTTON = '.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)';
const FULLSCREEN_BUTTON = '.swiper-button-fullscreen:not(.jzsa-gallery-thumb-fs-btn)';
const backdrop = (page: Page) => page.locator('.jzsa-lightbox-backdrop');

async function waitForAlbum(page: Page, index: number): Promise<Locator> {
    const album = page.locator('.jzsa-album').nth(index);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    return album;
}

test.describe('Slideshow controls in viewer modes', () => {
    test.beforeEach(async ({ page }) => {
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator('.jzsa-album')).toHaveCount(2);
    });

    test('Lightbox keeps the play/pause button available for inline autoplay', async ({ page }) => {
        const album = await waitForAlbum(page, 0);
        await expect(album).toHaveAttribute('data-slideshow', 'auto');
        await expect(album).toHaveAttribute('data-lightbox-slideshow', 'disabled');

        await album.locator(LIGHTBOX_BUTTON).click({ force: true });
        await expect(backdrop(page)).toBeVisible();

        const lightboxAlbum = backdrop(page).locator('.jzsa-album');
        const playPause = lightboxAlbum.locator('.swiper-button-play-pause');
        await expect(playPause).toBeVisible();
        await expect(playPause).toHaveClass(/playing/, { timeout: 3_000 });

        await playPause.click({ force: true });
        await expect(playPause).not.toHaveClass(/playing/);
        await playPause.click({ force: true });
        await expect(playPause).toHaveClass(/playing/);
    });

    test('Fullscreen play/pause stays clear of the counter and slideshow progress', async ({ page }) => {
        const album = await waitForAlbum(page, 1);
        await expect(album).toHaveAttribute('data-slideshow', 'auto');
        await expect(album).toHaveAttribute('data-has-active-bottom-center', 'false');

        await album.locator(FULLSCREEN_BUTTON).click({ force: true });
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement), { timeout: 10_000 }).toBe(true);

        const playPause = album.locator('.swiper-button-play-pause');
        const pagination = album.locator('.swiper-pagination');
        const progress = album.locator('.swiper-slideshow-progress');
        await expect(playPause).toBeVisible();
        await expect(playPause).toHaveClass(/playing/, { timeout: 3_000 });
        await expect(pagination).toBeVisible();
        await expect(progress).toBeVisible();

        const intersections = await playPause.evaluate((button) => {
            const buttonRect = button.getBoundingClientRect();
            const overlaps = (selector: string) => {
                const element = button.parentElement?.querySelector(selector);
                if (!element) return false;
                const rect = element.getBoundingClientRect();
                return buttonRect.left < rect.right && buttonRect.right > rect.left &&
                    buttonRect.top < rect.bottom && buttonRect.bottom > rect.top;
            };
            return {
                counter: overlaps('.swiper-pagination'),
                progress: overlaps('.swiper-slideshow-progress'),
            };
        });
        expect(intersections).toEqual({ counter: false, progress: false });

        await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
        await expect.poll(() => page.evaluate(() => !!document.fullscreenElement), { timeout: 10_000 }).toBe(false);
    });
});
