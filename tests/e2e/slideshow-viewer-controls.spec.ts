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

    test('Right-to-left sites keep every control and put the next arrow on the left', async ({ page }) => {
        await page.route((url) => url.href.includes('slideshow-viewer-controls-fixture'), async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: (await response.text()).replace('<html', '<html dir="rtl"') });
        });
        await gotoFixture(page, FIXTURE_URL);
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        const album = await waitForAlbum(page, 1);
        await album.hover();
        await page.waitForTimeout(500);
        for (const control of ['.swiper-button-prev', '.swiper-button-next', '.swiper-button-play-pause', '.swiper-pagination']) {
            await expect(album.locator(control)).toBeVisible();
        }
        const previous = await album.locator('.swiper-button-prev').boundingBox();
        const next = await album.locator('.swiper-button-next').boundingBox();
        expect(next!.x + next!.width).toBeLessThan(previous!.x);
    });

    for (const style of ['classic', 'outline', 'soft', 'circular']) {
        test(`Common theme button CSS does not hide the ${style} controls`, async ({ page }) => {
            const album = await waitForAlbum(page, 1);
            await page.addStyleTag({ content: 'a, button { transition: all 0.3s; } button { min-width: 120px; min-height: 60px; padding: 20px 30px !important; }' });
            await album.evaluate((element, value) => element.setAttribute('data-jzsa-controls-style', value), style);
            await album.hover();
            await page.waitForTimeout(500);
            for (const control of ['.swiper-button-prev', '.swiper-button-next', '.swiper-button-play-pause', '.swiper-pagination']) {
                await expect(album.locator(control)).toBeVisible();
            }
        });
    }

    for (const style of ['classic', 'outline', 'soft', 'circular']) {
        test(`Fullscreen keeps every ${style} control, enlarged with its icon and text`, async ({ page }) => {
            const album = await waitForAlbum(page, 1);
            await album.evaluate((element, value) => element.setAttribute('data-jzsa-controls-style', value), style);
            const iconSize = (selector: string) => album.locator(selector).evaluate((button) => {
                const scale = button.getBoundingClientRect().width / (button as HTMLElement).offsetWidth;
                return parseFloat(getComputedStyle(button, '::after').width) * scale;
            });
            const inlineIcon = await iconSize(FULLSCREEN_BUTTON);

            await album.locator(FULLSCREEN_BUTTON).click({ force: true });
            await expect.poll(() => page.evaluate(() => !!document.fullscreenElement), { timeout: 10_000 }).toBe(true);
            await page.mouse.move(400, 300);

            for (const control of [FULLSCREEN_BUTTON, '.swiper-button-prev', '.swiper-button-next', '.swiper-button-play-pause', '.swiper-pagination']) {
                await expect(album.locator(control)).toBeVisible();
            }
            await expect.poll(() => iconSize(FULLSCREEN_BUTTON)).toBeCloseTo(inlineIcon * 1.25, 0);
            const textOffset = await album.locator('.swiper-pagination').evaluate((counter) => {
                const range = document.createRange();
                range.selectNodeContents(counter);
                const text = range.getBoundingClientRect();
                const pill = counter.getBoundingClientRect();
                return Math.abs((text.top + text.bottom) - (pill.top + pill.bottom)) / 2;
            });
            expect(textOffset).toBeLessThanOrEqual(2);

            await album.locator(FULLSCREEN_BUTTON).click();
            await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
        });
    }

    test('Fullscreen play/pause stays clear of the counter and slideshow progress', async ({ page }) => {
        const album = await waitForAlbum(page, 1);
        await expect(album).toHaveAttribute('data-slideshow', 'auto');
        await expect(album).toHaveAttribute('data-has-active-bottom-center', 'true');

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

    test('Autoresume ring is gone once the slideshow runs again after click browsing in the Lightbox', async ({ page }) => {
        test.setTimeout(60_000);
        const album = await waitForAlbum(page, 0);
        const id = await album.getAttribute('id');
        const el = page.locator('#' + id);

        await el.locator(LIGHTBOX_BUTTON).click({ force: true });
        await expect(backdrop(page)).toBeVisible();

        // Click browsing interrupts the slideshow and starts the autoresume countdown.
        const box = await el.boundingBox();
        await page.mouse.click(box!.x + box!.width * 0.85, box!.y + box!.height / 2);
        await expect(el.locator('.jzsa-countdown-ring')).toHaveCount(1);

        // After closing, the slideshow stays interrupted until the countdown ends; it must
        // never run again while the ring is still on screen.
        await page.keyboard.press('Escape');
        await expect(backdrop(page)).not.toBeVisible();
        await page.mouse.move(1, 1);
        await page.waitForTimeout(1_000);
        expect(await el.evaluate((node: any) => node.swiper.autoplay.running)).toBe(false);
        await expect(el.locator('.jzsa-countdown-ring')).toHaveCount(1);

        // slideshow-autoresume="20": then it runs again and the ring is gone.
        await expect.poll(() => el.evaluate((node: any) => node.swiper.autoplay.running), { timeout: 25_000 }).toBe(true);
        await expect(el.locator('.jzsa-countdown-ring')).toHaveCount(0);
        await expect(el).not.toHaveClass(/jzsa-countdown-ring-visible/);
    });
});
