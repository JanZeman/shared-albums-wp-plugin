import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeLayout, computeProgressiveLayout } = require('../../../assets/js/layout/layout-engine.js');

// One test (or more) per placement rule agreed for the layout engine.
const stage = { x: 0, y: 0, width: 400, height: 300 };
const known = (width, height, extra = {}) => ({ state: 'known', width, height, ...extra });
const button = (id, x, y, size = 44, extra = {}) => ({ id, kind: 'control', priority: 80, anchor: x < 200 ? 'left' : 'right',
    preferredX: x, y, order: 0, minWidth: size, wrap: false, fixed: true, measurement: known(size, size), ...extra });
const arrow = (id, x, y, extra = {}) => ({ id, kind: 'control', priority: 90, anchor: x < 200 ? 'left' : 'right',
    preferredX: x, y, order: 0, minWidth: 44, wrap: false, lockX: true, group: 'arrows', allowVerticalShift: true,
    measurement: known(44, 44), ...extra });
const text = (id, width, extra = {}) => ({ id, kind: 'info', anchor: 'center', flexCenter: true, y: 10, order: 10,
    minWidth: 30, wrap: false, ellipsisFirst: true, ellipsisHeight: 24, allowVerticalShift: true,
    measurement: known(width, 24), ...extra });
const place = (result, id) => result.placements.find((placement) => placement.id === id);

describe('rule: a button never leaves its row', () => {
    test('a top button stays on top and on its side even when another row would have room', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 180, y: 0, width: 220, height: 60 }],
            items: [button('fullscreen', 346, 10)] });
        expect(result.status).toBe('unfit');
    });

    test('a button that cannot stay in its row is hidden instead of moved, text is kept', () => {
        const result = computeProgressiveLayout({ stage, gap: 6, controlsStyle: 'outline', degradationSteps: [],
            obstacles: [{ x: 180, y: 0, width: 220, height: 60 }],
            items: [button('fullscreen', 346, 10, 44, { priority: 100 }), text('title', 120)] });
        expect(result.status).toBe('ok');
        expect(result.hidden).toEqual(['fullscreen']);
        expect(place(result, 'title')).toBeDefined();
    });

    test('a crowded top row drops its least important button and keeps the others in place', () => {
        const small = { x: 0, y: 0, width: 110, height: 100 };
        const result = computeProgressiveLayout({ stage: small, gap: 6, controlsStyle: 'outline', degradationSteps: [],
            obstacles: [], items: [
                button('open', 4, 4, 32, { priority: 80, order: 0 }),
                button('download', 40, 4, 32, { priority: 60, order: 1 }),
                button('fullscreen', 74, 4, 32, { priority: 100, order: 2 }),
            ] });
        expect(result.hidden).toEqual(['download']);
        expect(place(result, 'open').rect).toMatchObject({ x: 4, y: 4 });
        expect(place(result, 'fullscreen').rect).toMatchObject({ x: 74, y: 4 });
    });

    test('buttons whose hit areas touch slide apart along their row, never to another row', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [], items: [
            button('open', 0, 0, 55, { order: 0 }), button('download', 44, 0, 55, { order: 1, anchor: 'left' })] });
        expect(result.status).toBe('ok');
        expect(place(result, 'download').rect.y).toBe(0);
        expect(place(result, 'download').rect.x).toBeGreaterThanOrEqual(61);
    });
});

describe('rule: both arrows share one height', () => {
    test('arrows stay at their authored height when nothing blocks them', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [], items: [arrow('prev', 10, 128, { order: 0 }), arrow('next', 346, 128, { order: 1 })] });
        expect(place(result, 'prev').rect).toMatchObject({ x: 10, y: 128 });
        expect(place(result, 'next').rect).toMatchObject({ x: 346, y: 128 });
    });

    test('when one arrow is blocked, both move down together and keep their side', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 340, y: 100, width: 60, height: 60 }],
            items: [arrow('prev', 10, 128, { order: 0 }), arrow('next', 346, 128, { order: 1 })] });
        expect(result.status).toBe('ok');
        const prev = place(result, 'prev').rect;
        const next = place(result, 'next').rect;
        expect(prev.y).toBe(next.y);
        expect(prev.y).toBeGreaterThan(128);
        expect(prev.x).toBe(10);
        expect(next.x).toBe(346);
    });

    test('arrows never move up', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 340, y: 140, width: 60, height: 160 }],
            items: [arrow('prev', 10, 128, { order: 0 }), arrow('next', 346, 128, { order: 1 })] });
        expect(result.status).toBe('unfit');
    });

    test('when the arrows cannot stay, both are hidden together', () => {
        const result = computeProgressiveLayout({ stage, gap: 6, controlsStyle: 'outline', degradationSteps: [],
            obstacles: [{ x: 340, y: 100, width: 60, height: 200 }],
            items: [arrow('prev', 10, 128, { order: 0 }), arrow('next', 346, 128, { order: 1 })] });
        expect(result.status).toBe('ok');
        expect(result.hidden.sort()).toEqual(['next', 'prev']);
    });
});

