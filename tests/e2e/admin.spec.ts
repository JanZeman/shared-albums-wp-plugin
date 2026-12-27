import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './support/auth';

const GUIDE_URL      = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos';
const PARAMS_URL     = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos-shortcode-parameters';
const COMMUNITY_URL  = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos-community';
const SETTINGS_URL   = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos-settings';

test.describe('Admin - Guide page', () => {
    test.beforeEach(async ({ page }) => {
        await loginAsAdmin(page);
    });

    test('Guide page loads without error', async ({ page }) => {
        await page.goto(GUIDE_URL);
        await expect(page.locator('.jzsa-settings-wrap')).toBeAttached({ timeout: 10_000 });
    });

    test('Guide page has the plugin version badge', async ({ page }) => {
        await page.goto(GUIDE_URL);
        await expect(page.locator('.jzsa-version')).toBeAttached();
    });

    test('Guide page renders lazy sample preview placeholders', async ({ page }) => {
        await page.goto(GUIDE_URL);
        await expect(page.locator('.jzsa-lazy-preview').first()).toBeAttached({ timeout: 10_000 });
    });

    test('Guide page has at least one content section', async ({ page }) => {
        await page.goto(GUIDE_URL);
        await expect(page.locator('.jzsa-section').first()).toBeAttached();
    });

    test('Admin nav contains a link to the Parameters page', async ({ page }) => {
        await page.goto(GUIDE_URL);
        const link = page.locator(`a[href*="page=janzeman-shared-albums-for-google-photos-shortcode-parameters"]`).first();
        await expect(link).toBeAttached();
    });

    test('Settings contains the migration tool with Lightbox context', async ({ page }) => {
        await page.goto(SETTINGS_URL);
        const migration = page.locator('#jzsa-shortcode-migration');
        if ((await migration.count()) === 0) {
            test.skip(true, 'Site was not upgraded from a pre-2.4.0 version, so the tool is absent by design.');
        }
        const summary = migration.locator('summary');
        if (await summary.count()) {
            await summary.click();
        }
        await expect(summary).toContainText('Shortcode Migration Tool: Lightbox Viewer');
        await expect(migration).toContainText('version 2.4.0 (July 2026)');
        await expect(migration.locator('#jzsa-migration-preview')).toHaveCount(0);
    });

    test('Guide page does not speculatively preload full-resolution images', async ({ page }) => {
        // Regression guard for roadmap 014. Galleries used to warm the browser cache with a
        // large "full" variant for four slides each, so that opening the lightbox later would
        // be instant. Nobody opens a viewer in the admin, and this page renders dozens of
        // documentation samples, so the page once pulled ~70 large images for nothing.
        // Measured before the fix: 71 variants at 1920x1440 or larger, ~40MB. After: 1.
        test.setTimeout(300_000);

        const largeImageUrls: string[] = [];
        page.on('response', (response) => {
            const url = response.url();
            if (!url.includes('googleusercontent.com')) {
                return;
            }
            const size = url.match(/=w(\d+)-h(\d+)/);
            if (size && Number.parseInt(size[1], 10) >= 1920) {
                largeImageUrls.push(url);
            }
        });

        await page.goto(GUIDE_URL);

        // The flag PHP uses to switch the preload off. Checked directly because it pins the
        // mechanism, while the request count below pins the effect. Soft, so that a failure
        // here still lets the behavioral assertion run and report its own number.
        // Note: wp_localize_script casts booleans to strings, so this is "1" or "".
        const preloadFlag = await page.evaluate(
            () => (window as unknown as { jzsaAjax?: { preloadFullImages?: unknown } }).jzsaAjax?.preloadFullImages
        );
        expect.soft(preloadFlag, 'jzsaAjax.preloadFullImages must be falsy in the admin').toBeFalsy();

        // Samples load in a background queue independent of scrolling, so the measurement is
        // only meaningful once that queue has drained.
        await page.waitForFunction(
            () => document.querySelectorAll('.jzsa-lazy-preview[data-lazy-state="pending"]').length === 0,
            undefined,
            { timeout: 150_000 }
        );
        await page.waitForFunction(
            () => document.querySelectorAll('.jzsa-lazy-preview[data-lazy-state="loading"]').length === 0,
            undefined,
            { timeout: 150_000 }
        );
        await page.waitForTimeout(2_000);

        // Sample 19 (High-Resolution Inline Photos) shows its photos at 1920px on purpose, and
        // its slideshow loads one more of them every few seconds, so how many it has requested
        // depends on how long the page took. Those are what it shows, not a preload: leave out
        // every URL that one of its slides displays.
        const shownBySample19 = new Set(await page.evaluate(() =>
            Array.from(document.querySelectorAll('.jzsa-preview-container-hires-inline img'))
                .map((img) => img.getAttribute('src') || img.getAttribute('data-jzsa-src') || '')
                .filter(Boolean)
        ));
        const preloaded = largeImageUrls.filter((url) => !shownBySample19.has(url));

        // Bound rather than zero, as a margin; far below the ~71 seen before the fix.
        expect(
            preloaded.length,
            `Guide page requested ${preloaded.length} image(s) at 1920px or wider outside Sample 19:\n${preloaded.join('\n')}`
        ).toBeLessThanOrEqual(1);
    });
});

