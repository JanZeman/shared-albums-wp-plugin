import { test, expect } from '@playwright/test';

test('modern info stacks clear navigation in inline and fullscreen layouts', async ({ page }) => {
    await page.goto('/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    // Controls are not measurable while the album is still loading.
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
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
                const result = await album.evaluate(async (el, args) => {
                    const element = el as HTMLElement;
                    element.dataset.jzsaControlsStyle = args.style;
                    element.dataset.infoTopTextAlign = args.align;
                    element.classList.toggle('jzsa-pseudo-fullscreen', args.fullscreen);
                    element.classList.toggle('jzsa-is-fullscreen', args.fullscreen);
                    // Let the layout controller react to the new state before measuring.
                    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
                    const box = element.querySelector('.jzsa-info-top')!.getBoundingClientRect();
                    const prev = element.querySelector('.swiper-button-prev')!.getBoundingClientRect();
                    const next = element.querySelector('.swiper-button-next')!.getBoundingClientRect();
                    const a = element.getBoundingClientRect();
                    const engineActive = element.querySelector('.jzsa-info-stack-top')!.hasAttribute('data-jzsa-layout-active');
                    const buttons = Array.from(element.querySelectorAll(':scope > [class*=swiper-button]'))
                        .map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
                    const overlap = buttons.some((r) => box.left < r.right && box.right > r.left && box.top < r.bottom && box.bottom > r.top);
                    const mid = (a.left + a.right) / 2;
                    const row = buttons.filter((r) => r.top < box.bottom && r.bottom > box.top);
                    const leftLimit = Math.max(a.left, ...row.filter((r) => r.right <= mid).map((r) => r.right + 6));
                    const rightLimit = Math.min(a.right, ...row.filter((r) => r.left >= mid).map((r) => r.left - 6));
                    return { overlap, symmetric: 2 * Math.min(mid - leftLimit, rightLimit - mid), engineActive, width: box.width, left: box.left - a.left, right: a.right - box.right,
                        prevEdge: prev.right - a.left, nextEdge: a.right - next.left,
                        stackCenter: (element.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().left + element.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().right) / 2 - (a.left + a.right) / 2 };
                }, { style, fullscreen, align });
                expect(result.width, `${style} ${fullscreen} ${align}: readable width`).toBeGreaterThan(100);
                // Text never touches a button and keeps an inset from the photo border.
                expect(result.overlap, `${style} ${fullscreen} ${align}: no overlap`).toBe(false);
                expect(result.left, `${style} ${fullscreen} ${align}: left inset`).toBeGreaterThanOrEqual(4);
                expect(result.right, `${style} ${fullscreen} ${align}: right inset`).toBeGreaterThanOrEqual(4);
                // With the layout engine active the stack is only a coordinate frame;
                // the box itself is placed and checked below.
                if (!result.engineActive) {
                    expect(Math.abs(result.stackCenter), `${style} ${fullscreen} ${align}: centered stack`).toBeLessThan(1);
                }
                // Centered text leaves the center only to use more of its row.
                if (align === 'center') {
                    expect(Math.abs(result.left - result.right) < 2 || result.width > result.symmetric - 1,
                        `${style} ${fullscreen}: centered box`).toBe(true);
                }
            }
        }
    }
});

test('carousel tile text retains its available width in modern styles', async ({ page }) => {
    await page.goto('/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    const widths = await album.evaluate((el) => {
        const albumElement = el as HTMLElement;
        albumElement.dataset.mode = 'carousel';
        const tile = document.createElement('div');
        tile.className = 'swiper-slide';
        tile.style.cssText = 'position:relative;width:132px;height:300px';
        tile.innerHTML = '<div class="jzsa-info-stack jzsa-info-stack-top jzsa-carousel-tile-info-stack"><div class="jzsa-info-box jzsa-info-top jzsa-carousel-tile-info-box">Photo filename</div></div>';
        albumElement.appendChild(tile);
        return ['soft', 'circular', 'outline'].map((style) => {
            albumElement.dataset.jzsaControlsStyle = style;
            return tile.querySelector('.jzsa-info-stack')!.getBoundingClientRect().width;
        });
    });
    for (const width of widths) expect(width).toBeGreaterThan(110);
});

test('gallery thumbnail text clears its visible corner action', async ({ page }) => {
    await page.goto('/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    for (const width of [220, 290, 340]) {
        const results = await album.evaluate((el, tileWidth) => {
            const root = el as HTMLElement;
            root.classList.add('jzsa-gallery-album');
            root.classList.remove('swiper');
            root.querySelector('.test-info-tile')?.remove();
            const tile = document.createElement('div');
            tile.className = 'jzsa-gallery-item jzsa-item-touched test-info-tile';
            tile.style.cssText = `position:relative;width:${tileWidth}px;height:200px`;
            tile.innerHTML = '<div class="jzsa-info-stack jzsa-info-stack-top"><div class="jzsa-info-box jzsa-info-top">A long photo filename for testing</div></div><button class="swiper-button-fullscreen jzsa-gallery-thumb-fs-btn"></button>';
            root.appendChild(tile);
            return ['soft', 'circular', 'outline'].map((style) => {
                root.dataset.jzsaControlsStyle = style;
                const box = tile.querySelector('.jzsa-info-box')!.getBoundingClientRect();
                const button = tile.querySelector('button')!.getBoundingClientRect();
                const bounds = tile.getBoundingClientRect();
                tile.classList.remove('jzsa-item-touched');
                const restingWidth = tile.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().width;
                tile.classList.add('jzsa-item-touched');
                const activeWidth = tile.querySelector('.jzsa-info-stack-top')!.getBoundingClientRect().width;
                const stack = tile.querySelector('.jzsa-info-stack-top')!;
                stack.remove();
                const withoutInfoRight = bounds.right - tile.querySelector('button')!.getBoundingClientRect().right;
                tile.prepend(stack);
                return { gap: button.left - box.right, center: (box.left + box.right - bounds.left - bounds.right) / 2, restingWidth, activeWidth, buttonWidth: button.width, topDifference: box.top - button.top, buttonRight: bounds.right - button.right, withoutInfoRight };
            });
        }, width);
        for (const result of results) {
            expect(result.gap).toBeGreaterThanOrEqual(0);
            expect(Math.abs(result.center)).toBeLessThan(1);
            expect(result.restingWidth).toBe(result.activeWidth);
            expect(result.buttonWidth).toBeGreaterThanOrEqual(32);
            if (width <= 320) {
                expect(result.buttonWidth).toBeLessThan(44);
                expect(result.buttonWidth).toBeLessThanOrEqual(36);
                expect(Math.abs(result.topDifference)).toBeLessThan(1);
                expect(result.buttonRight).toBeCloseTo(4, 0);
                expect(result.withoutInfoRight).toBeCloseTo(10, 0);
            }
            if (width > 320) expect(result.buttonWidth).toBe(44);
        }
    }
});
