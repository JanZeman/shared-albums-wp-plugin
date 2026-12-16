import { execFileSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { gotoFixture } from './support/navigation';

// Requires a Docker WordPress instance and the seeded gallery fixture.
function evictAlbum(url: string): void {
    const php = '$album = $argv[1]; require rtrim($argv[2], "/") . "/wp-load.php"; ' +
        'delete_transient("jzsa_album_" . md5($album)); ' +
        'delete_transient("jzsa_backup_album_" . md5($album)); ' +
        'if (false !== get_transient("jzsa_album_" . md5($album)) || false !== get_transient("jzsa_backup_album_" . md5($album))) { exit(1); }';
    const container = process.env.JZSA_E2E_WP_CONTAINER;
    const target = container
        ? ['exec', container]
        : ['compose', 'exec', '-T', process.env.JZSA_E2E_WP_SERVICE ?? 'wordpress'];
    execFileSync('docker', [...target, 'php', '-r', php, url, process.env.WP_ROOT ?? '/var/www/html'], {
        stdio: 'pipe',
    });
}

test('legacy 3.0.32 AJAX requests recover after cache eviction with a valid nonce', async ({ page }) => {
    await gotoFixture(page, '/?pagename=gallery-fixture');
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(5);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/);
    const albumUrl = await album.getAttribute('data-album-url');
    expect(albumUrl).toBeTruthy();

    // A cached 3.0.32 page has the album URL and AJAX nonces, but no access-token attributes.
    await page.locator('[data-album-url]').evaluateAll((elements, url) => {
        for (const element of elements) {
            if (element.getAttribute('data-album-url') === url) {
                element.removeAttribute('data-album-access-token');
            }
        }
    }, albumUrl);

    evictAlbum(albumUrl!);
    const refresh = await page.evaluate(async (url) => {
        const config = (window as any).jzsaAjax;
        const data = new URLSearchParams({
            action: 'jzsa_refresh_urls',
            nonce: config.refreshNonce,
            album_url: url,
            force_refresh: '0',
        });
        const result = await fetch(config.ajaxUrl, { method: 'POST', body: data });
        return result.json();
    }, albumUrl);
    expect(refresh.success).toBe(true);
    expect(refresh.data.photos.length).toBeGreaterThan(0);

    evictAlbum(albumUrl!);
    const chunk = await page.evaluate(async (url) => {
        const config = (window as any).jzsaAjax;
        const data = new URLSearchParams({
            action: 'jzsa_fetch_album_chunk',
            nonce: config.chunkNonce,
            album_url: url,
            offset: '0',
            count: '1',
            limit: '6',
            show_videos: 'true',
            source_width: '800',
            source_height: '600',
            fullscreen_source_width: '1920',
            fullscreen_source_height: '1440',
            shuffle_seed: '0',
            order: '',
        });
        const result = await fetch(config.ajaxUrl, { method: 'POST', body: data });
        return result.json();
    }, albumUrl);
    expect(chunk.success).toBe(true);
    expect(chunk.data.photos.length).toBeGreaterThan(0);
});

for (const mode of ['lightbox', 'fullscreen'] as const) {
    test(`gallery ${mode} can refresh after album cache eviction`, async ({ page }) => {
        await gotoFixture(page, '/?pagename=gallery-fixture');
        const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(5);
        await album.scrollIntoViewIfNeeded();
        await expect(album).not.toHaveClass(/jzsa-loader-pending/);
        const item = album.locator('.jzsa-gallery-item').first();
        if (mode === 'lightbox') {
            await item.locator('.jzsa-gallery-thumb').click();
            await expect(page.locator('.jzsa-lightbox-backdrop')).toBeVisible();
        } else {
            await item.hover();
            await item.locator('.jzsa-gallery-thumb-fs-btn.swiper-button-fullscreen').click({ force: true });
            await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
        }
        const viewer = page.locator('.jzsa-gallery-slideshow').filter({ has: page.locator('.swiper-wrapper') }).nth(5);
        const url = await album.getAttribute('data-album-url');
        const token = await album.getAttribute('data-album-access-token');
        expect(url).toBeTruthy();
        expect(token).toBeTruthy();
        await expect(viewer).toHaveAttribute('data-album-access-token', token!);
        evictAlbum(url!);

        const response = await viewer.evaluate(async (element) => {
            const config = (window as any).jzsaAjax;
            const data = new URLSearchParams({
                action: 'jzsa_refresh_urls', nonce: 'expired',
                album_url: element.getAttribute('data-album-url') || '',
                album_access_token: element.getAttribute('data-album-access-token') || '',
            });
            const result = await fetch(config.ajaxUrl, { method: 'POST', body: data });
            return result.json();
        });
        expect(response.success).toBe(true);
        expect(response.data.photos.length).toBeGreaterThan(0);
    });
}
