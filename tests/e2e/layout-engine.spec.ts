import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { gotoFixture } from './support/navigation';
import { loginAsAdmin } from './support/auth';

test('the gated inline controller keeps managing the active viewer surface', async ({ page }) => {
    await page.addInitScript(() => { (window as any).__JZSA_LAYOUT_ENGINE_TEST__ = true; });
    await gotoFixture(page, '/?pagename=info-fixture');
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(1);
    await album.scrollIntoViewIfNeeded();
    const box = album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-top');
    await expect(box).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await album.evaluate((el) => {
        el.classList.add('jzsa-is-fullscreen');
        (window as any).jQuery(el).trigger('jzsa:fullscreen-state');
    });
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await album.evaluate((el) => {
        el.classList.remove('jzsa-is-fullscreen');
        (window as any).jQuery(el).trigger('jzsa:fullscreen-state');
    });
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await album.evaluate((el) => {
        el.setAttribute('data-jzsa-controls-style', 'classic');
        (window as any).jQuery(el).trigger('jzsa:fullscreen-state');
    });
    // Classic follows the same placement rules as the other styles.
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
});

// A surface a fraction of a pixel wide is not a zoomed one. Taken for one, every text
// box got a little less width than its text and ended in "..." with room to spare.
test('text that fits is not cut on a surface of a fractional width @cross-browser', async ({ page }) => {
    await gotoFixture(page, '/?pagename=info-fixture');
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(1);
    await album.scrollIntoViewIfNeeded();
    const box = album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-top');
    await expect(box).toBeVisible({ timeout: 20_000 });
    for (const width of ['400.4px', '350.45px', '300.3px']) {
        await album.evaluate((el: HTMLElement, value) => { el.style.setProperty('width', value, 'important'); }, width);
        await expect.poll(() => album.evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(parseFloat(width), 0);
        await page.waitForTimeout(1000);
        const missing = await box.evaluate((el: HTMLElement) => {
            const text = document.createRange();
            text.selectNodeContents(el);
            const style = getComputedStyle(el);
            const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
                + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
            return text.getBoundingClientRect().width - (el.getBoundingClientRect().width - padding);
        });
        expect(missing, `pixels of text missing at ${width}`).toBeLessThan(0.02);
    }
});

// The button is hidden until the visitor points at the photo: a counter moved above it
// would float in the middle of the photo.
for (const style of ['classic', 'outline', 'soft', 'circular']) {
    test(`the counter pill of a running slideshow stays at the bottom, under the play button, in the ${style} style @cross-browser`, async ({ page }) => {
        await gotoFixture(page, '/?pagename=slideshow-fixture');
        const album = page.locator('.jzsa-album').first();
        await album.scrollIntoViewIfNeeded();
        const pill = album.locator(':scope > .swiper-pagination');
        await expect(pill).toBeVisible({ timeout: 20_000 });
        await album.evaluate((el, value) => {
            el.setAttribute('data-jzsa-controls-style', value);
            (window as any).jQuery(el).trigger('jzsa:fullscreen-state');
        }, style);
        await page.waitForTimeout(1500);
        const place = await album.evaluate((el) => {
            const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
            const counter = box(':scope > .swiper-pagination');
            const button = box(':scope > .swiper-button-play-pause');
            return {
                underCounter: el.getBoundingClientRect().bottom - counter.bottom,
                counterBelowButton: counter.top + counter.height / 2 - (button.top + button.height / 2),
            };
        });
        expect(place.underCounter).toBeLessThan(20);
        expect(place.counterBelowButton).toBeGreaterThan(0);
    });
}

test('the play button of a running slideshow without a counter stays in the middle @cross-browser', async ({ page }) => {
    await gotoFixture(page, '/?pagename=slideshow-no-counter-fixture');
    const album = page.locator('.jzsa-album').first();
    await album.scrollIntoViewIfNeeded();
    await expect(album.locator(':scope > .swiper-slideshow-progress')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => album.evaluate((el) => {
        const middle = (box: DOMRect) => box.left + box.width / 2;
        const button = el.querySelector(':scope > .swiper-button-play-pause')!.getBoundingClientRect();
        return Math.abs(middle(button) - middle(el.getBoundingClientRect()));
    })).toBeLessThan(1);
});

test('progressive degradation warns the authorized admin and sends no warning to visitors', async ({ page }) => {
    // Keep the WordPress album and layout behavior real without relying on public photo delivery.
    await page.route('https://lh3.googleusercontent.com/**', (route) => route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#8b9baf"/></svg>',
    }));
    await loginAsAdmin(page);
    await gotoFixture(page, '/?pagename=layout-degradation-fixture');

    const album = page.locator('.jzsa-album').first();
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    const warning = page.locator('.jzsa-layout-degradation-warning');
    await expect(warning).toHaveCount(1);
    await expect(warning).toBeVisible({ timeout: 10_000 });
    await expect(warning).toContainText('Some controls, photo information, or mosaic thumbnails are smaller or hidden');

    await page.context().clearCookies();
    await gotoFixture(page, '/?pagename=layout-degradation-fixture');
    await expect(page.locator('.jzsa-layout-degradation-warning')).toHaveCount(0);
});

test('a fullscreen mosaic that cannot fit is hidden and warned to administrators', async ({ page }) => {
    await loginAsAdmin(page);
    await gotoFixture(page, '/?pagename=random-fixture');

    const album = page.locator('.jzsa-album').nth(5);
    const albumId = await album.getAttribute('id');
    expect(albumId).toBeTruthy();
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await album.evaluate((element) => {
        element.style.setProperty('width', '384px', 'important');
        element.style.setProperty('height', '100px', 'important');
    });

    await album.locator('.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)')
        .evaluate((button: HTMLElement) => button.click());

    const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('.jzsa-fullscreen-mosaic')).toHaveClass(/jzsa-mosaic-pdl-hidden/);
    await expect(page.locator(`#jzsa-layout-warning-${albumId}`)).toBeVisible();
});

for (const [width, hidden] of [[120, true], [200, false]] as const) {
    test(`a side viewer mosaic is ${hidden ? 'hidden' : 'kept'} in a viewer ${width} px wide with room along the strip`, async ({ page }) => {
        await loginAsAdmin(page);
        await gotoFixture(page, '/?pagename=random-fixture');

        const album = page.locator('.jzsa-album').nth(5);
        await album.scrollIntoViewIfNeeded();
        await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
        expect(await album.getAttribute('data-fullscreen-mosaic-position')).toMatch(/^(left|right)$/);
        await album.evaluate((element, w) => {
            element.style.setProperty('width', w + 'px', 'important');
            element.style.setProperty('height', '384px', 'important');
        }, width);

        await album.locator('.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)')
            .evaluate((button: HTMLElement) => button.click());

        const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
        await expect(viewer).toBeVisible();
        const size = await viewer.evaluate((element) => element.clientWidth);
        expect(size).toBeLessThan(260);
        const mosaic = viewer.locator('.jzsa-fullscreen-mosaic');
        if (hidden) await expect(mosaic).toHaveClass(/jzsa-mosaic-pdl-hidden/);
        else await expect(mosaic).not.toHaveClass(/jzsa-mosaic-pdl-hidden/);
    });
}

test('the viewer bottom group sits right under a letterboxed photo on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await gotoFixture(page, '/?pagename=random-fixture');
    const album = page.locator('.jzsa-album').nth(5);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await album.locator('.swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)')
        .evaluate((button: HTMLElement) => button.click());
    const viewer = page.locator('.jzsa-lightbox-backdrop .jzsa-album.jzsa-lightbox-active').first();
    await expect(viewer).toBeVisible();
    await expect.poll(async () => viewer.evaluate((element) => {
        const img = element.querySelector('.swiper-slide-active img') as HTMLImageElement | null;
        const counter = element.querySelector(':scope > .swiper-pagination');
        if (!img || !img.naturalWidth || !counter || getComputedStyle(counter).display === 'none') return 'not ready';
        const box = img.getBoundingClientRect();
        const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
        const height = img.naturalHeight * scale;
        if (height > box.height - 60) return 'no letterbox';
        const lift = parseFloat(element.style.getPropertyValue('--jzsa-fs-photo-lift')) || 0;
        const counterTop = counter.getBoundingClientRect().top;
        return lift > 0 && counterTop > box.top + height ? 'under photo' : `lift ${lift}, counter ${counterTop}`;
    }), { timeout: 10_000 }).toBe('under photo');
});

test('the production engine accepts measured geometry from a real album', async ({ page }) => {
    await gotoFixture(page, '/?pagename=info-fixture');
    const album = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)').nth(1);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    const box = album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-top');
    await expect(box).toBeVisible({ timeout: 20_000 });
    const result = await album.evaluate((element) => {
        const engine = (window as any).JZSALayoutEngine;
        if (!engine) throw new Error('Production LayoutEngine was not loaded.');
        const rect = (node: Element) => {
            const r = node.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        const stage = rect(element);
        const info = rect(element.querySelector(':scope > .jzsa-info-stack-top > .jzsa-info-top')!);
        const obstacles = Array.from(element.querySelectorAll(':scope > .swiper-button-prev, :scope > .swiper-button-next, :scope > .swiper-button-fullscreen, :scope > .swiper-button-external-link, :scope > .swiper-button-download'))
            .filter((node) => {
                const style = getComputedStyle(node);
                return style.display !== 'none' && style.visibility !== 'hidden';
            }).map(rect).filter((r) => r.width > 0 && r.height > 0);
        return engine.computeLayout({ stage, obstacles, gap: 0, items: [{ id: 'top', anchor: 'center',
            y: info.y, minWidth: 1, order: 0, wrap: false,
            measurement: { state: 'known', width: info.width, height: info.height } }] });
    });
    expect(result.status).toBe('ok');
    expect(result.placements).toHaveLength(1);
    expect(Number.isFinite(result.placements[0].rect.x)).toBe(true);
});

