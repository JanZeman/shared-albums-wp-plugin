import { expect, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'child_process';

/**
 * The layout rules agreed with the owner, checked on real rendered surfaces
 * (a slider, a carousel slide, a gallery tile or an open viewer).
 *
 * Each rule has a short id so a failure says which rule broke:
 * - INSIDE: every control, text box and mosaic over the photo lies inside its surface.
 * - OVERLAP: no two controls or text boxes overlap.
 * - ROW: a top button stays in the top half, a bottom button in the bottom half.
 * - ARROWS-LEVEL: both arrows sit at the same height.
 * - ARROWS-GAP: an arrow keeps at least 6 px from a button above or below it.
 * - CENTER: centered text is centered, except in the row of the top buttons.
 * - ONE-LINE: text is one line high when its one line fits its box.
 * - HIDDEN-WITH-ROOM (video tests): text the layout hid must not leave a free spot of its size.
 *   Bottom text under a video's control bar is the exception: it is hidden while the bar is
 *   shown, never moved up over the picture.
 * - MIN-WIDTH: visible text is at least about three characters wide.
 * - COMPACT: the open and download buttons stay side by side as the
 *   authored CSS places them (Classic glyphs at most 46 px apart center to
 *   center, other styles at most 20 px between the buttons).
 * - ARROWS-PAIR: the layout shows both arrows or neither.
 * - ESSENTIAL: on every surface that is large enough for one control, the layout keeps the
 *   button that opens a viewer, and inside a viewer a visible way out (the close button, or
 *   the fullscreen button of a viewer without one). A small video tile is the exception:
 *   its play button may leave no room for another button.
 * - EMPTIED: a surface of at least 200x200 px never loses all its buttons and text.
 * - ZOOM: the layout is the same at every browser zoom and display scale: the same items
 *   are shown, in the same places. Differences under 0.01 px (EPSILON in geometry.js) never
 *   decide anything. Checked by tests/js/layout/layout-subpixel.test.js, not by this file.
 * - EDGE: left or right aligned text with no button on its side of the row
 *   starts at most 10 px from that edge.
 */

export interface LayoutViolation {
    rule: string;
    detail: string;
}

/** Controls and text that belong to a surface. Mosaic thumbnails are not part of it. */
const ITEM_SELECTOR = [
    ':scope > .swiper-button-prev',
    ':scope > .swiper-button-next',
    ':scope > .swiper-button-fullscreen',
    ':scope > .swiper-button-lightbox',
    ':scope > .swiper-button-external-link',
    ':scope > .swiper-button-download',
    ':scope > .swiper-button-play-pause',
    ':scope > .swiper-pagination',
    ':scope > .jzsa-activity-container',
    ':scope > .jzsa-lightbox-close',
    ':scope > .swiper-slideshow-progress',
    ':scope > .jzsa-info-stack > .jzsa-info-box',
    ':scope > .jzsa-gallery-thumb-fs-btn',
    ':scope > .jzsa-gallery-thumb-link-btn',
    ':scope > .jzsa-gallery-thumb-download-btn',
    // The controls of a video that is shown in the active slide.
    '.swiper-slide-active .plyr__controls',
    '.swiper-slide-active .plyr__control--overlaid',
    '.jzsa-gallery-item-video .plyr__controls',
    '.jzsa-gallery-item-video .plyr__control--overlaid',
].join(', ');

/** Check every layout rule on one surface; returns the broken rules. */
export async function layoutViolations(surface: Locator, options: { viewer?: boolean; hiddenNeedsNoRoom?: boolean } = {}): Promise<LayoutViolation[]> {
    return surface.evaluate((root, { selector, viewer, hiddenNeedsNoRoom }) => {
        const violations: { rule: string; detail: string }[] = [];
        const rootRect = root.getBoundingClientRect();
        if (rootRect.width < 1 || rootRect.height < 1) return violations;
        const TOP = ['swiper-button-fullscreen', 'swiper-button-lightbox', 'swiper-button-external-link',
            'swiper-button-download', 'jzsa-lightbox-close', 'jzsa-gallery-thumb-fs-btn',
            'jzsa-gallery-thumb-link-btn', 'jzsa-gallery-thumb-download-btn'];
        const BOTTOM = ['swiper-button-play-pause'];
        const ARROWS = ['swiper-button-prev', 'swiper-button-next'];

        type Item = { el: HTMLElement; name: string; r: DOMRect; text: boolean; button: boolean };
        const items: Item[] = [];
        root.querySelectorAll(selector).forEach((node) => {
            const el = node as HTMLElement;
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return;
            // Controls that only appear on hover still count. The counter and play button
            // that fade out while a video plays are gone, not merely waiting for the pointer.
            if (parseFloat(style.opacity) < 0.05 && (el.classList.contains('plyr__control--overlaid') ||
                (root.classList.contains('jzsa-video-playing') &&
                    (el.classList.contains('swiper-pagination') || el.classList.contains('swiper-button-play-pause'))))) return;
            const r = el.getBoundingClientRect();
            if (r.width < 0.5 || r.height < 0.5) return;
            const cls = Array.from(el.classList);
            const text = el.classList.contains('jzsa-info-box') || el.classList.contains('swiper-pagination');
            const name = (cls.find((c) => /^(plyr__control|swiper-button-|jzsa-info-(top|bottom)|jzsa-lightbox-close|jzsa-gallery-thumb|swiper-pagination$|swiper-slideshow-progress$|jzsa-activity)/.test(c)) ?? cls[0] ?? el.tagName)
                .replace(/^swiper-button-/, '');
            const video = el.classList.contains('plyr__controls') || el.classList.contains('plyr__control--overlaid');
            const button = !text && !video && !el.classList.contains('swiper-slideshow-progress') && !el.classList.contains('jzsa-activity-container');
            items.push({ el, name, r, text, button });
        });
        const fmt = (r: DOMRect) => `${Math.round(r.left - rootRect.left)},${Math.round(r.top - rootRect.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
        const has = (item: Item, list: string[]) => list.some((c) => item.el.classList.contains(c));

        for (const item of items) {
            const r = item.r;
            if (r.left < rootRect.left - 1 || r.top < rootRect.top - 1 || r.right > rootRect.right + 1 || r.bottom > rootRect.bottom + 1) {
                violations.push({ rule: 'INSIDE', detail: `${item.name} at ${fmt(r)} leaves ${Math.round(rootRect.width)}x${Math.round(rootRect.height)}` });
            }
        }
        // A mosaic drawn over the photo must stay inside the surface too.
        root.querySelectorAll(':scope > .jzsa-mosaic').forEach((node) => {
            const style = getComputedStyle(node);
            const r = node.getBoundingClientRect();
            if (style.display === 'none' || style.visibility === 'hidden' || r.width < 0.5 || r.height < 0.5) return;
            if (r.left < rootRect.left - 1 || r.top < rootRect.top - 1 || r.right > rootRect.right + 1 || r.bottom > rootRect.bottom + 1) {
                violations.push({ rule: 'INSIDE', detail: `mosaic at ${fmt(r)} leaves ${Math.round(rootRect.width)}x${Math.round(rootRect.height)}` });
            }
        });
        // A Classic play button is an invisible hit area around a small glyph, and the
        // stylesheet puts the counter pill under the glyph, inside that area. The two
        // are compared by what the visitor sees.
        const classic = (root.closest('[data-jzsa-controls-style]')?.getAttribute('data-jzsa-controls-style') ?? 'classic') === 'classic';
        const seen = (item: Item, other: Item): DOMRect => {
            if (!classic || !item.el.classList.contains('swiper-button-play-pause') ||
                !other.el.classList.contains('swiper-pagination')) return item.r;
            const glyph = parseFloat(getComputedStyle(item.el, '::after').height);
            if (!(glyph > 0 && glyph < item.r.height)) return item.r;
            return new DOMRect(item.r.left, item.r.top + (item.r.height - glyph) / 2, item.r.width, glyph);
        };
        for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
                const a = seen(items[i], items[j]), b = seen(items[j], items[i]);
                const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (w > 0.5 && h > 0.5 && w * h > 2) {
                    violations.push({ rule: 'OVERLAP', detail: `${items[i].name} ${fmt(a)} and ${items[j].name} ${fmt(b)} overlap ${Math.round(w)}x${Math.round(h)}` });
                }
            }
        }
        const middle = rootRect.top + rootRect.height / 2;
        for (const item of items) {
            const center = item.r.top + item.r.height / 2;
            if (has(item, TOP) && center > middle + 0.5) violations.push({ rule: 'ROW', detail: `top button ${item.name} at ${fmt(item.r)} is in the bottom half` });
            if (has(item, BOTTOM) && center < middle - 0.5) violations.push({ rule: 'ROW', detail: `bottom button ${item.name} at ${fmt(item.r)} is in the top half` });
        }
        // What the layout hid itself; other rules (hover, video playing, one photo) hide items too.
        const hiddenByLayout = Array.from(root.querySelectorAll(selector)).filter((node) => {
            const el = node as HTMLElement;
            return el.style.display === 'none' && el.style.getPropertyPriority('display') === 'important';
        }) as HTMLElement[];
        const arrowShown = items.some((item) => has(item, ARROWS));
        const focused = items.some((item) => has(item, ARROWS) && item.el === document.activeElement);
        if (arrowShown && !focused && hiddenByLayout.some((el) => ARROWS.some((c) => el.classList.contains(c)))) {
            violations.push({ rule: 'ARROWS-PAIR', detail: 'the layout hid only one of the two arrows' });
        }
        const isClassic = (root.closest('[data-jzsa-controls-style]')?.getAttribute('data-jzsa-controls-style') ?? 'classic') === 'classic';
        if (Math.min(rootRect.width, rootRect.height) >= (isClassic ? 48 : 24)) {
            const WAY_OUT = ['jzsa-lightbox-close'];
            const OPENS = ['swiper-button-lightbox', 'swiper-button-fullscreen', 'jzsa-gallery-thumb-fs-btn'];
            const lost = (list: string[]) => hiddenByLayout.some((el) => list.some((c) => el.classList.contains(c))) &&
                !items.some((item) => has(item, list));
            const wayOutShown = items.some((item) => has(item, WAY_OUT));
            if (lost(WAY_OUT)) violations.push({ rule: 'ESSENTIAL', detail: 'the layout hid the way out of the viewer' });
            // One 24 px control with the 10 px edge inset needs 34 px beside, above or below the play button.
            const play = root.querySelector('.plyr__control--overlaid')?.getBoundingClientRect();
            const playFillsSurface = Boolean(play && play.width) && Math.max(
                play!.left - rootRect.left, rootRect.right - play!.right,
                play!.top - rootRect.top, rootRect.bottom - play!.bottom,
            ) < 34;
            if (lost(OPENS) && !wayOutShown && !playFillsSurface) violations.push({ rule: 'ESSENTIAL', detail: 'the layout hid the button that opens or leaves the viewer' });
        }
        if (rootRect.width >= 200 && rootRect.height >= 200 && hiddenByLayout.length &&
            !items.some((item) => item.button || item.text)) {
            violations.push({ rule: 'EMPTIED', detail: `all ${hiddenByLayout.length} buttons and texts were hidden` });
        }
        const arrows = items.filter((item) => has(item, ARROWS));
        if (arrows.length === 2) {
            const [a, b] = arrows.map((item) => item.r.top + item.r.height / 2);
            if (Math.abs(a - b) > 1) violations.push({ rule: 'ARROWS-LEVEL', detail: `arrow centers differ by ${Math.round(Math.abs(a - b))} px` });
        }
        for (const arrow of arrows) {
            for (const other of items.filter((item) => item.button && !has(item, ARROWS))) {
                const w = Math.min(arrow.r.right, other.r.right) - Math.max(arrow.r.left, other.r.left);
                if (w <= 0) continue;
                const gap = Math.max(other.r.top - arrow.r.bottom, arrow.r.top - other.r.bottom);
                if (gap >= 0 && gap < 5.5) violations.push({ rule: 'ARROWS-GAP', detail: `${arrow.name} is ${gap.toFixed(1)} px from ${other.name}` });
            }
        }
        // The open and download buttons sit side by side in the top-left corner.
        const PAIR = ['swiper-button-external-link', 'swiper-button-download', 'jzsa-gallery-thumb-link-btn', 'jzsa-gallery-thumb-download-btn'];
        const pair = items.filter((item) => has(item, PAIR)).sort((a, b) => a.r.left - b.r.left);
        if (pair.length === 2 && pair[0].r.top < pair[1].r.bottom && pair[1].r.top < pair[0].r.bottom) {
            const [a, b] = pair;
            // Classic buttons are hit areas around small glyphs, so compare their centers.
            const distance = isClassic ? (b.r.left + b.r.width / 2) - (a.r.left + a.r.width / 2) : b.r.left - a.r.right;
            const limit = isClassic ? 46 : 20;
            if (distance > limit) violations.push({ rule: 'COMPACT', detail: `${a.name} and ${b.name} are ${Math.round(distance)} px apart (limit ${limit})` });
        }
        for (const item of items.filter((entry) => entry.el.classList.contains('jzsa-info-box'))) {
            const align = getComputedStyle(item.el).textAlign;
            // A button within the 6 px gap above or below still blocks that side.
            const rowButtons = items.filter((other) => other.button && other.r.top < item.r.bottom + 6 && item.r.top - 6 < other.r.bottom);
            // Open question for the owner: in the viewer, left and right aligned
            // text is centered (also without the layout engine), so EDGE is
            // checked only inline for now.
            if (viewer) continue;
            if (align === 'left' || align === 'start') {
                const blocked = rowButtons.some((other) => other.r.right <= item.r.left + 1);
                const inset = item.r.left - rootRect.left;
                if (!blocked && inset > 10.5) violations.push({ rule: 'EDGE', detail: `left text ${item.name} starts ${Math.round(inset)} px from the edge` });
            }
            if (align === 'right' || align === 'end') {
                const blocked = rowButtons.some((other) => other.r.left >= item.r.right - 1);
                const inset = rootRect.right - item.r.right;
                if (!blocked && inset > 10.5) violations.push({ rule: 'EDGE', detail: `right text ${item.name} ends ${Math.round(inset)} px from the edge` });
            }
        }
        for (const item of items.filter((entry) => entry.el.classList.contains('jzsa-info-box'))) {
            const style = getComputedStyle(item.el);
            const fontSize = parseFloat(style.fontSize) || 12;
            // Centered text may leave the center only in the row of the top buttons.
            const shareRow = items.some((other) => has(other, TOP) &&
                other.r.top < item.r.bottom && item.r.top < other.r.bottom);
            if (style.textAlign === 'center' && !shareRow) {
                const offset = (item.r.left + item.r.width / 2) - (rootRect.left + rootRect.width / 2);
                if (Math.abs(offset) > 1.5) violations.push({ rule: 'CENTER', detail: `${item.name} is ${Math.round(offset)} px off center` });
            }
            const line = parseFloat(style.lineHeight) || fontSize * 1.25;
            const content = item.el.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
            if (content > line * 1.5) {
                if (style.whiteSpace === 'nowrap') {
                    violations.push({ rule: 'ONE-LINE', detail: `${item.name} is ${Math.round(content)} px high for a ${Math.round(line)} px line` });
                } else {
                    // Wrapped text whose one-line width fits its own box was measured wrongly.
                    const clone = item.el.cloneNode(true) as HTMLElement;
                    for (const [name, value] of Object.entries({ position: 'absolute', visibility: 'hidden', 'white-space': 'nowrap',
                        width: 'auto', 'min-width': '0', 'max-width': 'none', left: '0', top: '0', display: 'block' })) {
                        clone.style.setProperty(name, value, 'important');
                    }
                    item.el.parentElement!.appendChild(clone);
                    const natural = clone.getBoundingClientRect().width;
                    clone.remove();
                    if (natural <= item.r.width + 0.5) {
                        violations.push({ rule: 'ONE-LINE', detail: `${item.name} wraps although its ${Math.round(natural)} px line fits its ${Math.round(item.r.width)} px box` });
                    }
                }
            }
            if ((item.el.textContent || '').trim().length > 3 && item.r.width < fontSize * 2.5) {
                violations.push({ rule: 'MIN-WIDTH', detail: `${item.name} is only ${Math.round(item.r.width)} px wide` });
            }
        }
        // Small surfaces hide their least important items by size (progressive degradation), so only larger ones are held to this.
        if (hiddenNeedsNoRoom && rootRect.width >= 200 && rootRect.height >= 200) {
            // HIDDEN-WITH-ROOM: text the layout hid must not leave a free spot of
            // its size anywhere in the surface (hiding is for lack of room only).
            root.querySelectorAll('.jzsa-info-box, .swiper-pagination').forEach((node) => {
                const el = node as HTMLElement;
                if (el.style.display !== 'none' || el.style.getPropertyPriority('display') !== 'important') return;
                if (el.getAttribute('data-jzsa-under-video-bar') === 'true') return;
                const slide = el.closest('.swiper-slide');
                if (slide && slide !== root) return;
                const width = 60, height = 28;
                const cx = rootRect.left + rootRect.width / 2;
                for (let y = rootRect.top; y + height <= rootRect.bottom + 0.5; y += 4) {
                    const spot = { left: cx - width / 2, right: cx + width / 2, top: y, bottom: y + height };
                    if (spot.left < rootRect.left || spot.right > rootRect.right) break;
                    const blocked = items.some((other) => other.r.left < spot.right && spot.left < other.r.right &&
                        other.r.top < spot.bottom + 4 && spot.top < other.r.bottom + 4);
                    if (!blocked) {
                        violations.push({ rule: 'HIDDEN-WITH-ROOM', detail: `${(el.textContent || '').trim().slice(0, 20) || 'text'} was hidden although ${width}x${height} px is free at ${Math.round(y - rootRect.top)} px from the top` });
                        break;
                    }
                }
            });
        }
        return violations;
    }, { selector: ITEM_SELECTOR, viewer: !!options.viewer, hiddenNeedsNoRoom: !!options.hiddenNeedsNoRoom });
}

/** Wait until an album has loaded its first photo and its layout settled. */
export async function waitForAlbum(album: Locator): Promise<void> {
    await expect(album).not.toHaveClass(/jzsa-loader-pending/, { timeout: 20_000 });
    await album.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** Show the hover controls of a surface, as a visitor's pointer does. */
export async function reveal(page: Page, surface: Locator): Promise<void> {
    const box = await surface.boundingBox();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(150);
    await surface.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** Surfaces inside one album: the album itself, carousel slides or gallery tiles. */
export function surfacesOf(album: Locator): Locator {
    return album.locator(':scope.jzsa-album[data-mode="slider"], :scope.jzsa-album[data-mode="carousel"], ' +
        '.jzsa-gallery-item, :scope[data-mode="carousel"] .swiper-slide-visible');
}

/** Format violations for a failure message. */
export function describe(caseId: string, phase: string, violations: LayoutViolation[]): string[] {
    return violations.map((violation) => `${caseId} [${phase}] ${violation.rule}: ${violation.detail}`);
}

/**
 * Serve the plugin's JavaScript and CSS from an older Git revision instead of
 * the working tree. Used to prove that a rule catches a bug that was fixed
 * later: JZSA_LAYOUT_ASSETS_REV=<commit> runs the same tests on old assets.
 */
export async function useAssetsRevision(page: Page): Promise<void> {
    const revision = process.env.JZSA_LAYOUT_ASSETS_REV;
    if (!revision) return;
    await page.route(/\/janzeman-shared-albums-for-google-photos\/(assets\/[^?]+\.(?:js|css))/, async (route) => {
        const path = new URL(route.request().url()).pathname.replace(/^.*\/janzeman-shared-albums-for-google-photos\//, '');
        let body: string;
        try {
            body = execFileSync('git', ['show', `${revision}:${path}`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        } catch {
            await route.fulfill({ status: 404, body: '' });
            return;
        }
        await route.fulfill({ status: 200, body, contentType: path.endsWith('.css') ? 'text/css' : 'application/javascript' });
    });
}
