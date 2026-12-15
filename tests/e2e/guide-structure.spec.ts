import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './support/auth';

const GUIDE_URL = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos';

// The Guide is a very long page, so its structure has to stay obvious.
// If you add, remove or move a section on purpose, update EXPECTED_SECTIONS.
const EXPECTED_SECTIONS = [
    'Quick Onboarding',
    "What This Plugin Does - and What It Doesn't",
    'This Plugin Has Potential, But...',
    'Enjoying This Plugin?',
    'Playground',
    'Controls Styles',
    'Same Shortcode, Different Source',
    'Photo Info Overlay',
    'Shortcode Parameters',
    'Samples',
    'This Plugin Has Potential, But...',
    'Enjoying This Plugin?',
];

test.describe('Admin - Guide structure', () => {
    test.beforeEach(async ({ page }) => {
        await loginAsAdmin(page);
        await page.goto(GUIDE_URL);
        await expect(page.locator('.jzsa-settings-wrap')).toBeAttached({ timeout: 10_000 });
    });

    test('main sections appear in the expected order', async ({ page }) => {
        const headings = await page.locator('.jzsa-section > h2, .jzsa-purpose-heading').allTextContents();
        expect(headings.map((h) => h.trim())).toEqual(EXPECTED_SECTIONS);
    });

    test('there is exactly one onboarding', async ({ page }) => {
        const onboarding = await page.locator('h2, h3').filter({ hasText: /onboarding|start here|use your own albums/i }).allTextContents();
        expect(onboarding.map((h) => h.trim())).toEqual(['Quick Onboarding']);
    });

    test('product logo precedes the title at 48 by 48 pixels', async ({ page }) => {
        const logo = page.locator('.jzsa-admin-page-logo');
        await expect(logo).toBeVisible();
        await expect(logo).toHaveAttribute('width', '48');
        await expect(logo).toHaveAttribute('height', '48');
        await expect(logo).toHaveAttribute('src', /icon-256x256-gray\.gif/);

        const logoBox = await logo.boundingBox();
        const titleBox = await page.locator('.jzsa-admin-page-title').boundingBox();
        expect(logoBox).not.toBeNull();
        expect(titleBox).not.toBeNull();
        expect(titleBox!.x - logoBox!.x - logoBox!.width).toBeCloseTo(10, 0);
    });

    test('all Guide samples stay inside the Samples section', async ({ page }) => {
        // Troubleshooting examples now live on their own admin page.
        const outside = await page.evaluate(() =>
            Array.from(document.querySelectorAll('h3[data-jzsa-anchor]'))
                .filter((h) => !h.closest('.jzsa-samples-section'))
                .map((h) => (h.textContent || '').trim())
        );
        expect(outside).toEqual([]);
    });

    test('Controls Styles demo keeps Classic unchanged and scopes three modern styles', async ({ page }) => {
        const demo = page.locator('.jzsa-controls-style-demo');
        await expect(demo).toBeVisible();
        await demo.scrollIntoViewIfNeeded();

        const cards = demo.locator('.jzsa-controls-style-demo-card');
        await expect(cards).toHaveCount(4);
        const styles = ['classic', 'soft', 'circular', 'outline'];
        const appearances = [];

        for (const [index, style] of styles.entries()) {
            const root = cards.nth(index).locator(`.jzsa-album[data-jzsa-controls-style="${style}"]`).first();
            await expect(root).toBeAttached();
            const next = root.locator('.swiper-button-next');
            appearances.push(await next.evaluate((button) => ({
                background: getComputedStyle(button).backgroundColor,
                border: getComputedStyle(button).borderTopWidth,
                radius: getComputedStyle(button).borderRadius,
                mask: getComputedStyle(button, '::after').maskImage,
            })));
        }

        expect(appearances[0]).toMatchObject({ background: 'rgba(0, 0, 0, 0)', border: '0px', radius: '0px', mask: 'none' });
        expect(appearances[1]).toMatchObject({ background: 'rgba(24, 26, 29, 0.58)', border: '1px', radius: '50%' });
        expect(appearances[2]).toMatchObject({ background: 'rgba(24, 26, 29, 0.57)', border: '1px', radius: '50%' });
        expect(appearances[3]).toMatchObject({ background: 'rgba(0, 0, 0, 0.28)', border: '1px', radius: '50%' });
        for (const appearance of appearances.slice(1)) {
            expect(appearance.mask).toContain('next.svg');
        }

        const softRoot = cards.nth(1).locator('.jzsa-album[data-jzsa-controls-style="soft"]').first();
        await softRoot.evaluate((root) => root.style.setProperty('--jzsa-controls-color', '#e63946'));
        const customGlyphColor = await softRoot.locator('.swiper-button-next').evaluate((button) => getComputedStyle(button, '::after').backgroundColor);
        expect(customGlyphColor).toBe('rgb(230, 57, 70)');
    });

    test('Controls Style settings expose four keyboard-operable radio choices', async ({ page }) => {
        await page.goto('/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos-settings');
        const options = page.locator('.jzsa-controls-style-options input[type="radio"]');
        await expect(options).toHaveCount(4);
        await expect(options.nth(0)).toHaveAttribute('value', 'classic');
        await expect(options.nth(1)).toHaveAttribute('value', 'soft');
        await expect(options.nth(2)).toHaveAttribute('value', 'circular');
        await expect(options.nth(3)).toHaveAttribute('value', 'outline');
        await expect(page.locator('.jzsa-controls-style-options')).toHaveJSProperty('tagName', 'FIELDSET');
        await expect(page.locator('#jzsa-controls-style-status')).toHaveAttribute('aria-live', 'polite');
    });

    test('Controls Styles demo collapses to one column on a phone viewport', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const demo = page.locator('.jzsa-controls-style-demo');
        await demo.scrollIntoViewIfNeeded();
        const columnCount = await demo.locator('.jzsa-controls-style-demo-grid').evaluate((grid) =>
            getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length
        );
        expect(columnCount).toBe(1);
        await expect(demo.locator('.jzsa-controls-style-demo-card')).toHaveCount(4);
    });

    test('Sample headings are continuous in page order', async ({ page }) => {
        const numbers = await page.evaluate(() =>
            Array.from(document.querySelectorAll('h3[data-jzsa-anchor]'))
                .map((h) => Number(/^Sample (\d+):/.exec(h.textContent || '')?.[1]))
        );
        expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    });

    test('internal #jzsa- links point to an existing id', async ({ page }) => {
        const missing = await page.evaluate(() =>
            Array.from(document.querySelectorAll('a[href^="#jzsa-"]'))
                .map((a) => (a.getAttribute('href') || '').slice(1))
                .filter((id) => !document.getElementById(id))
        );
        expect(missing).toEqual([]);
    });
});