test('shadow measurement remains isolated to the selected inline slider', async ({ page }) => {
    await gotoFixture(page, '/?pagename=info-fixture');
    const albums = page.locator('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)');
    const album = albums.nth(1);
    await album.scrollIntoViewIfNeeded();
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await expect(album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-top')).toBeVisible({ timeout: 20_000 });
    await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/inline-adapter.js') });
    const result = await album.evaluate((element) => {
        element.setAttribute('data-jzsa-controls-style', 'outline');
        const adapter = (window as any).JZSALayoutInlineAdapter;
        const other = document.querySelector('.jzsa-album:not(.jzsa-gallery-slideshow):not(.jzsa-gallery-controls)')!;
        const before = other.outerHTML;
        const input = adapter.snapshot(element);
        const plan = adapter.plan(element, (window as any).JZSALayoutEngine);
        const restore = adapter.apply(element, plan);
        const otherUnchanged = before === other.outerHTML;
        if (restore) restore();
        return { input, plan, applied: !!restore, otherUnchanged };
    });
    expect(result.input.items.length).toBeGreaterThan(0);
    expect(result.plan.status).toBe('ok');
    expect(result.plan.placements).toHaveLength(result.input.items.length);
    expect(result.applied).toBe(true);
    expect(result.otherUnchanged).toBe(true);
});

for (const skin of ['soft', 'circular', 'outline']) {
    test(`shadow measurement reserves revealable controls for ${skin}`, async ({ page }) => {
        await page.setContent(`<style>
            .jzsa-album { position:relative; width:400px; height:300px }
            .swiper-button-fullscreen { position:absolute; right:10px; top:10px; width:40px; height:40px; opacity:0 }
            .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
            .jzsa-info-box { width:150px; height:24px; white-space:nowrap }
        </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="${skin}">
            <button class="swiper-button-fullscreen"></button>
            <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Information</div></div>
        </div>`);
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/inline-adapter.js') });
        const result = await page.locator('.jzsa-album').evaluate((host) => {
            const adapter = (window as any).JZSALayoutInlineAdapter;
            const before = adapter.snapshot(host);
            (host.querySelector('button') as HTMLElement).style.opacity = '1';
            const revealed = adapter.snapshot(host);
            (host.querySelector('button') as HTMLElement).style.display = 'none';
            const absent = adapter.snapshot(host);
            host.classList.add('jzsa-pseudo-fullscreen');
            return { before, revealed, absent, viewer: adapter.snapshot(host) };
        });
        expect(result.before.items).toEqual(result.revealed.items);
        expect(result.before.items.map((item: any) => item.id)).toContain('action-0');
        expect(result.before.obstacles).toHaveLength(0);
        expect(result.absent.obstacles).toHaveLength(0);
        expect(result.absent.items.map((item: any) => item.id)).not.toContain('action-0');
        expect(result.viewer).toBeNull();
    });
}

test('micro profile keeps a 24px hit target and draws a 12px control glyph', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:30px; height:30px; overflow:hidden }
        .swiper-button-fullscreen { position:absolute; top:0; right:0; width:44px; height:44px; margin:0; padding:0 }
    </style><div class="jzsa-album" id="micro-layout" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-fullscreen" aria-label="Open fullscreen"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.title">Title</div></div>
    </div><div id="jzsa-layout-warning-micro-layout" hidden></div>`);
    await page.addStyleTag({ path: resolve(process.cwd(), 'assets/css/controls-tokens.css') });
    await page.addStyleTag({ path: resolve(process.cwd(), 'assets/css/controls-styles.css') });
    await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/geometry.js') });
    await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/layout-engine.js') });
    await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/inline-adapter.js') });

    const result = await page.locator('#micro-layout').evaluate((host) => {
        const adapter = (window as any).JZSALayoutInlineAdapter;
        const plan = adapter.plan(host, (window as any).JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const button = host.querySelector('button')! as HTMLElement;
        const rect = button.getBoundingClientRect();
        const glyph = button.style.getPropertyValue('--jzsa-layout-control-glyph');
        const pseudo = getComputedStyle(button, ':after');
        const maskSize = pseudo.maskSize;
        const warningVisible = !document.querySelector('#jzsa-layout-warning-micro-layout')!.hasAttribute('hidden');
        if (restore) restore();
        return { width: rect.width, height: rect.height, glyph, maskSize, warningVisible };
    });
    expect(result).toMatchObject({ width: 24, height: 24, glyph: '12px', maskSize: '12px 12px', warningVisible: true });
});

test('a surface below 24px shows only the photo, even when the close control is pinned', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:10px; height:10px; overflow:hidden }
        .jzsa-lightbox-close { position:absolute; top:0; right:0; width:44px; height:44px }
        .jzsa-info-stack-top { position:absolute; top:0; left:0; right:0 }
        .jzsa-info-box { width:10px; height:10px }
    </style><div class="jzsa-album" id="image-only-layout" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="jzsa-lightbox-close" aria-label="Close"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.title">Title</div></div>
    </div><div id="jzsa-layout-warning-image-only-layout" hidden></div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const hidden = Array.from(host.querySelectorAll('button,.jzsa-info-box'))
            .every((element) => getComputedStyle(element).display === 'none');
        const warningVisible = !document.querySelector('#jzsa-layout-warning-image-only-layout')!.hasAttribute('hidden');
        if (restore) restore();
        return { status: plan.status, profile: plan.profile.profile, hidden: plan.hidden, allUiHidden: hidden, warningVisible };
    });
    expect(result).toMatchObject({ status: 'ok', profile: 'image-only', hidden: ['action-0', 'info.title'],
        allUiHidden: true, warningVisible: true });
});

test('wrapped text can be measured at a narrower width without changing the original', async ({ page }) => {
    await page.setContent(`<style>
        .stage { transform:scale(.75); transform-origin:top left }
        .info { width:240px; padding:6px; border:1px solid; font:16px sans-serif; white-space:normal }
    </style><div class="stage"><div class="info">This text is long enough to wrap onto more lines when the available width changes.</div></div>`);
    await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout/inline-adapter.js') });
    const result = await page.locator('.info').evaluate((box) => {
        const before = box.getBoundingClientRect();
        const parentCount = box.parentElement!.children.length;
        const measured = (window as any).JZSALayoutInlineAdapter.measureAtWidth(box, before.width / 2);
        const after = box.getBoundingClientRect();
        return { before: { width: before.width, height: before.height },
            after: { width: after.width, height: after.height }, measured,
            parentCount, afterCount: box.parentElement!.children.length };
    });
    expect(result.measured.height).toBeGreaterThan(result.before.height);
    expect(result.measured.measuredAtWidth).toBeCloseTo(result.before.width / 2);
    expect(result.after).toEqual(result.before);
    expect(result.afterCount).toBe(result.parentCount);
});

test('wrapping text beside a control is shown whole on its row before returning a complete result', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:400px; height:100px }
        .swiper-button-fullscreen { position:absolute; right:10px; top:10px; width:70px; height:80px }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-box { width:320px; font:16px sans-serif; white-space:normal }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-fullscreen"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Long text which needs additional lines when it has to fit beside a control.</div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const box = host.querySelector('.jzsa-info-box') as HTMLElement;
        const before = box.getBoundingClientRect();
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const applied = box.getBoundingClientRect();
        const action = host.querySelector('.swiper-button-fullscreen')!.getBoundingClientRect();
        const appliedRect = { x: applied.x, y: applied.y, width: applied.width, height: applied.height };
        const actionRect = { x: action.x, y: action.y, width: action.width, height: action.height };
        if (restore) restore();
        const after = box.getBoundingClientRect();
        return { plan, applied: !!restore, appliedRect, actionRect,
            before: { x: before.x, y: before.y, width: before.width, height: before.height },
            after: { x: after.x, y: after.y, width: after.width, height: after.height } };
    });
    const infoPlacement = result.plan.placements.find((placement: any) => placement.id === 'info-0');
    expect(infoPlacement).toBeTruthy();
    expect(result.plan.status).toBe('ok');
    expect(infoPlacement.rect.x).toBeGreaterThanOrEqual(0);
    expect(infoPlacement.rect.x + infoPlacement.rect.width).toBeLessThanOrEqual(408);
    // Text the author lets wrap is shown whole in extra lines beside the
    // control; it fills the height of the control when that is enough.
    expect(infoPlacement.overflow).toBe('none');
    expect(infoPlacement.rect.y).toBeCloseTo(result.actionRect.y, 0);
    expect(infoPlacement.rect.x + infoPlacement.rect.width <= result.actionRect.x ||
        result.actionRect.x + result.actionRect.width <= infoPlacement.rect.x ||
        infoPlacement.rect.y + infoPlacement.rect.height <= result.actionRect.y ||
        result.actionRect.y + result.actionRect.height <= infoPlacement.rect.y).toBe(true);
    expect(result.applied).toBe(true);
    expect(result.appliedRect.width).toBeCloseTo(infoPlacement.rect.width, 0);
    expect(result.after).toEqual(result.before);
});

test('progressive degradation keeps tiny tiles photo-first and restores every authored state', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:70px; height:70px; }
        .swiper-button-fullscreen, .swiper-button-download { position:absolute; top:10px; right:10px; width:44px; height:44px; margin:0; }
        .jzsa-info-stack-top { position:absolute; top:10px; left:10px; width:150px; height:24px; }
        .jzsa-info-box { display:block; width:150px; height:24px; white-space:nowrap; }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-fullscreen" aria-label="Open fullscreen"></button>
        <button class="swiper-button-download" aria-label="Download"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.title">Album title</div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const title = host.querySelector('.jzsa-info-box') as HTMLElement;
        const primary = host.querySelector('.swiper-button-fullscreen') as HTMLElement;
        const secondary = host.querySelector('.swiper-button-download') as HTMLElement;
        const styleValue = (element: HTMLElement) => element.getAttribute('style') || null;
        const before = {
            titleStyle: styleValue(title), primaryStyle: styleValue(primary),
            secondaryStyle: styleValue(secondary), titleAria: title.getAttribute('aria-hidden'),
            secondaryTabIndex: secondary.getAttribute('tabindex')
        };
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const degraded = {
            profile: plan.profile.profile, hidden: plan.hidden,
            titleDisplay: getComputedStyle(title).display,
            primaryDisplay: getComputedStyle(primary).display,
            secondaryDisplay: getComputedStyle(secondary).display
        };
        if (restore) restore();
        return { plan, applied: !!restore, before, after: {
            titleStyle: styleValue(title), primaryStyle: styleValue(primary),
            secondaryStyle: styleValue(secondary), titleAria: title.getAttribute('aria-hidden'),
            secondaryTabIndex: secondary.getAttribute('tabindex')
        }, degraded };
    });
    expect(result.plan.status).toBe('ok');
    expect(result.degraded.profile).toBe('small');
    expect(result.plan.sizePolicy).toMatchObject({ controlSize: 28, glyphSize: 14, fontSize: 11 });
    // Both buttons share one corner of a 70px tile: the less important one is
    // hidden instead of being moved out of the top row.
    expect(result.degraded.hidden).toEqual(['action-1']);
    expect(result.degraded.titleDisplay).not.toBe('none');
    expect(result.degraded.primaryDisplay).not.toBe('none');
    expect(result.degraded.secondaryDisplay).toBe('none');
    expect(result.plan.placements.find((item: any) => item.id === 'action-0').rect).toMatchObject({ width: 28, height: 28 });
    expect(result.applied).toBe(true);
    expect(result.after).toEqual(result.before);
});

test('colliding inline actions move to the nearest free interval and retain their hit size', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:200px; height:150px }
        .swiper-button-external-link, .swiper-button-download { position:absolute; left:10px; top:10px; width:44px; height:44px; margin:0 }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-box { width:150px; height:24px; white-space:nowrap; background:#fff }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-external-link"></button><button class="swiper-button-download"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Information</div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const input = adapter.snapshot(host);
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const buttons = Array.from(host.querySelectorAll('button')).map((button) => {
            const r = button.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
        const info = host.querySelector('.jzsa-info-box')!.getBoundingClientRect();
        const output = { input, plan, applied: !!restore, buttons,
            info: { x: info.x, y: info.y, width: info.width, height: info.height } };
        if (restore) restore();
        return output;
    });
    expect(result.plan.status).toBe('ok');
    expect(result.applied).toBe(true);
    expect(result.buttons).toEqual([
        { x: 10, y: 10, width: 44, height: 44 },
        { x: 60, y: 10, width: 44, height: 44 }
    ]);
    expect(result.info.x + result.info.width <= result.buttons[0].x - 5 ||
        result.info.x >= result.buttons[1].x + result.buttons[1].width + 5 ||
        result.info.y >= result.buttons[0].y + result.buttons[0].height + 5).toBe(true);
});

test('colliding actions use 32px targets on an 80px compact surface', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:80px; height:140px }
        .swiper-button-external-link, .swiper-button-download { position:absolute; left:10px; top:10px; width:44px; height:44px; margin:0 }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-external-link"></button><button class="swiper-button-download"></button>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const buttons = Array.from(host.querySelectorAll('button')).map((button) => {
            const r = button.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
        if (restore) restore();
        return { status: plan.status, applied: !!restore, buttons };
    });
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    expect(result.buttons).toEqual([
        { x: 10, y: 10, width: 32, height: 32 },
        { x: 48, y: 10, width: 32, height: 32 }
    ]);
});

test('small layout reduces controls, drops the button that cannot stay in its row, and keeps one line of wrapped text', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:70px; height:140px }
        .swiper-button-external-link, .swiper-button-download { position:absolute; left:10px; top:10px; width:44px; height:44px; margin:0 }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-box { width:64px; height:200px; white-space:normal }
    </style><div class="jzsa-album" id="tiny-essential" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-external-link"></button><button class="swiper-button-download"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.title">Long text that cannot fit in this short stage.</div></div>
    </div><div id="jzsa-layout-warning-tiny-essential" hidden>Layout warning</div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const info = host.querySelector('.jzsa-info-box') as HTMLElement;
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const buttons = Array.from(host.querySelectorAll('button')).map((button) => {
            const r = button.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
        const hidden = plan.hidden.slice();
        const infoHidden = getComputedStyle(info).display === 'none';
        const infoRect = info.getBoundingClientRect();
        const infoBox = { x: infoRect.x, y: infoRect.y, width: infoRect.width, height: infoRect.height };
        const infoPlacement = plan.placements.find((placement: any) => placement.id === 'info.title');
        const warningVisible = !host.ownerDocument.getElementById('jzsa-layout-warning-tiny-essential')!.hidden;
        if (restore) restore();
        return { status: plan.status, applied: !!restore, buttons, hidden, infoHidden, warningVisible, infoBox,
            overflow: infoPlacement && infoPlacement.overflow };
    });
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    // The second button has no room in its row, so it is hidden rather than
    // moved; wrapped text that cannot be shown whole keeps one line with "...".
    expect(result.hidden).toEqual(['action-1']);
    expect(result.infoHidden).toBe(false);
    expect(result.overflow).toBe('ellipsis');
    expect(result.infoBox.y + result.infoBox.height).toBeLessThanOrEqual(140);
    for (const button of result.buttons) {
        expect(result.infoBox.x + result.infoBox.width <= button.x || button.x + button.width <= result.infoBox.x ||
            result.infoBox.y + result.infoBox.height <= button.y || button.y + button.height <= result.infoBox.y).toBe(true);
    }
    // Smaller controls are reported to administrators as well.
    expect(result.warningVisible).toBe(true);
    expect(result.buttons[0]).toMatchObject({ width: 28, height: 28 });
});

test('image-only fallback warns and hides overlays when no control can fit safely', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:30px; height:30px }
        .swiper-button-external-link, .swiper-button-download { position:absolute; left:10px; top:10px; width:44px; height:44px; margin:0 }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-box { width:64px; height:200px; white-space:normal }
    </style><div class="jzsa-album" id="tiny-image-only" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-external-link"></button><button class="swiper-button-download"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.title">Long text that cannot fit in this short stage.</div></div>
    </div><div id="jzsa-layout-warning-tiny-image-only" hidden>Layout warning</div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const hidden = plan.hidden.slice();
        const hiddenCount = Array.from(host.querySelectorAll('button,.jzsa-info-box'))
            .filter((node) => getComputedStyle(node).display === 'none').length;
        const warningVisible = !host.ownerDocument.getElementById('jzsa-layout-warning-tiny-image-only')!.hidden;
        if (restore) restore();
        return { status:plan.status, profile:plan.profile.profile, hidden, hiddenCount, warningVisible };
    });
    expect(result.status).toBe('ok');
    expect(result.profile).toBe('micro');
    expect(result.hidden).toEqual(expect.arrayContaining(['info.title', 'action-1']));
    expect(result.hidden).not.toContain('action-0');
    expect(result.hiddenCount).toBe(2);
    expect(result.warningVisible).toBe(true);
});

test('carousel tile pagination text is planned as a box instead of a fixed control', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:120px; height:140px }
        .swiper-slide { position:relative; width:120px; height:140px }
        .jzsa-carousel-slide-overlay-btn { position:absolute; left:10px; top:10px; width:44px; height:44px; margin:0 }
        .jzsa-info-bottom { position:absolute; left:3px; bottom:10px; width:64px; height:24px; white-space:nowrap; background:#fff }
    </style><div class="jzsa-album" data-mode="carousel" data-jzsa-controls-style="outline">
        <div class="swiper-slide"><button class="swiper-button-fullscreen jzsa-carousel-slide-overlay-btn"></button>
            <button class="swiper-button-download jzsa-carousel-slide-overlay-btn"></button>
            <div class="jzsa-carousel-tile-info-box jzsa-info-box jzsa-info-bottom" data-jzsa-layout-role="info.bottom">1 / 8</div>
        </div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.swiper-slide').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const input = adapter.snapshot(host);
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const info = host.querySelector('.jzsa-info-bottom') as HTMLElement;
        const r = info.getBoundingClientRect();
        const output = { ids: input.items.map((item: any) => item.id), status: plan.status,
            placementIds: plan.placements.map((placement: any) => placement.id), applied: !!restore,
            info: { x:r.x,y:r.y,width:r.width,height:r.height } };
        if (restore) restore();
        return output;
    });
    expect(result.ids).toContain('info.bottom');
    expect(result.status).toBe('ok');
    expect(result.placementIds).toContain('info.bottom');
    expect(result.applied).toBe(true);
    expect(result.info.width).toBeGreaterThan(0);
});

test('partially visible carousel tiles keep their full tile as the layout surface', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:320px; height:140px; overflow:hidden }
        .swiper-slide { position:absolute; left:-40px; top:0; width:120px; height:120px }
        .jzsa-info-stack-top, .jzsa-info-stack-bottom { position:absolute; left:10px; width:100px }
        .jzsa-info-stack-top { top:0 }
        .jzsa-info-stack-bottom { top:30px }
        .jzsa-info-box { display:block; width:100px; white-space:normal; font:16px/20px sans-serif }
    </style><div class="jzsa-album" data-mode="carousel" data-jzsa-controls-style="outline">
        <div class="swiper-slide">
            <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Top label wraps into another line</div></div>
            <div class="jzsa-info-stack-bottom"><div class="jzsa-info-box">Bottom label wraps into another line</div></div>
        </div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.swiper-slide').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const input = adapter.snapshot(host);
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const rects = Array.from(host.querySelectorAll('.jzsa-info-box')).map((box) => {
            const r = box.getBoundingClientRect();
            return { left:r.left,top:r.top,right:r.right,bottom:r.bottom };
        });
        const overlap = Math.min(rects[0].right, rects[1].right) > Math.max(rects[0].left, rects[1].left) &&
            Math.min(rects[0].bottom, rects[1].bottom) > Math.max(rects[0].top, rects[1].top);
        const output = { hasVisibleRect: !!input.visibleRect, status: plan.status, applied: !!restore, rects, overlap };
        if (restore) restore();
        return output;
    });
    expect(result.hasVisibleRect).toBe(false);
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    expect(result.overlap).toBe(false);
});

test('viewer controls reserve mosaic arrows even when the gallery wrapper is absent', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:200px; height:160px }
        .jzsa-lightbox-close { position:absolute; top:10px; right:10px; width:44px; height:44px }
        .jzsa-mosaic { position:absolute; top:10px; right:10px; width:44px; height:44px }
    </style><div class="jzsa-album jzsa-lightbox-active" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="jzsa-lightbox-close"></button>
        <div class="jzsa-mosaic"></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const input = adapter.snapshot(host, true);
        const plan = adapter.plan(host, w.JZSALayoutEngine, true);
        const restore = adapter.apply(host, plan);
        const close = host.querySelector('.jzsa-lightbox-close')!.getBoundingClientRect();
        const mosaic = host.querySelector('.jzsa-mosaic')!.getBoundingClientRect();
        const output = { obstacleCount:input.obstacles.length, status:plan.status, applied:!!restore,
            overlap:Math.min(close.right,mosaic.right)>Math.max(close.left,mosaic.left)&&
                Math.min(close.bottom,mosaic.bottom)>Math.max(close.top,mosaic.top) };
        if (restore) restore();
        return output;
    });
    expect(result.obstacleCount).toBe(1);
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    expect(result.overlap).toBe(false);
});

test('root fraction pagination keeps a distinct layout id from photo bottom information', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:300px; height:100px }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-top { width:100px; height:24px; white-space:nowrap; background:#fff }
        .jzsa-info-stack-bottom { position:absolute; left:0; right:0; bottom:10px; display:flex; justify-content:center }
        .jzsa-info-bottom { width:110px; height:24px; white-space:nowrap; background:#ddd }
        .swiper-pagination { position:absolute; right:10px; top:10px; width:80px; height:24px; white-space:nowrap; background:#eee }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <div class="swiper-pagination">1 / 8</div>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box jzsa-info-top" data-jzsa-layout-role="info.top">Title</div></div>
        <div class="jzsa-info-stack-bottom"><div class="jzsa-info-box jzsa-info-bottom" data-jzsa-layout-role="info.bottom">Photo caption</div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const input = adapter.snapshot(host);
        const plan = adapter.plan(host, w.JZSALayoutEngine);
        const restore = adapter.apply(host, plan);
        const pagination = host.querySelector('.swiper-pagination') as HTMLElement;
        const r = pagination.getBoundingClientRect();
        const output = { ids: input.items.map((item: any) => item.id), obstacleCount: input.obstacles.length,
            status: plan.status,
            placements: plan.placements.map((item: any) => item.id), applied: !!restore,
            pagination: { x:r.x,y:r.y,width:r.width,height:r.height } };
        if (restore) restore();
        return output;
    });
    expect(result.ids).toContain('info.pagination');
    expect(result.ids).toContain('info.bottom');
    expect(new Set(result.ids).size).toBe(result.ids.length);
    expect(result.obstacleCount).toBe(0);
    expect(result.status).toBe('ok');
    expect(result.placements).toContain('info.pagination');
    expect(result.placements).toContain('info.bottom');
    expect(result.applied).toBe(true);
    expect(result.pagination.width).toBeLessThanOrEqual(80);
    expect(result.pagination.height).toBeLessThanOrEqual(24);
});

test('removing a slider disposes its controller without affecting another slider', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:400px; height:200px }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; justify-content:center }
        .jzsa-info-box { width:150px; height:24px; white-space:nowrap }
    </style>${[1, 2].map((id) => `<div id="album-${id}" class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Information</div></div></div>`).join('')}`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const w = window as any;
        w.firstHost = document.querySelector('#album-1');
        w.JZSALayoutInlineAdapter.createController(w.firstHost, w.JZSALayoutEngine);
        w.JZSALayoutInlineAdapter.createController(document.querySelector('#album-2'), w.JZSALayoutEngine);
    });
    await expect.poll(() => page.locator('#album-1 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await expect.poll(() => page.locator('#album-2 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await page.locator('#album-1').evaluate((el) => el.remove());
    await expect.poll(() => page.evaluate(() => (window as any).firstHost.querySelector('.jzsa-info-box').style.position)).toBe('');
    expect(await page.locator('#album-2 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
});

for (const mode of ['gallery', 'carousel']) {
    test(`tile measurements are isolated and stable on hover in ${mode}`, async ({ page }) => {
        const tileClass = mode === 'gallery' ? 'jzsa-gallery-item' : 'swiper-slide';
        await page.setContent(`<style>
            .jzsa-album { position:relative; width:500px; height:200px; display:flex }
            .tile { position:relative; width:180px; height:160px }
            .jzsa-gallery-thumb-fs-btn { position:absolute; right:4px; top:4px; width:32px; height:32px; opacity:0 }
            .tile:hover .jzsa-gallery-thumb-fs-btn { opacity:1 }
            .jzsa-info-stack-top { position:absolute; left:0; right:0; top:4px; display:flex; justify-content:center }
            .jzsa-info-box { width:80px; height:24px; white-space:nowrap; overflow:hidden }
        </style><div class="jzsa-album" data-mode="${mode}" data-jzsa-controls-style="outline">
            ${[1, 2].map((id) => `<div class="tile ${tileClass}" id="tile-${id}">
                <button class="jzsa-gallery-thumb-fs-btn"></button>
                <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Information</div></div></div>`).join('')}
        </div>`);
        for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
            await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
        }
        const measure = () => page.locator('#tile-1').evaluate((host) => {
            const w = window as any;
            const input = w.JZSALayoutInlineAdapter.snapshot(host);
            return { input, plan: w.JZSALayoutInlineAdapter.plan(host, w.JZSALayoutEngine) };
        });
        const before = await measure();
        await page.locator('#tile-1').hover();
        const after = await measure();
        expect(before.input.obstacles).toHaveLength(0);
        expect(before.input.items.map((item: any) => item.id)).toContain('action-0');
        expect(after.input.items).toEqual(before.input.items);
        expect(after.plan).toEqual(before.plan);
        expect(before.plan.status).toBe('ok');
    });
}

test('gallery tile plans clear the real styled corner control without collision or hover shift', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const sourceAlbum = page.locator('.jzsa-album.swiper').first();
    await expect(sourceAlbum).toBeVisible();
    await sourceAlbum.evaluate((el) => el.classList.add('layout-test-root'));
    const album = page.locator('.layout-test-root');
    for (const style of ['soft', 'circular', 'outline']) {
        for (const width of [220, 290, 340]) {
            const result = await album.evaluate((el, args) => {
                const root = el as HTMLElement;
                root.classList.add('jzsa-gallery-album');
                root.classList.remove('swiper');
                root.dataset.mode = 'gallery';
                root.dataset.jzsaControlsStyle = args.style;
                root.querySelector('.layout-test-tile')?.remove();
                const tile = document.createElement('div');
                tile.className = 'jzsa-gallery-item layout-test-tile';
                tile.style.cssText = `position:relative;width:${args.width}px;height:200px`;
                tile.innerHTML = '<div class="jzsa-info-stack jzsa-info-stack-top"><div class="jzsa-info-box jzsa-info-top">A long photo filename for testing</div></div><button class="swiper-button-fullscreen jzsa-gallery-thumb-fs-btn"></button>';
                root.appendChild(tile);
                const w = window as any;
                const adapter = w.JZSALayoutInlineAdapter;
                const plan = adapter.plan(tile, w.JZSALayoutEngine);
                const restore = adapter.apply(tile, plan);
                const box = tile.querySelector('.jzsa-info-box')!.getBoundingClientRect();
                const button = tile.querySelector('button')!.getBoundingClientRect();
                const bounds = tile.getBoundingClientRect();
                tile.classList.add('jzsa-item-touched');
                const hovered = tile.querySelector('.jzsa-info-box')!.getBoundingClientRect();
                const separated = button.bottom + 5 <= box.top || box.bottom + 5 <= button.top ||
                    button.right + 5 <= box.left || box.right + 5 <= button.left;
                const mid = (bounds.left + bounds.right) / 2;
                const result = { status: plan?.status, applied: !!restore, separated,
                    centered: (box.left + box.right - bounds.left - bounds.right) / 2,
                    symmetric: 2 * Math.min(mid - bounds.left, button.left - 6 - mid), width: box.width,
                    widthBefore: box.width, widthAfter: hovered.width };
                if (restore) restore();
                return result;
            }, { style, width });
            expect(result.status, `${style} ${width}`).toBe('ok');
            expect(result.applied, `${style} ${width}`).toBe(true);
            expect(result.separated, `${style} ${width}`).toBe(true);
            // Centered text may leave the center only to use more of its row.
            expect(Math.abs(result.centered) < 1 || result.width > result.symmetric - 1, `${style} ${width}`).toBe(true);
            expect(result.widthAfter).toBeCloseTo(result.widthBefore, 2);
        }
    }
});