test.describe('Admin - Settings page', () => {
    test.beforeEach(async ({ page }) => {
        await loginAsAdmin(page);
    });

    test('Selecting a default viewer option saves it immediately, with no separate save button', async ({ page }) => {
        // This setting is a site-wide WordPress option, and this suite runs against the same
        // local dev site a human may be actively looking at (there is no throwaway instance
        // per test run here). Read back whatever was selected before this test touched
        // anything, and restore exactly that in `finally`, regardless of outcome -- never
        // assume or leave behind an assumed default.
        await page.goto(SETTINGS_URL);

        const lightbox = page.locator('input[name="jzsa-default-viewer"][value="lightbox"]');
        const fullscreen = page.locator('input[name="jzsa-default-viewer"][value="fullscreen"]');
        const status = page.locator('#jzsa-default-viewer-status');
        await expect(lightbox).toBeAttached({ timeout: 10_000 });

        // The button is gone; a radio change is the only way to trigger a save now.
        await expect(page.locator('#jzsa-save-default-viewer')).toHaveCount(0);

        const originalValue = (await lightbox.isChecked()) ? 'lightbox' : 'fullscreen';
        const other = originalValue === 'lightbox' ? fullscreen : lightbox;

        try {
            // Flip to the other option and confirm the flip persists across a reload,
            // proving the change was actually saved server-side, not just reflected in the DOM.
            await other.check();
            await expect(other).toBeEnabled({ timeout: 10_000 });

            await page.reload();
            await expect(other).toBeChecked();
        } finally {
            await page.locator(`input[name="jzsa-default-viewer"][value="${originalValue}"]`).check();
            await expect(lightbox).toBeEnabled({ timeout: 10_000 });
        }
    });

    test('a failed viewer save restores the persisted choice before a controls style preview refresh', async ({ page }) => {
        await page.goto(SETTINGS_URL);

        const viewerRadios = page.locator('input[name="jzsa-default-viewer"]');
        const styleRadios = page.locator('input[name="jzsa-controls-style"]');
        const viewerStatus = page.locator('#jzsa-default-viewer-status');
        await expect(viewerRadios.first()).toBeAttached({ timeout: 10_000 });

        const originalViewer = await viewerRadios.evaluateAll((radios) => {
            const checked = radios.find((radio) => (radio as HTMLInputElement).checked) as HTMLInputElement | undefined;
            return checked?.value ?? '';
        });
        const originalStyle = await styleRadios.evaluateAll((radios) => {
            const checked = radios.find((radio) => (radio as HTMLInputElement).checked) as HTMLInputElement | undefined;
            return checked?.value ?? '';
        });
        const proposedViewer = originalViewer === 'lightbox' ? 'fullscreen' : 'lightbox';
        const proposedStyle = originalStyle === 'soft' ? 'circular' : 'soft';
        const previewShortcodes: string[] = [];

        await page.route('**/wp-admin/admin-ajax.php', async (route) => {
            const request = route.request();
            const body = request.postData() ?? '';
            if (body.includes('jzsa_set_default_viewer')) {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ success: false, data: { message: 'Save rejected for regression test.' } }),
                });
                return;
            }
            if (body.includes('jzsa_shortcode_preview')) {
                previewShortcodes.push(new URLSearchParams(body).get('shortcode') ?? '');
            }
            await route.continue();
        });

        try {
            // Not check(): the rejected save may restore the old choice before check() has looked.
            await page.locator(`input[name="jzsa-default-viewer"][value="${proposedViewer}"]`).click();
            await expect(viewerStatus).toHaveText('Could not save the setting.');
            await expect(page.locator(`input[name="jzsa-default-viewer"][value="${originalViewer}"]`)).toBeChecked();

            await page.locator(`input[name="jzsa-controls-style"][value="${proposedStyle}"]`).check();
            await expect(styleRadios.first()).toBeEnabled({ timeout: 10_000 });
            await expect.poll(() => previewShortcodes.length).toBeGreaterThan(0);
            expect(previewShortcodes.at(-1)).toContain(`viewer="${originalViewer}"`);
            expect(previewShortcodes.at(-1)).toContain(`controls-style="${proposedStyle}"`);

            await page.reload();
            await expect(page.locator(`input[name="jzsa-default-viewer"][value="${originalViewer}"]`)).toBeChecked();
            await expect(page.locator(`input[name="jzsa-controls-style"][value="${proposedStyle}"]`)).toBeChecked();
        } finally {
            if (originalStyle) {
                await page.locator(`input[name="jzsa-controls-style"][value="${originalStyle}"]`).check();
                await expect(styleRadios.first()).toBeEnabled({ timeout: 10_000 });
            }
        }
    });
});

