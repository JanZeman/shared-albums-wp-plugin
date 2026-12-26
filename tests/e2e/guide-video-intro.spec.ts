import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './support/auth';

test.use({ video: 'on', reducedMotion: 'no-preference', viewport: { width: 1280, height: 720 } });

test('Guide video shows three finite introductory pulses', async ({ page }, testInfo) => {
    await loginAsAdmin(page);
    await page.goto('/wp-admin/admin.php?page=janzeman-shared-albums-for-google-photos');
    const launch = page.locator('.jzsa-guide-video-launch');
    await launch.scrollIntoViewIfNeeded();
    await expect(launch).toHaveClass(/is-introducing/);
    const timing = await launch.locator('.jzsa-guide-video-launch__play').evaluate(el => {
        const style = getComputedStyle(el, '::after');
        return [style.animationDuration, style.animationDelay, style.animationIterationCount];
    });
    expect(timing).toEqual(['1.65s', '1s', '3']);
    await page.screenshot({ path: testInfo.outputPath('intro.png') });
    await page.waitForTimeout(6200);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await launch.scrollIntoViewIfNeeded();
    const state = await launch.locator('.jzsa-guide-video-launch__play').evaluate(el =>
        el.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation).map(animation => animation.playState)
    );
    expect(state).not.toContain('running');
    await page.reload();
    await expect(launch).toHaveClass(/is-introducing/);
});