test('a narrow carousel tile moves long text under its corner action and keeps it centered', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const root = page.locator('.jzsa-album.swiper').first();
    await expect(root).toBeVisible();
    const result = await root.evaluate((el) => {
        const album = el as HTMLElement;
        album.dataset.mode = 'carousel';
        album.dataset.jzsaControlsStyle = 'outline';
        const tile = document.createElement('div');
        tile.className = 'swiper-slide layout-test-tile';
        tile.style.cssText = 'position:absolute;left:100px;top:0;width:132px;height:300px';
        tile.innerHTML = '<div class="jzsa-info-stack jzsa-info-stack-top jzsa-carousel-tile-info-stack"><div class="jzsa-info-box jzsa-info-top">A long filename for the image</div><div class="jzsa-info-box jzsa-info-top-secondary">4000 × 3000</div></div><button class="swiper-button-fullscreen jzsa-gallery-thumb-fs-btn jzsa-carousel-slide-overlay-btn"></button>';
        album.appendChild(tile);
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const authoredTop = (tile.querySelector('.jzsa-info-top') as HTMLElement).getBoundingClientRect().top;
        const plan = adapter.plan(tile, w.JZSALayoutEngine);
        const restore = adapter.apply(tile, plan);
        const boxes = Array.from(tile.querySelectorAll('.jzsa-info-box')).map((box) => {
            const r = box.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width,
                textOverflow: getComputedStyle(box).textOverflow };
        });
        const b = tile.querySelector('button')!.getBoundingClientRect();
        const t = tile.getBoundingClientRect();
        const result = { status: plan?.status, applied: !!restore, boxes, authoredTop, tileMiddle: t.left + t.width / 2,
            button: { left: b.left, right: b.right, top: b.top, bottom: b.bottom } };
        if (restore) restore();
        tile.remove();
        return result;
    });
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    expect(result.boxes[0].textOverflow).toBe('ellipsis');
    // The corner action leaves no room in the middle of its row.
    expect(result.boxes[0].top).toBeGreaterThanOrEqual(result.button.bottom);
    expect((result.boxes[0].left + result.boxes[0].right) / 2).toBeCloseTo(result.tileMiddle, 0);
    for (const box of result.boxes) {
        const separate = box.right <= result.button.left || box.left >= result.button.right ||
            box.bottom <= result.button.top || box.top >= result.button.bottom;
        expect(separate).toBe(true);
        expect(box.width).toBeGreaterThanOrEqual(24);
    }
    expect(result.boxes[1].top).toBeGreaterThanOrEqual(result.boxes[0].bottom);
});

