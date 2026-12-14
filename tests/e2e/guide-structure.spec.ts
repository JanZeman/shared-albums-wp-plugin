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
    'Troubleshooting',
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

    test('no other section is wedged between the samples', async ({ page }) => {
        // Every sample card must sit inside the Samples section or the Troubleshooting section.
        const outside = await page.evaluate(() =>
            Array.from(document.querySelectorAll('h3[data-jzsa-anchor]'))
                .filter((h) => !h.closest('.jzsa-samples-section'))
                .map((h) => (h.textContent || '').trim())
        );
        // Only the two Troubleshooting samples live outside the Samples section.
        expect(outside.length).toBe(2);
        expect(outside.every((t) => /^Sample (94|95):/.test(t))).toBe(true);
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