describe('rule: centered text uses the whole free part of its row', () => {
    const left = [{ x: 10, y: 10, width: 44, height: 44 }, { x: 60, y: 10, width: 44, height: 44 }];
    const right = [{ x: 346, y: 10, width: 44, height: 44 }];

    test('short text stays exactly centered', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [...left, ...right], items: [text('title', 120, { rowBand: { y: 10, height: 44 } })] });
        expect(place(result, 'title').rect.x).toBe(140);
        expect(place(result, 'title').overflow).toBe('none');
    });

    test('long text takes the space left of center too instead of being cut symmetrically', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [...left, ...right], items: [text('title', 220, { rowBand: { y: 10, height: 44 } })] });
        const rect = place(result, 'title').rect;
        expect(rect.width).toBe(220);
        expect(rect.x).toBeGreaterThanOrEqual(110);
        expect(rect.x + rect.width).toBeLessThanOrEqual(340);
        expect(place(result, 'title').overflow).toBe('none');
    });

    test('text longer than the whole free part ends with an ellipsis that fills it', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [...left, ...right], items: [text('title', 600, { rowBand: { y: 10, height: 44 } })] });
        expect(place(result, 'title').rect).toMatchObject({ x: 110, width: 230 });
        expect(place(result, 'title').overflow).toBe('ellipsis');
    });
});

describe('rule: text never touches the photo border', () => {
    test('a long line keeps the edge inset on the side without buttons', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 346, y: 10, width: 44, height: 44 }],
            items: [text('title', 600, { edgeInset: 10, rowBand: { y: 10, height: 44 } })] });
        expect(place(result, 'title').rect).toMatchObject({ x: 10, width: 330 });
    });
});

describe('rule: text beside the top buttons is vertically centered with them', () => {
    const buttons = [{ x: 10, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }];
    const band = { y: 10, height: 44 };

    test('one line sits in the middle of the button row', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [text('title', 120, { rowBand: band })] });
        expect(place(result, 'title').rect).toMatchObject({ y: 20, height: 24 });
    });

    test('two lines are top aligned and fill the height of the buttons', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [text('title', 200, {
            rowBand: band, wrap: true, ellipsisFirst: false, measurement: known(200, 40) })] });
        expect(place(result, 'title')).toMatchObject({ rect: { y: 10, height: 44 }, fill: true });
    });

    test('two lines a little taller than the buttons give up padding to match them', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [text('title', 200, {
            rowBand: band, wrap: true, ellipsisFirst: false, verticalPadding: 8, measurement: known(200, 50) })] });
        expect(place(result, 'title')).toMatchObject({ rect: { y: 10, height: 44 }, fill: true });
    });

    test('two lines taller than the buttons even without padding keep their height', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [text('title', 200, {
            rowBand: band, wrap: true, ellipsisFirst: false, verticalPadding: 8, measurement: known(200, 56) })] });
        expect(place(result, 'title').rect).toMatchObject({ y: 10, height: 56 });
    });

    test('three lines are top aligned and simply grow', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [text('title', 200, {
            rowBand: band, wrap: true, ellipsisFirst: false, measurement: known(200, 60) })] });
        expect(place(result, 'title').rect).toMatchObject({ y: 10, height: 60 });
        expect(place(result, 'title').fill).toBeUndefined();
    });
});

describe('rule: the first top line belongs in the row of the top buttons', () => {
    const buttons = [{ x: 10, y: 10, width: 44, height: 44 }, { x: 60, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }];

    test('it moves up into the button row when the CSS placed it below the buttons', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [
            text('title', 160, { y: 62, rowBand: { y: 10, height: 44 } })] });
        expect(place(result, 'title').rect).toMatchObject({ y: 20, width: 160 });
    });

    test('the next line follows directly below it instead of staying at its old place', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [
            text('title', 160, { order: 0, y: 62, rowBand: { y: 10, height: 44 } }),
            text('date', 120, { order: 1, y: 92, after: 'title', followAfter: true, fullWidthShift: 24 })] });
        expect(place(result, 'date').rect.y).toBeLessThan(92);
        expect(place(result, 'date').rect.y).toBeGreaterThanOrEqual(50);
    });
});