test('a gallery-sized tile keeps a long filename on its top row and ellipsizes it', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const root = page.locator('.jzsa-album.swiper').first();
    await expect(root).toBeVisible();
    const result = await root.evaluate((el) => {
        const album = el as HTMLElement;
        album.dataset.mode = 'carousel';
        album.dataset.jzsaControlsStyle = 'outline';
        const tile = document.createElement('div');
        tile.className = 'swiper-slide layout-test-tile';
        tile.style.cssText = 'position:absolute;left:100px;top:0;width:264px;height:198px';
        tile.innerHTML = '<div class="jzsa-info-stack jzsa-info-stack-top jzsa-carousel-tile-info-stack"><div class="jzsa-info-box jzsa-info-top">20251018_1111_HorseRiding_Kyrgyzstan.jpg</div><div class="jzsa-info-box jzsa-info-top-secondary">1655 × 1241</div></div><button class="swiper-button-fullscreen jzsa-gallery-thumb-fs-btn jzsa-carousel-slide-overlay-btn"></button>';
        album.appendChild(tile);
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const title = tile.querySelector('.jzsa-info-top') as HTMLElement;
        const authoredTop = title.getBoundingClientRect().top;
        const plan = adapter.plan(tile, w.JZSALayoutEngine);
        const restore = adapter.apply(tile, plan);
        const boxes = Array.from(tile.querySelectorAll('.jzsa-info-box')).map((box) => {
            const r = box.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width,
                textOverflow: getComputedStyle(box).textOverflow };
        });
        const button = tile.querySelector('button')!.getBoundingClientRect();
        const result = { status: plan?.status, applied: !!restore, authoredTop, boxes,
            button: { left: button.left, right: button.right, top: button.top, bottom: button.bottom } };
        if (restore) restore();
        tile.remove();
        return result;
    });

    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    // One line sits vertically centered with the corner action of its row.
    expect((result.boxes[0].top + result.boxes[0].bottom) / 2).toBeCloseTo((result.button.top + result.button.bottom) / 2, 0);
    expect(result.boxes[0].textOverflow).toBe('ellipsis');
    for (const box of result.boxes) {
        const separate = box.right <= result.button.left || box.left >= result.button.right ||
            box.bottom <= result.button.top || box.top >= result.button.bottom;
        expect(separate).toBe(true);
        expect(box.width).toBeGreaterThanOrEqual(24);
    }
    expect(result.boxes[1].top).toBeGreaterThanOrEqual(result.boxes[0].bottom);
});

