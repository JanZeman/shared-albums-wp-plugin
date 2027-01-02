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
        await expect(logo).toHaveAttribute('src', /icon-112x112\.gif/);
        await expect(logo).toHaveCSS('mix-blend-mode', 'multiply');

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

    test('Controls Style samples are grouped at the end and set each modern style', async ({ page }) => {
        const cards = page.locator('.jzsa-sample-card').filter({ has: page.locator('h3[data-jzsa-anchor^="controls-style-"]') });
        await expect(cards).toHaveCount(3);

        const styles = ['soft', 'circular', 'outline'];
        for (const style of styles) {
            const heading = page.locator(`h3[data-jzsa-anchor="controls-style-${style}"]`);
            await expect(heading).toBeVisible();
            const card = page.locator('.jzsa-sample-card').filter({ has: heading });
            await expect(card.locator('.jzsa-code-block code')).toContainText(`controls-style="${style}"`);
            const album = card.locator(`.jzsa-album[data-jzsa-controls-style="${style}"]`).first();
            // The Guide loads its previews one after another; scrolling to the card loads this one now.
            await heading.scrollIntoViewIfNeeded();
            await album.scrollIntoViewIfNeeded();
            await expect(album).toBeAttached();
            const preview = heading.locator(`.jzsa-controls-style-preview--${style}`);
            await expect(preview).toBeVisible();
            const radius = await preview.evaluate((element) => getComputedStyle(element).borderRadius);
            expect(radius).toBe(style === 'circular' ? '50%' : style === 'outline' ? '8px' : '10px');
        }

        const sampleHeadings = await cards.locator('h3[data-jzsa-anchor]').allTextContents();
        expect(sampleHeadings.map((heading) => heading.trim())).toEqual([
            'Sample 96: Soft Controls',
            'Sample 97: Circular Controls',
            'Sample 98: Outline Controls',
        ]);

        const softRoot = cards.nth(0).locator('.jzsa-album[data-jzsa-controls-style="soft"]').first();
        await softRoot.evaluate((root) => root.style.setProperty('--jzsa-controls-color', '#e63946'));
        const customGlyphColor = await softRoot.locator('.swiper-button-next').evaluate((button) => getComputedStyle(button, '::after').backgroundColor);
        expect(customGlyphColor).toBe('rgb(230, 57, 70)');
    });

    test('each Controls Style sample links to its Settings anchor', async ({ page }) => {
        const links = page.locator('.jzsa-controls-style-sample-description a');
        await expect(links).toHaveCount(3);
        await expect(links.first()).toHaveAttribute('href', /page=janzeman-shared-albums-for-google-photos-settings#jzsa-controls-style-settings$/);
        await links.first().click();
        await expect(page.locator('#jzsa-controls-style-settings')).toBeInViewport();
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

    test('Controls Style samples remain available on a phone viewport', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const headings = page.locator('h3[data-jzsa-anchor^="controls-style-"]');
        await expect(headings).toHaveCount(3);
        for (const heading of await headings.all()) {
            await expect(heading).toBeVisible();
        }
    });

    test('Guide omits the Troubleshooting callout below the samples', async ({ page }) => {
        await expect(page.locator('.jzsa-troubleshooting-link')).toHaveCount(0);
        await expect(page.getByRole('link', { name: 'Open Troubleshooting' })).toHaveCount(0);
    });

    test('Sample headings are continuous in page order', async ({ page }) => {
        const numbers = await page.evaluate(() =>
            Array.from(document.querySelectorAll('h3[data-jzsa-anchor]'))
                .map((h) => Number(/^Sample (\d+):/.exec(h.textContent || '')?.[1]))
        );
        expect(numbers).toEqual([
            ...Array.from({ length: 93 }, (_, index) => index + 1),
            96,
            97,
            98,
        ]);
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
