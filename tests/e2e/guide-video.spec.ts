import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './support/auth';

const guide = '/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos';

test('Guide video launches after disclosure and restores focus on close @cross-browser', async ({ page }, testInfo) => {
    const externalRequests: string[] = [];
    await page.route(/youtube(?:-nocookie)?\.com|youtu\.be|ytimg\.com|googlevideo\.com/, async route => {
        externalRequests.push(route.request().url());
        await route.abort();
    });
    await loginAsAdmin(page);
    await page.goto(guide);
    const launch = page.locator('.jzsa-guide-video-launch');
    const dialog = page.getByRole('dialog', { name: 'Watch how Shared Albums works' });
    await expect(launch).toBeVisible();
    await expect(page.locator('.jzsa-guide-banner__print')).toHaveCount(5);
    await page.locator('.jzsa-guide-banner').screenshot({ path: testInfo.outputPath('banner-default.png') });
    await launch.hover();
    await page.locator('.jzsa-guide-banner').screenshot({ path: testInfo.outputPath('banner-hover.png') });
    expect(externalRequests).toEqual([]);
    await expect(launch.getByText('Playing loads content from YouTube.')).toBeVisible();
    await launch.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('video-dialog.png') });
    const frame = page.locator('#jzsa-guide-video-dialog iframe');
    await expect(frame).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/21Hs0JzX0F4\?autoplay=1/);
    await expect.poll(() => externalRequests.length).toBeGreaterThan(0);
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('link', { name: 'Watch on YouTube' })).toBeFocused();
    const frameBox = await frame.boundingBox();
    expect(frameBox && frameBox.width / frameBox.height).toBeCloseTo(16 / 9, 2);
    await expect(frame).toHaveAttribute('allowfullscreen', '');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#jzsa-guide-video-dialog iframe')).toHaveCount(0);
    await expect(launch).toBeFocused();
    await launch.click();
    await page.locator('#jzsa-guide-video-dialog').click({ position: { x: 2, y: 2 } });
    await expect(dialog).toBeHidden();
});

test('Guide video tells YouTube the site even when the page sends no referrer', async ({ page }) => {
    const referrers: (string | undefined)[] = [];
    await page.route(/youtube-nocookie\.com/, async route => {
        referrers.push((await route.request().allHeaders()).referer);
        await route.abort();
    });
    await loginAsAdmin(page);
    await page.goto(guide);
    await page.evaluate(() => {
        const meta = document.createElement('meta');
        meta.name = 'referrer';
        meta.content = 'no-referrer';
        document.head.appendChild(meta);
    });
    await page.locator('.jzsa-guide-video-launch').click();
    await expect.poll(() => referrers.length).toBeGreaterThan(0);
    expect(referrers[0]).toBe(new URL('/', page.url()).href);
});

for (const width of [375, 768, 1280]) {
    test(`Guide video layout fits a ${width}px viewport`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await loginAsAdmin(page);
        await page.goto(guide);
        const banner = page.locator('.jzsa-guide-banner');
        const launch = page.locator('.jzsa-guide-video-launch');
        await expect(launch).toBeVisible();
        if (width === 375) await banner.screenshot({ path: testInfo.outputPath('banner-mobile.png') });
        const bannerBox = await banner.boundingBox();
        expect(bannerBox && bannerBox.x >= 0 && bannerBox.x + bannerBox.width <= width).toBeTruthy();
        const labelBox = await launch.locator('.jzsa-guide-video-launch__label').boundingBox();
        expect(bannerBox && labelBox && labelBox.x >= bannerBox.x && labelBox.x + labelBox.width <= bannerBox.x + bannerBox.width).toBeTruthy();
        const angles = await page.evaluate(() => [
            getComputedStyle(document.querySelector('.jzsa-guide-banner__print--cabin')!).transform,
            getComputedStyle(document.querySelector('.jzsa-guide-video-launch__art')!).transform,
        ]);
        expect(angles[1]).toBe(angles[0]);
        await expect(launch.getByText('Playing loads content from YouTube.')).toBeVisible();
        await launch.click();
        const panel = page.getByRole('dialog', { name: 'Watch how Shared Albums works' });
        await expect(panel).toBeVisible();
        const panelBox = await panel.boundingBox();
        expect(panelBox && panelBox.x >= 0 && panelBox.x + panelBox.width <= width).toBeTruthy();
    });
}

test('introductory pulse respects reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loginAsAdmin(page);
    await page.goto(guide);
    const launch = page.locator('.jzsa-guide-video-launch');
    await launch.evaluate(el => el.classList.add('is-introducing'));
    const animation = await launch.locator('.jzsa-guide-video-launch__play').evaluate(el => getComputedStyle(el, '::after').animationName);
    expect(animation).toBe('none');
});