test('one tile scheduler handles a large album and follows the visible viewport', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:400px }
        .jzsa-gallery-item { position:relative; width:200px; height:120px }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:4px; display:flex; justify-content:center }
        .jzsa-info-box { width:80px; height:24px; white-space:nowrap }
    </style><div class="jzsa-album" data-mode="gallery" data-jzsa-controls-style="outline">
        ${Array.from({ length: 100 }, (_, id) => `<div class="jzsa-gallery-item" id="item-${id}">
            <div class="jzsa-info-stack-top"><div class="jzsa-info-box">Information</div></div></div>`).join('')}
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const w = window as any;
        const OriginalObserver = window.ResizeObserver;
        w.observeCount = 0;
        w.ResizeObserver = class extends OriginalObserver {
            observe(target: Element, options?: ResizeObserverOptions) { w.observeCount++; super.observe(target, options); }
        };
        w.computeCount = 0;
        const engine = { computeLayout(input: unknown) { w.computeCount++; return w.JZSALayoutEngine.computeLayout(input); } };
        w.controller = w.JZSALayoutInlineAdapter.createTileController(document.querySelector('.jzsa-album'), engine, '.jzsa-gallery-item');
    });
    await expect.poll(() => page.locator('#item-0 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    expect(await page.evaluate(() => (window as any).observeCount)).toBe(1);
    expect(await page.evaluate(() => (window as any).computeCount)).toBeLessThan(30);
    expect(await page.locator('#item-99 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('');
    await page.locator('#item-99').scrollIntoViewIfNeeded();
    await expect.poll(() => page.locator('#item-99 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await page.evaluate(() => (window as any).controller.dispose());
    expect(await page.locator('#item-99 .jzsa-info-box').evaluate((el: HTMLElement) => el.style.position)).toBe('');
});

test('partially visible gallery tiles receive PDL and notify the album warning', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await page.setContent(`<style>
        html, body { margin: 0 }
        .spacer { height: 550px }
        .jzsa-album { position:relative; width:320px }
        .jzsa-gallery-item { position:relative; width:320px; height:100px }
        .jzsa-info-stack-top, .jzsa-info-stack-bottom { position:absolute; left:0; right:0; display:flex; justify-content:center }
        .jzsa-info-stack-top { top:4px }
        .jzsa-info-stack-bottom { bottom:4px }
        .jzsa-info-box { box-sizing:border-box; width:280px; height:160px; font-size:48px; white-space:normal }
    </style><div class="spacer"></div>
    <div class="jzsa-album" id="partial-visibility" data-mode="gallery" data-jzsa-controls-style="outline">
        <div class="jzsa-gallery-item" id="partial-tile">
            <div class="jzsa-info-stack-top"><div class="jzsa-info-box jzsa-info-top-secondary" data-jzsa-layout-role="info.top.secondary">Secondary photo details occupy a tall area.</div></div>
            <div class="jzsa-info-stack-bottom"><div class="jzsa-info-box jzsa-info-bottom" data-jzsa-layout-role="info.bottom">Photo counter and caption occupy a tall area.</div></div>
        </div>
    </div><div id="jzsa-layout-warning-partial-visibility" hidden>Layout degraded.</div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const album = document.querySelector('#partial-visibility')!;
        (window as any).controller = (window as any).JZSALayoutInlineAdapter.createTileController(
            album, (window as any).JZSALayoutEngine, '.jzsa-gallery-item'
        );
    });

    await expect.poll(() => page.locator('#partial-tile').evaluate((tile) => {
        const r = tile.getBoundingClientRect();
        return r.top < innerHeight && r.bottom > 0;
    })).toBe(true);
    // Both labels stay visible in a reduced font instead of being hidden.
    await expect.poll(() => page.locator('#partial-tile .jzsa-info-bottom').evaluate((el: HTMLElement) => el.style.fontSize)).toBe('12px');
    await expect(page.locator('#partial-tile .jzsa-info-top-secondary')).toHaveCSS('font-size', '12px');
    await expect(page.locator('#jzsa-layout-warning-partial-visibility')).toBeVisible();
    await page.evaluate(() => (window as any).controller.dispose());
});

test('carousel tiles reflow when a shared control becomes visible after initialization', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:200px; height:100px }
        .swiper-slide { position:relative; width:200px; height:100px }
        .jzsa-carousel-slide-overlay-btn { position:absolute; top:0; left:0; width:44px; height:44px }
        .swiper-button-play-pause { position:absolute; top:0; left:0; width:44px; height:44px }
        .hidden { display:none }
    </style><div class="jzsa-album" data-mode="carousel" data-jzsa-controls-style="outline">
        <button class="swiper-button-play-pause hidden"></button>
        <div class="swiper-wrapper"><div class="swiper-slide"><button class="swiper-button-external-link jzsa-carousel-slide-overlay-btn"></button></div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const w = window as any;
        w.controller = w.JZSALayoutInlineAdapter.createTileController(
            document.querySelector('.jzsa-album'), w.JZSALayoutEngine, ':scope > .swiper-wrapper > .swiper-slide'
        );
    });
    const tileButton = page.locator('.swiper-slide .swiper-button-external-link');
    const playPause = page.locator('.swiper-button-play-pause');
    await expect.poll(() => tileButton.evaluate((button: HTMLElement) => button.style.left)).toBe('0px');
    await playPause.evaluate((button: HTMLElement) => button.classList.remove('hidden'));
    await expect.poll(async () => {
        const tile = await tileButton.boundingBox();
        const shared = await playPause.boundingBox();
        return !!tile && !!shared && (tile.x + tile.width <= shared.x || tile.x >= shared.x + shared.width ||
            tile.y + tile.height <= shared.y || tile.y >= shared.y + shared.height);
    }).toBe(true);
    await page.evaluate(() => (window as any).controller.dispose());
});

test('viewer shadow plan respects the scaled info stack and shows a short title whole', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    const result = await album.evaluate((el) => {
        const host = el as HTMLElement;
        host.dataset.jzsaControlsStyle = 'outline';
        host.classList.add('jzsa-is-fullscreen', 'jzsa-pseudo-fullscreen');
        host.style.setProperty('--jzsa-controls-fs-scale', '1.25');
        host.querySelector(':scope > .jzsa-info-stack-top')?.remove();
        const stack = document.createElement('div');
        stack.className = 'jzsa-info-stack jzsa-info-stack-top';
        stack.innerHTML = '<div class="jzsa-info-box jzsa-info-top">A photo title</div>';
        host.appendChild(stack);
        const w = window as any;
        const adapter = w.JZSALayoutInlineAdapter;
        const baseline = adapter.plan(host, w.JZSALayoutEngine);
        const plan = adapter.plan(host, w.JZSALayoutEngine, true);
        const restore = adapter.apply(host, plan);
        const box = stack.querySelector('.jzsa-info-box')!.getBoundingClientRect();
        const stage = host.getBoundingClientRect();
        const placement = plan.placements.find((item: any) => item.id.indexOf('info') === 0);
        const value = { baseline, status: plan?.status, applied: !!restore, overflow: placement && placement.overflow,
            centerError: (box.left + box.right - stage.left - stage.right) / 2 };
        if (restore) restore();
        return value;
    });
    expect(result.baseline).toBeNull();
    expect(result.status).toBe('ok');
    expect(result.applied).toBe(true);
    // The short title is shown whole; it moves off center only as far as the
    // buttons of its row require.
    expect(result.overflow).toBe('none');
    expect(Math.abs(result.centerError)).toBeLessThan(40);
});

test('fullscreen planning is the same when entered directly or through lightbox', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const sourceAlbum = page.locator('.jzsa-album').nth(3);
    await sourceAlbum.scrollIntoViewIfNeeded();
    await expect(sourceAlbum).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await sourceAlbum.evaluate((el) => el.classList.add('layout-compare-target'));
    const album = page.locator('.layout-compare-target');
    await album.evaluate((host) => {
        host.querySelector(':scope > .jzsa-info-stack-top')?.remove();
        const stack = document.createElement('div');
        stack.className = 'jzsa-info-stack jzsa-info-stack-top';
        stack.innerHTML = '<div class="jzsa-info-box jzsa-info-top">A photo title</div>';
        host.appendChild(stack);
    });
    const fullscreen = album.locator(':scope > .swiper-button-fullscreen:not(.jzsa-gallery-thumb-fs-btn)');
    await fullscreen.click({ force: true });
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await expect(album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-box')).toBeVisible();
    const measure = () => album.evaluate((host) => {
        const w = window as any;
        return w.JZSALayoutInlineAdapter.plan(host, w.JZSALayoutEngine, true);
    });
    const direct = await measure();
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await album.locator(':scope > .swiper-button-lightbox:not(.jzsa-gallery-thumb-fs-btn)').evaluate((el: HTMLElement) => el.click());
    await expect(page.locator('.jzsa-lightbox-backdrop')).toBeVisible();
    await fullscreen.evaluate((el: HTMLElement) => el.click());
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await expect(album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-box')).toBeVisible();
    const throughLightbox = await measure();
    await page.evaluate(() => document.exitFullscreen());
    expect(direct.status).toBe('ok');
    expect(throughLightbox.status).toBe('ok');
    for (const key of ['x', 'y', 'width', 'height']) {
        expect(throughLightbox.placements[0].rect[key], key).toBeCloseTo(direct.placements[0].rect[key], 0);
    }
});

test('the gated viewer controller updates a real lightbox and restores inline layout', async ({ page }) => {
    await page.addInitScript(() => {
        (window as any).__JZSA_LAYOUT_ENGINE_TEST__ = true;
        (window as any).__JZSA_LAYOUT_ENGINE_VIEWER_TEST__ = true;
    });
    await gotoFixture(page, '/?pagename=info-fixture');
    const sourceAlbum = page.locator('.jzsa-album[data-mode="slider"]').nth(1);
    await sourceAlbum.scrollIntoViewIfNeeded();
    await expect(sourceAlbum).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await sourceAlbum.evaluate((el) => el.classList.add('layout-compare-target'));
    const album = page.locator('.layout-compare-target');
    const box = album.locator(':scope > .jzsa-info-stack-top > .jzsa-info-top');
    await expect(box).toBeVisible();
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    await album.locator(':scope > .swiper-button-lightbox').evaluate((el: HTMLElement) => el.click());
    await expect(page.locator('.jzsa-lightbox-backdrop')).toBeVisible();
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    const result = await album.evaluate((host) => {
        const info = host.querySelector(':scope > .jzsa-info-stack-top > .jzsa-info-top')!.getBoundingClientRect();
        const bounds = host.getBoundingClientRect();
        const close = host.querySelector(':scope > .jzsa-lightbox-close')!.getBoundingClientRect();
        return { center: (info.left + info.right - bounds.left - bounds.right) / 2,
            noOverlap: info.right <= close.left || info.left >= close.right || info.bottom <= close.top || info.top >= close.bottom };
    });
    expect(Math.abs(result.center)).toBeLessThan(1);
    expect(result.noOverlap).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.jzsa-lightbox-backdrop')).not.toBeVisible();
    await expect.poll(() => box.evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
});

test('modern info plans clear controls for all alignments in inline and fullscreen', async ({ page }) => {
    await gotoFixture(page, '/?pagename=viewer-fixture');
    const album = page.locator('.jzsa-album.swiper').first();
    await expect(album).toBeVisible();
    // Stop the album's own layout controller. Otherwise its asynchronous
    // refresh leaves positions from the previous iteration in the DOM that
    // this test then measures as authored geometry.
    await album.evaluate((el: any) => el.swiper && el.swiper.destroy(false, false));
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    for (const style of ['soft', 'circular', 'outline']) {
        for (const fullscreen of [false, true]) {
            for (const align of ['left', 'center', 'right']) {
                const result = await album.evaluate((el, args) => {
                    const host = el as HTMLElement;
                    host.dataset.jzsaControlsStyle = args.style;
                    host.dataset.infoTopTextAlign = args.align;
                    host.dataset.infoWrap = 'true';
                    host.classList.toggle('jzsa-is-fullscreen', args.fullscreen);
                    host.classList.toggle('jzsa-pseudo-fullscreen', args.fullscreen);
                    host.style.width = '400px';
                    host.style.height = '300px';
                    host.querySelector(':scope > .jzsa-info-stack-top')?.remove();
                    const stack = document.createElement('div');
                    stack.className = 'jzsa-info-stack jzsa-info-stack-top';
                    stack.innerHTML = '<div class="jzsa-info-box jzsa-info-top">A readable longer example of an aligned info box</div>';
                    host.appendChild(stack);
                    const w = window as any;
                    const adapter = w.JZSALayoutInlineAdapter;
                    const input = adapter.snapshot(host, true);
                    const plan = adapter.plan(host, w.JZSALayoutEngine, true);
                    const restore = adapter.apply(host, plan);
                    const info = stack.firstElementChild!.getBoundingClientRect();
                    const stage = host.getBoundingClientRect();
                    const overlap = input.obstacles.some((r: any) => info.left < r.x + r.width && info.right > r.x && info.top < r.y + r.height && info.bottom > r.y);
                    // Width that strict centering would have allowed in this row.
                    const mid = (stage.left + stage.right) / 2;
                    const row = input.obstacles.concat(plan.placements.filter((item: any) => item.id.indexOf('action-') === 0)
                        .map((item: any) => item.rect)).filter((r: any) => r.y < info.bottom && r.y + r.height > info.top);
                    const leftLimit = Math.max(stage.left, ...row.filter((r: any) => r.x + r.width <= mid).map((r: any) => r.x + r.width + 6));
                    const rightLimit = Math.min(stage.right, ...row.filter((r: any) => r.x >= mid).map((r: any) => r.x - 6));
                    const result = { status: plan?.status, applied: !!restore, overlap, width: info.width,
                        symmetric: 2 * Math.min(mid - leftLimit, rightLimit - mid),
                        centerError: (info.left + info.right - stage.left - stage.right) / 2 };
                    if (restore) restore();
                    return result;
                }, { style, fullscreen, align });
                const context = `${style} ${fullscreen ? 'fullscreen' : 'inline'} ${align}`;
                expect(result.status, context).toBe('ok');
                expect(result.applied, context).toBe(true);
                expect(result.overlap, context).toBe(false);
                expect(result.width, context).toBeGreaterThan(80);
                // Centered text stays centered unless it uses more of its row
                // than strict centering would allow.
                if (align === 'center') expect(Math.abs(result.centerError) < 1 || result.width > result.symmetric - 1, context).toBe(true);
            }
        }
    }
});

test('long info text ellipsizes before moving from its authored row across alignments and styles', async ({ page }) => {
    await page.setContent(`<style>
        html, body { margin: 0; padding: 0 }
        .jzsa-album { position: relative; width: 400px; height: 300px; overflow: hidden }
        .swiper-button-prev, .swiper-button-next, .swiper-button-fullscreen { position: absolute; width: 36px; height: 36px; }
        .swiper-button-prev { left: 4px; top: 132px }
        .swiper-button-next { right: 4px; top: 132px }
        .swiper-button-fullscreen { top: 4px; right: 4px }
    </style><div class="jzsa-album swiper" id="layout-matrix" data-mode="slider">
        <button class="swiper-button-prev"></button><button class="swiper-button-next"></button>
        <button class="swiper-button-fullscreen"></button>
    </div>`);
    await page.addStyleTag({ path: 'assets/css/swiper-style.css' });
    await page.addStyleTag({ path: 'assets/css/controls-styles.css' });
    await page.addScriptTag({ path: 'assets/js/layout/geometry.js' });
    await page.addScriptTag({ path: 'assets/js/layout/layout-engine.js' });
    await page.addScriptTag({ path: 'assets/js/layout/inline-adapter.js' });
    const album = page.locator('#layout-matrix');
    for (const style of ['soft', 'circular', 'outline']) {
        for (const fullscreen of [false, true]) {
            for (const region of ['top', 'bottom']) {
                for (const align of ['left', 'center', 'right']) {
                    const result = await album.evaluate((el, args) => {
                        const host = el as HTMLElement;
                        host.dataset.jzsaControlsStyle = args.style;
                        host.dataset.infoTopTextAlign = args.align;
                        host.dataset.infoBottomTextAlign = args.align;
                        host.classList.toggle('jzsa-is-fullscreen', args.fullscreen);
                        host.classList.toggle('jzsa-pseudo-fullscreen', args.fullscreen);
                        host.style.width = '400px';
                        host.style.height = '300px';
                        host.querySelector(':scope > .jzsa-info-stack-top')?.remove();
                        host.querySelector(':scope > .jzsa-info-stack-bottom')?.remove();
                        const stack = document.createElement('div');
                        stack.className = `jzsa-info-stack jzsa-info-stack-${args.region}`;
                        stack.style.cssText = `position:absolute;left:0;right:0;${args.region}:4px;display:flex;justify-content:center`;
                        const box = document.createElement('div');
                        box.className = `jzsa-info-box jzsa-info-${args.region}`;
                        box.setAttribute('data-jzsa-layout-role', `info.${args.region}`);
                        box.style.cssText = `white-space:nowrap;align-self:${args.align === 'left' ? 'flex-start' : args.align === 'right' ? 'flex-end' : 'center'}`;
                        box.textContent = 'A_very_long_filename_that_must_be_shortened_to_preserve_the_authored_layout_'.repeat(8);
                        stack.appendChild(box);
                        host.appendChild(stack);
                        const authored = box.getBoundingClientRect();
                        const w = window as any;
                        const adapter = w.JZSALayoutInlineAdapter;
                        const plan = adapter.plan(host, w.JZSALayoutEngine, true);
                        const placement = plan?.placements.find((item: any) => item.id === `info.${args.region}`);
                        const restore = adapter.apply(host, plan);
                        const rendered = box.getBoundingClientRect();
                        const stage = host.getBoundingClientRect();
                        const textOverflow = getComputedStyle(box).textOverflow;
                        const result = { status: plan?.status, applied: !!restore, overflow: placement?.overflow,
                            authoredTop: authored.top, renderedTop: rendered.top, textOverflow,
                            insideStage: rendered.left >= stage.left - 1 && rendered.right <= stage.right + 1 &&
                                rendered.top >= stage.top - 1 && rendered.bottom <= stage.bottom + 1 };
                        if (restore) restore();
                        stack.remove();
                        return result;
                    }, { style, fullscreen, region, align });
                    const context = `${style} ${fullscreen ? 'fullscreen' : 'inline'} ${region} ${align}`;
                    expect(result.status, context).toBe('ok');
                    expect(result.applied, context).toBe(true);
                    expect(result.overflow, context).toBe('ellipsis');
                    expect(result.textOverflow, context).toBe('ellipsis');
                    expect(result.renderedTop, context).toBeCloseTo(result.authoredTop, 0);
                    expect(result.insideStage, context).toBe(true);
                }
            }
        }
    }
});

test('carousel tile and viewer controllers share a host without replacing one another', async ({ page }) => {
    await page.setContent(`<style>
        .jzsa-album { position:relative; width:400px; height:200px }
        .swiper-slide { position:relative; width:200px; height:180px }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:4px; display:flex; justify-content:center }
        .jzsa-info-box { width:80px; height:24px; white-space:nowrap }
    </style><div class="jzsa-album" data-mode="carousel" data-jzsa-controls-style="outline">
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box root-box">Viewer</div></div>
        <div class="swiper-wrapper"><div class="swiper-slide"><div class="jzsa-info-stack-top"><div class="jzsa-info-box tile-box">Tile</div></div></div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const w = window as any;
        const host = document.querySelector('.jzsa-album');
        w.viewerController = w.JZSALayoutInlineAdapter.createController(host, w.JZSALayoutEngine, true);
        w.tileController = w.JZSALayoutInlineAdapter.createTileController(host, w.JZSALayoutEngine, ':scope > .swiper-wrapper > .swiper-slide');
    });
    const rootBox = page.locator('.root-box');
    const tileBox = page.locator('.tile-box');
    const position = (locator: typeof rootBox) => locator.evaluate((el: HTMLElement) => el.style.position);
    await expect.poll(() => position(tileBox)).toBe('absolute');
    await expect.poll(() => position(rootBox)).toBe('absolute');
    await page.locator('.jzsa-album').evaluate((host) => host.classList.add('jzsa-is-fullscreen'));
    await expect.poll(() => position(rootBox)).toBe('absolute');
    await expect.poll(() => position(tileBox)).toBe('');
    await page.locator('.jzsa-album').evaluate((host) => host.classList.remove('jzsa-is-fullscreen'));
    await expect.poll(() => position(rootBox)).toBe('absolute');
    await expect.poll(() => position(tileBox)).toBe('absolute');
    await page.evaluate(() => { (window as any).viewerController.dispose(); (window as any).tileController.dispose(); });
});

test('corner-aligned information keeps its side and starts at the edge inset when no button is on that side', async ({ page }) => {
    // Chromium 158 serializes align-self: flex-start as "flow-start".
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:400px; height:300px }
        .swiper-button-fullscreen { position:absolute; top:10px; left:178px; width:44px; height:44px; margin:0 }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; flex-direction:column }
        .jzsa-info-box { font:16px sans-serif; white-space:nowrap; max-width:300px; overflow:hidden }
        .jzsa-info-top { align-self:flex-start; margin-left:30px }
        .jzsa-info-top-secondary { align-self:flex-end; margin-right:30px }
    </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-fullscreen"></button>
        <div class="jzsa-info-stack-top">
            <div class="jzsa-info-box jzsa-info-top" data-jzsa-layout-role="info.top.primary">Left aligned text that is long</div>
            <div class="jzsa-info-box jzsa-info-top-secondary" data-jzsa-layout-role="info.top.secondary">Right aligned</div>
        </div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const result = await page.locator('.jzsa-album').evaluate((host) => {
        const w = window as any;
        const plan = w.JZSALayoutInlineAdapter.plan(host, w.JZSALayoutEngine);
        const restore = w.JZSALayoutInlineAdapter.apply(host, plan);
        const left = host.querySelector('.jzsa-info-top')!.getBoundingClientRect();
        const right = host.querySelector('.jzsa-info-top-secondary')!.getBoundingClientRect();
        const action = host.querySelector('button')!.getBoundingClientRect();
        const out = { applied: !!restore, leftX: left.x, leftRight: left.right, rightRight: right.right, actionX: action.x };
        if (restore) restore();
        return out;
    });
    expect(result.applied).toBe(true);
    // No button is on the left of the row, so the left text starts at the 10px edge inset;
    // the centered button counts as the right side, so the right text keeps its 30px inset.
    expect(result.leftX).toBeCloseTo(10, 0);
    expect(result.leftRight).toBeLessThanOrEqual(result.actionX - 6 + 0.5);
    expect(result.rightRight).toBeCloseTo(370, 0);
});