test.describe('Admin - Parameters page', () => {
    test.beforeEach(async ({ page }) => {
        await loginAsAdmin(page);
    });

    test('Parameters page loads without error', async ({ page }) => {
        await page.goto(PARAMS_URL);
        await expect(page.locator('.jzsa-settings-wrap')).toBeAttached({ timeout: 10_000 });
    });

    test('Parameters page renders at least one parameters table', async ({ page }) => {
        await page.goto(PARAMS_URL);
        await expect(page.locator('.jzsa-settings-table--params').first()).toBeAttached({ timeout: 10_000 });
    });

    test('Parameters table has a Parameter column header', async ({ page }) => {
        await page.goto(PARAMS_URL);
        const table = page.locator('.jzsa-settings-table--params').first();
        await expect(table.locator('th').first()).toContainText('Parameter');
    });

    test('Parameters table has multiple rows', async ({ page }) => {
        await page.goto(PARAMS_URL);
        const rows = page.locator('.jzsa-settings-table--params tbody tr');
        const count = await rows.count();
        expect(count).toBeGreaterThan(5);
    });
});

test.describe('Admin - Community page', () => {
    test.beforeEach(async ({ page }) => {
        await loginAsAdmin(page);
    });

    test('Community page loads without error', async ({ page }) => {
        await page.goto(COMMUNITY_URL);
        await expect(page.locator('.jzsa-settings-wrap')).toBeAttached({ timeout: 10_000 });
    });

    test('Community page has the browse section', async ({ page }) => {
        await page.goto(COMMUNITY_URL);
        await expect(page.locator('.jzsa-community-browse-section')).toBeAttached();
    });

    test('Community page has a search input', async ({ page }) => {
        await page.goto(COMMUNITY_URL);
        await expect(page.locator('#jzsa-community-search')).toBeAttached();
    });

    test('Community page has sort buttons', async ({ page }) => {
        await page.goto(COMMUNITY_URL);
        await expect(page.locator('.jzsa-community-sort-btn').first()).toBeAttached();
        const count = await page.locator('.jzsa-community-sort-btn').count();
        expect(count).toBe(3);
    });

    test('Community page shows the account section', async ({ page }) => {
        await page.goto(COMMUNITY_URL);
        await expect(page.locator('.jzsa-community-account-section')).toBeAttached();
    });
});
