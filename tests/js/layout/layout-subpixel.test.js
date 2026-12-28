/**
 * Browsers report fractional boxes at any page zoom or display scale other than
 * 100 %. A control that sits exactly on an edge can then stick out by a few
 * millionths of a pixel, which must never count as "does not fit".
 */
import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeLayout, computeProgressiveLayout, classifySurface } = require('../../../assets/js/layout/layout-engine.js');
const geometry = require('../../../assets/js/layout/geometry.js');
const captured = require('./fixtures/classic-arrows-zoom-110.json');

const NOISE = 0.000004;
const ZOOMS = [0.67, 0.8, 0.9, 1.1, 1.25, 1.33, 1.5, 1.75, 2, 2.2, 2.5, 3];

// Chrome lays out in whole units of 1/64 device pixel and reports 32 bit floats in
// CSS pixels. Positions are added in units, then converted, as the browser does.
const units = (value, zoom) => Math.round(value * zoom * 64);
const css = (count, zoom) => Math.fround(count / 64 / zoom);
const snap = (value, zoom) => css(units(value, zoom), zoom);

const known = (width, height) => ({ state: 'known', width, height });
const arrow = (id, x, y, size, order) => ({ id, kind: 'control', role: 'arrow', priority: 90, anchor: 'left',
    preferredX: x, y, order, minWidth: size, wrap: false, lockX: true, group: 'arrows', allowVerticalShift: true,
    measurement: known(size, size) });
const button = (id, x, y, width, height, order) => ({ id, kind: 'control', role: 'button', priority: 100,
    anchor: 'left', preferredX: x, y, order, minWidth: width, wrap: false, fixed: true, allowVerticalShift: true,
    measurement: known(width, height) });

/** A Classic surface: arrows on both edges, buttons in all four corners. */
function classicSurface(zoom, originX, originY, width, height) {
    const u = (value) => units(value, zoom);
    const px = (count) => css(count, zoom);
    const left = u(originX), top = u(originY);
    const stage = { x: px(left), y: px(top), width: px(u(width)), height: px(u(height)) };
    const size = px(u(44)), narrow = px(u(38));
    const right = (w) => px(left + u(width) - u(w));
    const bottom = px(top + u(height) - u(44));
    const middle = px(top + Math.round((u(height) - u(44)) / 2));
    return { stage, gap: 6, obstacles: [], controlsStyle: 'classic', items: [
        button('top-left', stage.x, stage.y, narrow, size, 1),
        button('top-right', right(38), stage.y, narrow, size, 2),
        button('bottom-left', stage.x, bottom, narrow, size, 3),
        button('bottom-right', right(38), bottom, narrow, size, 4),
        arrow('previous', stage.x, middle, size, 5),
        arrow('next', right(44), middle, size, 5.001),
    ] };
}

const origins = [[0, 0], [227.7983, 989.7585], [8, 32], [13.37, 250.11], [640.5, 1200.25], [1023.99, 0.01]];
const sizes = [[360, 240], [276, 210], [800, 600], [1200, 675], [333.33, 222.22]];

describe('page captured at 110 % zoom', () => {
    test('the right arrow ends a few millionths past the photo', () => {
        const next = captured.items.find((item) => item.id === 'action-1');
        const overshoot = next.preferredX + next.measurement.width - (captured.stage.x + captured.stage.width);
        expect(overshoot).toBeGreaterThan(0);
        expect(overshoot).toBeLessThan(0.00001);
    });

    test('keeps both arrows and everything else', () => {
        const result = computeProgressiveLayout(captured);
        expect(result.status).toBe('ok');
        expect(result.hidden).toEqual([]);
        expect(result.placements.map((placement) => placement.id)).toEqual(expect.arrayContaining(['action-0', 'action-1']));
    });
});

describe.each(ZOOMS)('Classic controls on the edges at zoom %s', (zoom) => {
    test.each(sizes)('hides nothing on a %s x %s surface at any position', (width, height) => {
        for (const [x, y] of origins) {
            const result = computeProgressiveLayout(classicSurface(zoom, x, y, width, height));
            expect({ x, y, status: result.status, hidden: result.hidden })
                .toEqual({ x, y, status: 'ok', hidden: [] });
        }
    });
});

describe('rounding noise on each edge', () => {
    const stage = { x: 100, y: 200, width: 360, height: 240 };
    const place = (item, obstacles = []) => computeLayout({ stage, gap: 6, obstacles, items: [item] }).status;

    test.each([
        ['right', 416 + NOISE, 298],
        ['left', 100 - NOISE, 298],
        ['top', 100, 200 - NOISE],
        ['bottom', 100, 396 + NOISE],
    ])('an arrow past the %s edge by noise still fits', (edge, x, y) => {
        expect(place(arrow('a', x, y, 44, 1))).toBe('ok');
    });

    test.each([
        ['right', 417, 298],
        ['left', 99, 298],
        ['bottom', 100, 397],
    ])('an arrow past the %s edge by a whole pixel does not fit', (edge, x, y) => {
        expect(place(arrow('a', x, y, 44, 1))).toBe('unfit');
    });

    test('a button past the bottom edge by noise still fits', () => {
        expect(place(button('b', 100, 396 + NOISE, 38, 44, 1))).toBe('ok');
    });

    test('text whose free space is short of its minimum by noise still fits', () => {
        const text = { id: 't', kind: 'info', priority: 1, anchor: 'left', y: 210, order: 1, minWidth: 360, wrap: false,
            measurement: known(360, 20) };
        expect(computeLayout({ stage: { ...stage, width: 360 - NOISE }, gap: 6, obstacles: [], items: [text] }).status)
            .toBe('ok');
    });

    test('an arrow exactly its gap below a button still fits', () => {
        const above = { x: 100, y: 200, width: 44, height: 44 };
        const result = computeLayout({ stage, gap: 6, obstacles: [above], items: [arrow('a', 100, 250 - NOISE, 44, 1)] });
        expect(result.placements[0].rect.y).toBeCloseTo(250, 3);
    });

    test('neighbours that touch by noise do not count as overlapping', () => {
        const a = { x: 0, y: 0, width: 44, height: 44 };
        expect(geometry.intersects(a, { x: 44 - NOISE, y: 0, width: 44, height: 44 })).toBe(false);
        expect(geometry.intersects(a, { x: 0, y: 44 - NOISE, width: 44, height: 44 })).toBe(false);
        expect(geometry.intersects(a, { x: 43, y: 0, width: 44, height: 44 })).toBe(true);
    });
});