test('left or right aligned top text keeps the width of the top box, only its lines are aligned', async ({ page }) => {
    await page.setContent(`<div class="jzsa-album swiper" data-jzsa-controls-style="classic" data-info-top-text-align="left"
            data-info-top-secondary-text-align="right" style="position:relative; width:384px; height:300px">
        <div class="jzsa-info-stack jzsa-info-stack-top">
            <div class="jzsa-info-box jzsa-info-top">This text is left-aligned. This text is left-aligned.</div>
            <div class="jzsa-info-box jzsa-info-top-secondary">This text is right-aligned. This text is right-aligned.</div>
        </div>
    </div>`);
    await page.addStyleTag({ path: resolve(process.cwd(), 'assets/css/swiper-style.css') });
    for (const name of ['.jzsa-info-top', '.jzsa-info-top-secondary']) {
        const box = await page.locator(name).evaluate((element) => {
            const own = element.getBoundingClientRect();
            const album = element.closest('.jzsa-album')!.getBoundingClientRect();
            return { width: own.width, fromCenter: Math.abs((own.left + own.right) / 2 - (album.left + album.right) / 2) };
        });
        expect(box.width, name).toBeGreaterThan(250); // Not squeezed into a third beside the corner.
        expect(box.fromCenter, name).toBeLessThan(1);
    }
});