describe('rule: a following line moves down a little rather than being cut', () => {
    const buttons = [{ x: 10, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }];

    test('the second line clears the buttons by a few pixels and uses nearly the full width', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [
            text('title', 120, { order: 0, rowBand: { y: 10, height: 44 } }),
            text('date', 330, { order: 1, y: 48, after: 'title', fullWidthShift: 24 })] });
        const date = place(result, 'date');
        expect(date.overflow).toBe('none');
        expect(date.rect.width).toBe(330);
        expect(date.rect.y).toBe(60);
    });

    test('without the tolerance the second line would be cut beside the buttons', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: buttons, items: [
            text('title', 120, { order: 0, rowBand: { y: 10, height: 44 } }),
            text('date', 330, { order: 1, y: 48, after: 'title' })] });
        expect(place(result, 'date').overflow).toBe('ellipsis');
        expect(place(result, 'date').rect.y).toBe(50);
    });

    test('a short second line moves down a little rather than leave the center', () => {
        const row = [{ x: 10, y: 10, width: 44, height: 44 }, { x: 60, y: 10, width: 44, height: 44 },
            { x: 346, y: 10, width: 44, height: 44 }];
        const result = computeLayout({ stage, gap: 6, obstacles: row, items: [
            text('date', 200, { order: 1, y: 48, fullWidthShift: 24 })] });
        const date = place(result, 'date');
        expect(date.rect.x + date.rect.width / 2).toBe(200);
        expect(date.rect.y).toBe(60);
    });

    test('a line that would have to move further down stays and ends with an ellipsis', () => {
        const tall = [{ x: 10, y: 10, width: 44, height: 120 }, { x: 346, y: 10, width: 44, height: 120 }];
        const result = computeLayout({ stage, gap: 6, obstacles: tall, items: [
            text('date', 330, { order: 1, y: 48, fullWidthShift: 24 })] });
        expect(place(result, 'date').overflow).toBe('ellipsis');
        expect(place(result, 'date').rect.y).toBe(48);
    });
});

describe('rule: text the author lets wrap is shown whole', () => {
    test('a wrapping box asks for a measurement at the narrower width instead of an ellipsis', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 10, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }],
            items: [text('title', 500, { wrap: true, ellipsisFirst: false })] });
        expect(result).toMatchObject({ status: 'needs-measurement', unresolvedMeasurements: [{ id: 'title', width: 280 }] });
    });

    test('with the wrapped measurement the whole text is placed without an ellipsis', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 10, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }],
            items: [text('title', 500, { wrap: true, ellipsisFirst: false, measurement: known(280, 48, { measuredAtWidth: 280 }) })] });
        expect(place(result, 'title')).toMatchObject({ overflow: 'none', rect: { x: 60, width: 280, height: 48 } });
    });
});

describe('rule: centered text leaves the center only beside the top buttons', () => {
    test('a centered line that cannot stay centered is hidden instead of shifted beside an arrow', () => {
        const flat = { x: 0, y: 0, width: 300, height: 85 };
        const result = computeProgressiveLayout({ stage: flat, gap: 6, controlsStyle: 'outline',
            degradationSteps: [{ id: 'hide-information', changes: [{ kind: 'hide', item: 'date' }] }],
            obstacles: [{ x: 120, y: 0, width: 60, height: 85 }],
            items: [text('date', 120, { y: 30, priority: 40 })] });
        expect(result.status).toBe('ok');
        expect(result.hidden).toEqual(['date']);
    });

    test('a centered line below the buttons is shortened symmetrically, not moved aside', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 0, y: 100, width: 150, height: 44 }],
            items: [text('date', 300, { y: 100 })] });
        const date = place(result, 'date');
        expect(date.rect.x + date.rect.width / 2).toBe(200);
        expect(date.overflow).toBe('ellipsis');
    });

    test('in its own row a centered line may still use the free rest of the row', () => {
        const result = computeLayout({ stage, gap: 6, obstacles: [{ x: 10, y: 10, width: 44, height: 44 },
            { x: 60, y: 10, width: 44, height: 44 }, { x: 346, y: 10, width: 44, height: 44 }],
            items: [text('title', 230, { y: 10, rowBand: { y: 10, height: 44 } })] });
        const title = place(result, 'title');
        expect(title.overflow).toBe('none');
        expect(title.rect.x).toBe(110);
    });
});

describe('rule: one line beside frameless (Small Set) buttons is centered on their glyphs', () => {
    test('a line taller than the glyph row is still centered on it, two lines start at its top', () => {
        const band = { y: 21, height: 22 };
        const one = computeLayout({ stage, gap: 6, obstacles: [], items: [text('title', 100, { y: 60, rowBand: band })] });
        expect(place(one, 'title').rect.y).toBe(20);
        const two = computeLayout({ stage, gap: 6, obstacles: [],
            items: [text('title', 100, { y: 60, rowBand: band, measurement: known(100, 48) })] });
        expect(place(two, 'title').rect.y).toBe(21);
    });
});

describe('rule: arrows keep the gap from a button above them', () => {
    test('the arrow row steps down to leave the gap below a button on its side', () => {
        const small = { x: 0, y: 0, width: 110, height: 100 };
        const result = computeLayout({ stage: small, gap: 6, obstacles: [], items: [
            button('lightbox', 68, 10, 32, { anchor: 'right' }),
            arrow('prev', 10, 44, { measurement: known(32, 32), minWidth: 32, order: 1 }),
            arrow('next', 68, 44, { anchor: 'right', measurement: known(32, 32), minWidth: 32, order: 2 })] });
        expect(result.status).toBe('ok');
        expect(place(result, 'next').rect.y).toBe(48);
        expect(place(result, 'prev').rect.y).toBe(48);
    });
});
