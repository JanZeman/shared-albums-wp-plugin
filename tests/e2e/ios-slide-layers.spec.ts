import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

// iOS Safari closed the page on the first slide change in the viewer of a large album
// (368 slides): Swiper's .swiper-ios rule gives every slide its own 3D layer, and every
// video slide stays drawn. No slide keeps the layer, and a viewer draws only the slide on
// screen and its two neighbours. Real release styles, local markup.
for (const viewer of ['jzsa-pseudo-fullscreen', 'jzsa-lightbox-active']) {
test(`on iOS no slide keeps a 3D layer, and the ${viewer.replace('jzsa-', '')} viewer draws only the slide on screen and its neighbours @cross-browser`, async ({ page }) => {
    const slides = Array.from({ length: 300 }, (_, index) => {
        const state = index === 10 ? ' swiper-slide-active' : index === 9 ? ' swiper-slide-prev' : index === 11 ? ' swiper-slide-next' : '';
        return `<div class="swiper-slide${state}"></div>`;
    }).join('');
    await page.setContent(`<!doctype html><html><body>
        <div id="viewer" class="jzsa-album jzsa-loaded swiper swiper-initialized swiper-horizontal swiper-ios jzsa-is-fullscreen ${viewer}" style="width:390px;height:700px">
            <div class="swiper-wrapper">${slides}</div>
        </div></body></html>`);
    for (const file of ['assets/vendor/swiper/swiper-bundle.min.css', 'assets/css/swiper-style.css']) {
        await page.addStyleTag({ path: resolve(process.cwd(), file) });
    }
    const layered = await page.locator('#viewer .swiper-slide').evaluateAll((elements) =>
        elements.map((element, index) => (getComputedStyle(element).transform !== 'none' ? index : -1)).filter((index) => index >= 0));
    expect(layered).toEqual([]);
    const drawn = await page.locator('#viewer .swiper-slide').evaluateAll((elements) =>
        elements.map((element, index) => (getComputedStyle(element).visibility === 'visible' ? index : -1)).filter((index) => index >= 0));
    expect(drawn).toEqual([9, 10, 11]);
    // The wrapper that a swipe moves keeps its own layer.
    expect(await page.locator('#viewer .swiper-wrapper').evaluate((element) => getComputedStyle(element).transform)).not.toBe('none');
});
}

test('an inline album keeps every slide drawn (a carousel shows several at once) @cross-browser', async ({ page }) => {
    const slides = Array.from({ length: 20 }, (_, index) => `<div class="swiper-slide${index === 0 ? ' swiper-slide-active' : index === 1 ? ' swiper-slide-next' : ''}"></div>`).join('');
    await page.setContent(`<!doctype html><html><body>
        <div id="inline" class="jzsa-album jzsa-loaded swiper swiper-initialized swiper-horizontal swiper-ios" data-mode="carousel" style="width:390px;height:300px">
            <div class="swiper-wrapper">${slides}</div>
        </div></body></html>`);
    for (const file of ['assets/vendor/swiper/swiper-bundle.min.css', 'assets/css/swiper-style.css']) {
        await page.addStyleTag({ path: resolve(process.cwd(), file) });
    }
    const hidden = await page.locator('#inline .swiper-slide').evaluateAll((elements) => elements.filter((element) => getComputedStyle(element).visibility !== 'visible').length);
    expect(hidden).toBe(0);
});