for (const [height, narrowed] of [[300, false], [230, true]] as const) {
    test(`a wrapped second top line ${narrowed ? 'beside the arrows stays narrow and leaves the bottom text alone' : 'moves down below a button to get the full width'}`, async ({ page }) => {
        await page.setContent(`<style>
            body { margin:0 }
            .jzsa-album { position:relative; width:384px; height:${height}px }
            .swiper-button-prev, .swiper-button-next, .swiper-button-fullscreen { position:absolute; width:44px; height:44px; margin:0; padding:0 }
            .swiper-button-prev { left:10px; top:calc(50% - 22px) } .swiper-button-next { right:10px; top:calc(50% - 22px) }
            .swiper-button-fullscreen { right:0; top:0 }
            .jzsa-info-stack-top { position:absolute; left:0; right:0; top:9px; display:flex; flex-direction:column; align-items:center; gap:4px }
            .jzsa-info-stack-bottom { position:absolute; left:0; right:0; bottom:9px; display:flex; flex-direction:column; align-items:center }
            .jzsa-info-box { box-sizing:border-box; font:14px/21px monospace; padding:4px 12px; max-width:360px }
        </style><div class="jzsa-album" data-mode="slider" data-jzsa-controls-style="outline">
            <button class="swiper-button-prev"></button><button class="swiper-button-next"></button><button class="swiper-button-fullscreen"></button>
            <div class="jzsa-info-stack-top">
                <div class="jzsa-info-box jzsa-info-top" data-jzsa-layout-role="info.top.primary">Short</div>
                <div class="jzsa-info-box jzsa-info-top-secondary" data-jzsa-layout-role="info.top.secondary">${'words of the line '.repeat(4)}</div>
            </div>
            <div class="jzsa-info-stack-bottom">
                <div class="jzsa-info-box jzsa-info-bottom" data-jzsa-layout-role="info.bottom">${'words of the line '.repeat(4)}</div>
            </div>
        </div>`);
        for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
            await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
        }
        const result = await page.locator('.jzsa-album').evaluate((host) => {
            const w = window as any;
            const restore = w.JZSALayoutInlineAdapter.apply(host, w.JZSALayoutInlineAdapter.plan(host, w.JZSALayoutEngine));
            const album = host.getBoundingClientRect();
            const box = (name: string) => {
                const r = host.querySelector(name)!.getBoundingClientRect();
                return { width: r.width, top: r.top - album.top, below: album.bottom - r.bottom };
            };
            const out = { applied: !!restore, second: box('.jzsa-info-top-secondary'), bottom: box('.jzsa-info-bottom') };
            if (restore) restore();
            return out;
        });
        expect(result.applied).toBe(true);
        if (narrowed) {
            expect(result.second.width).toBeLessThan(320); // Between the arrows.
            expect(result.bottom.width).toBeGreaterThan(350);
        } else {
            expect(result.second.width).toBeGreaterThan(350);
            expect(result.second.top).toBeGreaterThanOrEqual(49.5); // 6 px below the button.
            expect(result.bottom.width).toBeGreaterThan(350);
        }
        expect(result.bottom.below).toBeGreaterThanOrEqual(4); // Never onto the edge.
    });
}