describe('a surface exactly on a size limit', () => {
    const limits = { classic: [48, 80, 120, 200], outline: [24, 40, 80, 120, 200] };

    test.each(Object.entries(limits))('%s controls keep their profile at every zoom', (style, sides) => {
        for (const side of sides) {
            const expected = classifySurface({ x: 0, y: 0, width: side, height: side }, style);
            for (const zoom of ZOOMS) {
                for (const reported of [snap(side, zoom), side - NOISE, side + NOISE]) {
                    const actual = classifySurface({ x: 0, y: 0, width: reported, height: reported }, style);
                    expect([zoom, side, actual.profile, actual.maxControls])
                        .toEqual([zoom, side, expected.profile, expected.maxControls]);
                }
            }
        }
    });
});

/**
 * Rule: the layout is the same at every browser zoom. Whole pixel scenes are full
 * of exact fits (on an edge, touching, one gap apart), so each of them is solved
 * again from the boxes a browser would report and compared with the 100 % plan.
 */
describe('rule: the browser zoom never changes the layout', () => {
    function scenes() {
        let seed = 110125;
        const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
        const pick = (values) => values[Math.floor(random() * values.length)];
        return Array.from({ length: 120 }, (_, index) => ({
            style: pick(['classic', 'outline', 'soft', 'circular']),
            origin: [Math.floor(random() * 900), Math.floor(random() * 1500)],
            width: pick([80, 120, 200, 276, 360, 600, 1200]),
            height: pick([80, 120, 200, 240, 400, 675]),
            inset: index % 2 ? 10 : 0,
            textWidth: pick([60, 140, 200, 360, 700]),
        }));
    }

    function solve(scene, zoom) {
        const { origin: [left, top], width, height, inset } = scene;
        const u = (value) => units(value, zoom);
        const x = (...offsets) => css(offsets.reduce((sum, offset) => sum + u(offset), u(left)), zoom);
        const y = (...offsets) => css(offsets.reduce((sum, offset) => sum + u(offset), u(top)), zoom);
        const size = snap(44, zoom);
        const stage = { x: x(0), y: y(0), width: snap(width, zoom), height: snap(height, zoom) };
        const middle = y(height / 2, -22);
        return computeProgressiveLayout({ stage, gap: 6, controlsStyle: scene.style,
            obstacles: [{ x: x(width / 2, -30), y: y(height, -44), width: snap(60, zoom), height: size }],
            items: [
                button('open', x(inset), y(inset), size, size, 1),
                button('close', x(width, -44, -inset), y(inset), size, size, 2),
                arrow('previous', x(inset), middle, size, 5),
                arrow('next', x(width, -44, -inset), middle, size, 5.001),
                { id: 'title', kind: 'info', priority: 10, anchor: 'center', flexCenter: true, y: y(10), order: 10,
                    minWidth: snap(30, zoom), wrap: false, ellipsisFirst: true, ellipsisHeight: snap(24, zoom),
                    allowVerticalShift: true,
                    measurement: known(snap(scene.textWidth, zoom), snap(24, zoom)) },
            ] });
    }

    // Positions relative to the surface, rounded to a tenth of a pixel.
    const picture = (scene, zoom) => {
        const result = solve(scene, zoom);
        const from = [snap(scene.origin[0], zoom), snap(scene.origin[1], zoom)];
        const tenth = (value) => Math.round(value * 10) / 10 || 0;
        return { status: result.status, hidden: result.hidden,
            cuts: result.placements.map(({ id, overflow, wrap }) => [id, overflow, wrap]),
            boxes: result.placements.map(({ id, rect }) =>
                [id, tenth(rect.x - from[0]), tenth(rect.y - from[1]), tenth(rect.width), tenth(rect.height)]) };
    };

    test.each(ZOOMS)('plans 120 scenes at zoom %s exactly as at 100 %%', (zoom) => {
        for (const scene of scenes()) {
            const expected = picture(scene, 1);
            const actual = picture(scene, zoom);
            expect({ scene, status: actual.status, hidden: actual.hidden, cuts: actual.cuts })
                .toEqual({ scene, status: expected.status, hidden: expected.hidden, cuts: expected.cuts });
            actual.boxes.forEach((box, index) => {
                expect(box[0]).toBe(expected.boxes[index][0]);
                box.slice(1).forEach((value, axis) => {
                    expect(Math.abs(value - expected.boxes[index][axis + 1])).toBeLessThanOrEqual(0.2);
                });
            });
        }
    });
});
