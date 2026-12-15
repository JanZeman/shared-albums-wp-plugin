import { test, expect } from '@playwright/test';

test('modern info stacks clear navigation in inline and fullscreen layouts', async ({ page }) => {
    await page.goto('/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    await album.evaluate((el) => {
        const element = el as HTMLElement;
        element.style.width = '400px';
        element.style.height = '300px';
        const old = element.querySelector('.jzsa-info-stack-top');
        if (old) old.remove();
        const stack = document.createElement('div');
        stack.className = 'jzsa-info-stack jzsa-info-stack-top';
        stack.innerHTML = '<div class="jzsa-info-box jzsa-info-top">A readable longer example of an aligned info box</div>';
        element.appendChild(stack);
        element.dataset.infoWrap = 'true';
        element.dataset.showLinkButton = 'true';
        element.dataset.showDownloadButton = 'true';
    });
    for (const style of ['soft', 'circular', 'outline']) {
        for (const fullscreen of [false, true]) {
            for (const align of ['left', 'center', 'right']) {
                const result = await album.evaluate((el, args) => {
                    const element = el as HTMLElement;
                    element.dataset.jzsaControlsStyle = args.style;
                    element.dataset.infoTopTextAlign = args.align;
                    element.classList.toggle('jzsa-pseudo-fullscreen', args.fullscreen);
                    element.classList.toggle('jzsa-is-fullscreen', args.fullscreen);
                    const box = element.querySelector('.jzsa-info-top')!.getBoundingClientRect();
                    const prev = element.querySelector('.swiper-button-prev')!.getBoundingClientRect();
                    const next = element.querySelector('.swiper-button-next')!.getBoundingClientRect();
                    const a = element.getBoundingClientRect();
                    return { width: box.width, left: box.left - a.left, right: a.right - box.right,
                        prevEdge: prev.right - a.left, nextEdge: a.right - next.left,
                        stackCenter: (element.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().left + element.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().right) / 2 - (a.left + a.right) / 2 };
                }, { style, fullscreen, align });
                expect(result.width, `${style} ${fullscreen} ${align}: readable width`).toBeGreaterThan(100);
                expect(result.left, `${style} ${fullscreen} ${align}: left clearance`).toBeGreaterThanOrEqual(result.prevEdge - 1);
                expect(result.right, `${style} ${fullscreen} ${align}: right clearance`).toBeGreaterThanOrEqual(result.nextEdge - 1);
                expect(Math.abs(result.stackCenter), `${style} ${fullscreen} ${align}: centered stack`).toBeLessThan(1);
                if (align === 'center') {
                    expect(Math.abs(result.left - result.right), `${style} ${fullscreen}: centered box`).toBeLessThan(2);
                }
            }
        }
    }
});