test('hovering one tile replans only that tile, not the whole visible gallery', async ({ page }) => {
    const tiles = Array.from({ length: 12 }, (_, index) => `<div class="jzsa-gallery-item" id="tile-${index}">
        <button class="jzsa-gallery-thumb-link-btn"></button><button class="jzsa-gallery-thumb-download-btn"></button></div>`).join('');
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { display:flex; flex-wrap:wrap; gap:4px; width:400px }
        .jzsa-gallery-item { position:relative; width:60px; height:60px; background:#888 }
        .jzsa-gallery-thumb-link-btn, .jzsa-gallery-thumb-download-btn { position:absolute; top:4px; width:44px; height:44px; margin:0 }
        .jzsa-gallery-thumb-link-btn { left:4px }
        .jzsa-gallery-thumb-download-btn { right:4px }
    </style><div class="jzsa-album" id="dense" data-mode="gallery" data-jzsa-controls-style="outline">${tiles}</div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    await page.evaluate(() => {
        const w = window as any;
        w.controller = w.JZSALayoutInlineAdapter.createTileController(document.querySelector('#dense'), w.JZSALayoutEngine, '.jzsa-gallery-item');
    });
    // Every tile is planned once it becomes visible.
    await expect.poll(() => page.locator('#tile-11 .jzsa-gallery-thumb-link-btn').evaluate((el: HTMLElement) => el.style.position)).toBe('absolute');
    const touched = await page.evaluate(() => new Promise<string[]>((done) => {
        const changed = new Set<string>();
        const observer = new MutationObserver((records) => records.forEach((record) => {
            const tile = (record.target as Element).closest('.jzsa-gallery-item');
            if (tile) changed.add(tile.id);
        }));
        observer.observe(document.querySelector('#dense')!, { attributes: true, subtree: true, attributeFilter: ['style'] });
        document.querySelector('#tile-5 button')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        requestAnimationFrame(() => requestAnimationFrame(() => { observer.disconnect(); done(Array.from(changed)); }));
    }));
    expect(touched).toEqual(['tile-5']);
    await page.evaluate(() => (window as any).controller.dispose());
});

test('information does not jump when the album finishes loading and its controls appear', async ({ page }) => {
    await page.setContent(`<style>
        body { margin:0 }
        .jzsa-album { position:relative; width:400px; height:300px }
        .swiper-button-fullscreen { position:absolute; top:10px; right:10px; width:44px; height:44px; margin:0 }
        .jzsa-album.jzsa-loader-pending .swiper-button-fullscreen { visibility:hidden }
        .jzsa-info-stack-top { position:absolute; left:0; right:0; top:10px; display:flex; flex-direction:column }
        .jzsa-info-box { align-self:center; font:16px sans-serif; white-space:nowrap }
    </style><div class="jzsa-album jzsa-loader-pending" data-mode="slider" data-jzsa-controls-style="outline">
        <button class="swiper-button-fullscreen"></button>
        <div class="jzsa-info-stack-top"><div class="jzsa-info-box" data-jzsa-layout-role="info.top.primary">A long caption that has to stay clear of the corner control</div></div>
    </div>`);
    for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
        await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
    }
    const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const box = () => page.locator('.jzsa-info-box').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), width: Math.round(r.width) };
    });
    await page.evaluate(() => {
        const w = window as any;
        w.controller = w.JZSALayoutInlineAdapter.createController(document.querySelector('.jzsa-album'), w.JZSALayoutEngine, true);
    });
    await frames();
    const loading = await box();
    await page.evaluate(() => document.querySelector('.jzsa-album')!.classList.remove('jzsa-loader-pending'));
    await frames();
    const loaded = await box();
    expect(loaded.x + loaded.width).toBeLessThanOrEqual(400 - 10 - 44 - 6 + 1);
    expect(loading).toEqual(loaded);
    await page.evaluate(() => (window as any).controller.dispose());
});

for (const [width, height] of [[280, 200], [240, 180], [320, 220]]) {
    test(`long wrapped texts never take the arrows or fullscreen away at ${width}x${height} @cross-browser`, async ({ page }) => {
        const long = 'This text is left-aligned. This text is left-aligned. This text is left-aligned.';
        await page.setContent(`<style>
            body { margin:0; font-family:sans-serif }
            .jzsa-album { position:relative; width:${width}px; height:${height}px; overflow:hidden }
            button { position:absolute; width:44px; height:44px; margin:0; padding:0; border:0 }
            .swiper-button-prev { left:10px; top:${height / 2 - 22}px } .swiper-button-next { right:10px; top:${height / 2 - 22}px }
            .swiper-button-fullscreen { right:10px; top:10px }
            .jzsa-info-stack-top { position:absolute; top:10px; left:10px; right:10px; display:flex; flex-direction:column; gap:6px }
            .jzsa-info-box { font-size:14px; line-height:20px; padding:4px 12px; white-space:normal }
            .left { align-self:flex-start; text-align:left }
            .bottom { position:absolute; left:10px; bottom:10px }
        </style><div class="jzsa-album" id="arrows-album" data-mode="slider" data-jzsa-controls-style="outline">
            <button class="swiper-button-prev" aria-label="Previous"></button>
            <button class="swiper-button-next" aria-label="Next"></button>
            <button class="swiper-button-fullscreen" aria-label="Fullscreen"></button>
            <div class="jzsa-info-stack-top">
                <div class="jzsa-info-box" style="align-self:center" data-jzsa-layout-role="info.top.primary">This text is centered.</div>
                <div class="jzsa-info-box left" data-jzsa-layout-role="info.top.secondary">${long}</div>
            </div>
            <div class="jzsa-info-box bottom" data-jzsa-layout-role="info.pagination">${long}</div>
        </div><div id="jzsa-layout-warning-arrows-album" hidden></div>`);
        for (const file of ['geometry.js', 'layout-engine.js', 'inline-adapter.js']) {
            await page.addScriptTag({ path: resolve(process.cwd(), 'assets/js/layout', file) });
        }
        const result = await page.locator('#arrows-album').evaluate((host) => {
            const w = window as any;
            const plan = w.JZSALayoutInlineAdapter.plan(host, w.JZSALayoutEngine);
            w.JZSALayoutInlineAdapter.apply(host, plan);
            const shown = (selector: string) => Array.from(host.querySelectorAll(selector))
                .filter((element) => getComputedStyle(element).display !== 'none').length;
            return { buttons: shown('button'), texts: shown('.jzsa-info-box') };
        });
        expect(result.buttons).toBe(3);
        expect(result.texts).toBeGreaterThan(0);
        // The bottom line stays at the bottom edge.
        const bottom = (await page.locator('.bottom').boundingBox())!;
        expect(bottom.y + bottom.height).toBeGreaterThan(height - 16);
        // A bottom line that does not fit ends with "...", never a silent cut.
        const cut = await page.locator('.bottom').evaluate((element) => {
            const style = getComputedStyle(element);
            return { overflows: element.scrollHeight > element.clientHeight + 1,
                ellipsis: style.whiteSpace === 'nowrap' && style.textOverflow === 'ellipsis' };
        });
        expect(!cut.overflows || cut.ellipsis).toBe(true);
    });
}
