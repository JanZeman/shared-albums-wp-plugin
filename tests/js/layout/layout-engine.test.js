import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeLayout, classifySurface, computeProgressiveLayout } = require('../../../assets/js/layout/layout-engine.js');

describe('progressive layout profiles', () => {
    test.each([
        [23, 300, 'image-only', 0, false],
        [24, 300, 'micro', 1, false],
        [39, 300, 'micro', 1, false],
        [40, 300, 'small', 3, true],
        [79, 300, 'small', 3, true],
        [80, 300, 'compact', 3, true],
        [119, 300, 'compact', 3, true],
        [120, 300, 'compact', 5, true],
        [199, 300, 'compact', 5, true],
        [200, 300, 'full', Infinity, true],
        [900, 119, 'compact', 3, true],
    ])('classifies %i x %i as %s', (width, height, profile, maxControls, allowText) => {
        expect(classifySurface({ x: 0, y: 0, width, height })).toMatchObject({ profile, maxControls, allowText });
    });

    test('rejects invalid and unmeasured surfaces distinctly', () => {
        expect(classifySurface({ x: 0, y: 0, width: 0, height: 100 }).profile).toBe('unmeasured');
        expect(classifySurface(null).profile).toBe('unmeasured');
    });

    test('keeps the existing Classic size zones unchanged', () => {
        expect(classifySurface({ x: 0, y: 0, width: 47, height: 200 }, 'classic').profile).toBe('image-only');
        expect(classifySurface({ x: 0, y: 0, width: 48, height: 200 }, 'classic').profile).toBe('essential');
        expect(classifySurface({ x: 0, y: 0, width: 80, height: 200 }, 'classic').profile).toBe('minimal');
    });
});

describe('progressive layout planning', () => {
    const stage = { x: 0, y: 0, width: 100, height: 100 };
    const text = { id: 'info.title', kind: 'info', priority: 60, anchor: 'left', y: 10, order: 0, minWidth: 40, wrap: false,
        measurement: { state: 'known', width: 60, height: 20 } };
    const primary = { id: 'action.open', kind: 'control', priority: 100, anchor: 'right', y: 10, order: 1, minWidth: 32, wrap: false,
        measurement: { state: 'known', width: 32, height: 32 } };
    const input = (overrides = {}) => ({ stage, gap: 6, obstacles: [], items: [text, primary], degradationSteps: [], ...overrides });

    test('keeps the authored layout when it already fits', () => {
        const result = computeProgressiveLayout(input({ stage: { ...stage, width: 200, height: 200 } }));
        expect(result).toMatchObject({ status: 'ok', profile: { profile: 'full' }, degraded: [], hidden: [] });
    });

    test('applies compact measurements progressively and stops at the first fitting step', () => {
        const compactText = { state: 'known', width: 38, height: 16 };
        const compactControl = { state: 'known', width: 32, height: 32 };
        const result = computeProgressiveLayout(input({ obstacles: [{ x: 42, y: 0, width: 16, height: 100 }],
            degradationSteps: [
                { id: 'compact-spacing', gap: 2, changes: [{ kind: 'resize', item: text.id, minWidth: 36,
                    measurement: compactText }, { kind: 'resize', item: primary.id, minWidth: 30,
                    measurement: compactControl }] },
                { id: 'hide-info', changes: [{ kind: 'hide', item: text.id }] },
                { id: 'remove-primary', changes: [{ kind: 'hide', item: primary.id }] },
            ] }));
        expect(result).toMatchObject({ status: 'ok', profile: { profile: 'compact' }, degraded: ['compact-spacing'], hidden: [] });
        expect(result.placements.map(({ id }) => id)).toEqual([text.id, primary.id]);
    });

    test('reports hidden elements in deterministic order and never mutates requested input', () => {
        const requested = input({ obstacles: [{ x: 0, y: 0, width: 70, height: 70 }],
            degradationSteps: [
                { id: 'hide-info', changes: [{ kind: 'hide', item: text.id }] },
                { id: 'hide-open', changes: [{ kind: 'hide', item: primary.id }] },
            ] });
        const original = JSON.parse(JSON.stringify(requested));
        const result = computeProgressiveLayout(requested);
        // A control that cannot stay in place is dropped before any text step runs.
        expect(result).toMatchObject({ status: 'ok', degraded: ['hide-info'], hidden: [primary.id, text.id] });
        expect(result.placements).toEqual([]);
        expect(requested).toEqual(original);
    });

    test('rejects malformed or repeated degradation steps rather than returning a partial plan', () => {
        expect(computeProgressiveLayout(input({ degradationSteps: [{ id: 'same', changes: [{ kind: 'hide', item: text.id }] },
            { id: 'same', changes: [{ kind: 'hide', item: primary.id }] }] })))
            .toMatchObject({ status: 'invalid', reason: 'invalid-degradation-step', placements: [] });
        expect(computeProgressiveLayout(input({ obstacles: [{ x: 0, y: 0, width: 100, height: 100 }],
            degradationSteps: [{ id: 'bad', changes: [{ kind: 'hide', item: 'missing' }] }] })))
            .toMatchObject({ status: 'invalid', reason: 'invalid-degradation-change', placements: [] });
    });

    test('does not apply text degradation below the defined no-text profile unless supplied', () => {
        const result = computeProgressiveLayout(input({ stage: { x: 0, y: 0, width: 30, height: 30 },
            obstacles: [{ x: 0, y: 0, width: 30, height: 30 }] }));
        expect(result.profile).toMatchObject({ profile: 'micro', allowText: false });
        expect(result.status).toBe('ok');
        expect(result.degraded).toEqual([]);
        expect(result.hidden).toEqual([text.id, primary.id]);
    });

    test('keeps only the highest-priority control allowed by the micro profile', () => {
        const controls = [
            { ...primary, id: 'action-primary', priority: 100, y: 3, minWidth: 24, measurement: { state: 'known', width: 24, height: 24 } },
            { ...primary, id: 'action-secondary', priority: 60, y: 3, minWidth: 24, measurement: { state: 'known', width: 24, height: 24 } },
        ];
        const result = computeProgressiveLayout(input({ stage: { x: 0, y: 0, width: 30, height: 30 },
            items: [text, ...controls] }));
        expect(result.profile.profile).toBe('micro');
        expect(result.hidden).toContain(text.id);
        expect(result.hidden).toContain('action-secondary');
        expect(result.placements.map(({ id }) => id)).toEqual(['action-primary']);
    });

    describe('arrows stay wherever they physically fit', () => {
        const control = (id, priority, anchor, y, extra = {}) => ({ id, kind: 'control', priority, anchor, y, order: 0,
            minWidth: 24, wrap: false, measurement: { state: 'known', width: 24, height: 24 }, ...extra });
        // Arrows keep their side: preferredX is where the stylesheet put them.
        const arrows = (width, y, extra = {}) => [
            control('previous', 90, 'left', y, { group: 'arrows', role: 'arrow', lockX: true, preferredX: 0, order: 8 }),
            control('next', 90, 'right', y, { group: 'arrows', role: 'arrow', lockX: true, preferredX: width - 24, order: 9, ...extra }),
        ];
        const viewers = [control('lightbox', 100, 'right', 4), control('fullscreen', 100, 'left', 4)];
        const download = (y) => control('download', 60, 'left', y);
        const plan = (width, height, items, controlsStyle) => computeProgressiveLayout(input({
            stage: { x: 0, y: 0, width, height }, items, controlsStyle }));
        const shown = (result) => result.placements.map(({ id }) => id).sort();

        test.each([
            ['Classic, although only one control is counted', 160, 60, arrows(160, 30), 'classic', ['next', 'previous']],
            ['modern, although only one control is counted', 160, 30, arrows(160, 3), 'outline', ['next', 'previous']],
            ['Classic, both viewer buttons and both arrows', 160, 100, [...viewers, ...arrows(160, 60)], 'classic', ['fullscreen', 'lightbox', 'next', 'previous']],
            ['other buttons still give way', 160, 100, [...viewers, ...arrows(160, 60), download(35)], 'classic', ['fullscreen', 'lightbox', 'next', 'previous']],
            ['the viewer button before the arrows when both cannot fit', 60, 40, [viewers[0], ...arrows(60, 4)], 'outline', ['lightbox']],
            ['exactly 4 px between the arrows is not touching', 52, 40, arrows(52, 8), 'outline', ['next', 'previous']],
            ['less than 4 px between the arrows is touching', 51, 40, arrows(51, 8), 'outline', []],
            ['arrows that cannot fit at all take no button with them', 40, 60, [viewers[1], ...arrows(40, 30)], 'outline', ['fullscreen']],
            ['a focused arrow keeps its pair', 160, 100, [...viewers, ...arrows(160, 60, { pinned: true })], 'classic', ['fullscreen', 'lightbox', 'next', 'previous']],
        ])('%s', (name, width, height, items, style, expected) => {
            const result = plan(width, height, items, style);
            expect(result.status).toBe('ok');
            expect(shown(result)).toEqual(expected);
        });
    });

    test('ranks fullscreen, then arrows, then other buttons', () => {
        const button = (id, priority, anchor, x) => ({ id, kind: 'control', priority, anchor, y: 0, order: 0,
            preferredX: x, minWidth: 24, wrap: false, measurement: { state: 'known', width: 24, height: 24 } });
        const arrow = (id, anchor, x, order) => ({ ...button(id, 90, anchor, x), order, group: 'arrows',
            role: 'arrow', lockX: true });
        // As the surface narrows, the least important goes first.
        const shown = (width) => computeProgressiveLayout(input({ stage: { x: 0, y: 0, width, height: 200 },
            controlsStyle: 'outline', items: [
                { ...button('fullscreen', 100, 'right', width - 24), fixed: true },
                { ...button('download', 60, 'left', 0), fixed: true },
                arrow('previous', 'left', 0, 8), arrow('next', 'right', width - 24, 9)] }))
            .placements.map(({ id }) => id).sort();

        expect(shown(200)).toEqual(['download', 'fullscreen', 'next', 'previous']);
        expect(shown(90)).toEqual(['fullscreen', 'next', 'previous']);
        expect(shown(50)).toEqual(['fullscreen']);
    });

    test('hides even pinned controls below the 24px minimum surface size', () => {
        const pinnedClose = { ...primary, id: 'action-close', pinned: true, minWidth: 24,
            measurement: { state: 'known', width: 24, height: 24 } };
        const result = computeProgressiveLayout(input({ stage: { x: 0, y: 0, width: 10, height: 10 },
            items: [pinnedClose] }));

        expect(result.profile).toMatchObject({ profile: 'image-only', allowControls: false });
        expect(result.status).toBe('ok');
        expect(result.placements).toEqual([]);
        expect(result.hidden).toEqual(['action-close']);
    });

    test('continues degradation when later steps reference items already hidden by the profile', () => {
        const secondary = { ...primary, id: 'action-secondary', priority: 60 };
        const result = computeProgressiveLayout(input({ stage: { x: 0, y: 0, width: 70, height: 70 },
            obstacles: [{ x: 0, y: 0, width: 70, height: 70 }], items: [text, primary, secondary],
            degradationSteps: [
                { id: 'compact-information', changes: [{ kind: 'resize', item: text.id, minWidth: 24,
                    measurement: { state: 'known', width: 38, height: 16, measuredAtWidth: 38 }, wrap: true }] },
                { id: 'hide-information', changes: [{ kind: 'hide', item: text.id }] },
                { id: 'hide-secondary', changes: [{ kind: 'hide', item: secondary.id }] },
                { id: 'image-only', changes: [text, primary, secondary].map(item => ({ kind: 'hide', item: item.id })) },
            ] }));

        expect(result).toMatchObject({ status: 'ok', profile: { profile: 'small' },
            degraded: ['compact-information', 'hide-information'],
            hidden: [secondary.id, primary.id, text.id], placements: [] });
    });
});

describe('measured information box layout', () => {
    const stage = { x: 0, y: 0, width: 400, height: 300 };
    const box = { id: 'top', anchor: 'center', y: 10, order: 0, minWidth: 40, wrap: false,
        measurement: { state: 'known', width: 200, height: 25 } };
    const control = { x: 0, y: 0, width: 80, height: 50 };
    const run = (overrides = {}) => computeLayout({ stage, gap: 6, obstacles: [control], items: [box], ...overrides });

    test('keeps a centered box centered and clear of an asymmetric control', () => {
        expect(run()).toMatchObject({ status: 'ok', placements: [{ id: 'top', rect: { x: 100, width: 200 }, overflow: 'none' }] });
    });

    test('clips an overlong line without shifting its centered anchor', () => {
        const result = run({ items: [{ ...box, measurement: { ...box.measurement, width: 380 } }] });
        expect(result).toMatchObject({ status: 'ok', placements: [{ overflow: 'ellipsis' }] });
        expect(result.placements[0].rect.x).toBe(86);
        expect(result.placements[0].rect.width).toBe(228);
    });

    test('ellipsizes wrapped information at its authored row before trying a lower row', () => {
        const result = run({ items: [{ ...box, minWidth: 24, allowVerticalShift: true,
            alternativeY: [60], wrap: true, ellipsisFirst: true, ellipsisHeight: 18,
            measurement: { state: 'known', width: 380, height: 48, measuredAtWidth: 300 } }] });

        expect(result).toMatchObject({ status: 'ok', placements: [{ rect: { y: 10, height: 18 },
            overflow: 'ellipsis', wrap: false }], trace: [{ reasonCodes: ['TEXT_WIDTH_REDUCED', 'TEXT_ELLIPSIZED_TO_PRESERVE_ROW'] }] });
    });

    test.each([
        { anchor: 'left', preferredX: 10, obstacle: { x: 80, y: 0, width: 250, height: 45 }, check: (rect) => rect.x === 10 },
        { anchor: 'center', obstacle: { x: 245, y: 0, width: 55, height: 45 }, check: (rect) => rect.x + rect.width / 2 === 200 },
        { anchor: 'right', preferredX: 200, obstacle: { x: 80, y: 0, width: 170, height: 45 }, check: (rect) => rect.x + rect.width === 400 }
    ])('ellipsizes long $anchor-aligned information without shifting its row or anchor', ({ anchor, preferredX, obstacle, check }) => {
        const result = computeLayout({ stage, gap: 6, obstacles: [obstacle], items: [{ ...box,
            anchor, preferredX, minWidth: 24, allowVerticalShift: true, alternativeY: [60], wrap: true,
            ellipsisFirst: true, ellipsisHeight: 18,
            measurement: { state: 'known', width: 380, height: 48, measuredAtWidth: 300 } }] });

        expect(result.status).toBe('ok');
        expect(result.placements[0]).toMatchObject({ rect: { y: box.y, height: 18 }, overflow: 'ellipsis', wrap: false });
        expect(check(result.placements[0].rect)).toBe(true);
        expect(result.trace[0].reasonCodes).toContain('TEXT_ELLIPSIZED_TO_PRESERVE_ROW');
    });

    test('uses the alternative row only when the preferred row cannot fit even ellipsized text', () => {
        const blocker = { x: 0, y: 0, width: 400, height: 35 };
        const result = computeLayout({ stage, gap: 6, obstacles: [blocker], items: [{ ...box,
            minWidth: 24, allowVerticalShift: true, alternativeY: [60], wrap: true,
            ellipsisFirst: true, ellipsisHeight: 18,
            measurement: { state: 'known', width: 380, height: 48, measuredAtWidth: 300 } }] });

        expect(result).toMatchObject({ status: 'ok', placements: [{ rect: { y: 41, height: 18 }, overflow: 'none' }] });
    });

    test('does not reserve a top control for a lower box', () => {
        const result = run({ items: [{ ...box, y: 100, measurement: { ...box.measurement, width: 380 } }] });
        expect(result.placements[0].rect).toMatchObject({ x: 10, width: 380 });
    });

    test('respects the visible area without shifting the original center', () => {
        const result = run({ obstacles: [], visibleRect: { x: 120, y: 0, width: 280, height: 300 } });
        expect(result).toMatchObject({ status: 'ok', placements: [{ rect: { x: 120, width: 160 } }] });
        expect(run({ visibleRect: { x: 500, y: 0, width: 50, height: 50 } }))
            .toMatchObject({ status: 'unfit', reason: 'outside-visible-area' });
    });

    test('requests another measurement when a wrapped box would narrow', () => {
        expect(run({ items: [{ ...box, wrap: true, measurement: { ...box.measurement, width: 380 } }] }))
            .toMatchObject({ status: 'needs-measurement', unresolvedMeasurements: [{ id: 'top', width: 228 }] });
    });

    test('reports impossible space without emitting a partial plan', () => {
        expect(run({ items: [{ ...box, minWidth: 300 }] })).toMatchObject({ status: 'unfit', placements: [] });
    });

    test('rejects duplicate IDs and invalid geometry', () => {
        expect(run({ items: [box, box] }).status).toBe('invalid');
        expect(run({ stage: { ...stage, width: NaN } }).status).toBe('invalid');
    });

    test('does not treat unknown measurements as empty boxes', () => {
        expect(run({ items: [{ ...box, measurement: { state: 'unknown' } }] }))
            .toMatchObject({ status: 'needs-measurement', unresolvedMeasurements: [{ id: 'top', width: null }] });
    });

    test('is deterministic across obstacle and independent item permutations', () => {
        const second = { id: 'bottom', anchor: 'center', y: 200, order: 1, minWidth: 20, wrap: false,
            measurement: { state: 'known', width: 70, height: 20 } };
        const anotherControl = { x: 350, y: 0, width: 50, height: 50 };
        const first = run({ items: [box, second], obstacles: [control, anotherControl] });
        const secondResult = run({ items: [second, box], obstacles: [anotherControl, control] });
        expect(first).toEqual(secondResult);
    });

    test('tries an alternative row when the preferred row is blocked', () => {
        const blocked = { x: 0, y: 0, width: 400, height: 50 };
        const result = run({ obstacles: [blocked], items: [{ ...box, alternativeY: [60] }] });
        expect(result).toMatchObject({ status: 'ok', placements: [{ rect: { x: 100, y: 60, width: 200 } }] });
    });

    test('backtracks to make room for a later box', () => {
        const second = { ...box, id: 'second', order: 1 };
        const result = run({ obstacles: [], items: [{ ...box, alternativeY: [60] }, second] });
        expect(result).toMatchObject({ status: 'ok', placements: [
            { id: 'top', rect: { y: 60 } }, { id: 'second', rect: { y: 10 } }
        ] });
    });

    test('tries another horizontal interval when the first one blocks a later box', () => {
        const first = { ...box, anchor: 'left', y: 40, measurement: { state: 'known', width: 100, height: 20 } };
        const second = { ...box, id: 'second', anchor: 'left', y: 10, order: 1, minWidth: 150,
            measurement: { state: 'known', width: 150, height: 25 } };
        const result = run({ items: [first, second], obstacles: [
            { x: 170, y: 0, width: 60, height: 100 },
            { x: 230, y: 0, width: 170, height: 25 },
        ] });
        expect(result).toMatchObject({ status: 'ok', placements: [
            { id: 'top', rect: { x: 236 } }, { id: 'second', rect: { x: 0 } }
        ] });
    });

    test('keeps preferred control positions unless an earlier control occupies them', () => {
        const action = (id, order) => ({ id, anchor: 'left', preferredX: 10, y: 10, order,
            minWidth: 44, wrap: false, measurement: { state: 'known', width: 44, height: 44 } });
        const result = run({ stage: { x: 0, y: 0, width: 200, height: 100 }, gap: 6, obstacles: [], items: [
            action('first', 0), action('second', 1)
        ] });
        expect(result.status).toBe('ok');
        expect(result.placements.map(({ rect }) => rect)).toEqual([
            { x: 10, y: 10, width: 44, height: 44 },
            { x: 60, y: 10, width: 44, height: 44 }
        ]);
    });

    test('stacks controls vertically when their hit areas cannot fit side by side', () => {
        const action = (id, order) => ({ id, anchor: 'left', preferredX: 10, y: 10, order,
            minWidth: 44, wrap: false, allowVerticalShift: true,
            measurement: { state: 'known', width: 44, height: 44 } });
        const result = run({ stage: { x: 0, y: 0, width: 70, height: 140 }, gap: 6, obstacles: [], items: [
            action('first', 0), action('second', 1)
        ] });
        expect(result.status).toBe('ok');
        expect(result.placements.map(({ rect }) => rect)).toEqual([
            { x: 10, y: 10, width: 44, height: 44 },
            { x: 10, y: 60, width: 44, height: 44 }
        ]);
    });

    test('keeps stacked boxes ordered when the preceding text grows', () => {
        const first = { ...box, measurement: { state: 'known', width: 200, height: 55 } };
        const second = { ...box, id: 'secondary', y: 40, order: 1, after: 'top' };
        const result = run({ obstacles: [], items: [first, second] });
        expect(result).toMatchObject({ status: 'ok', placements: [
            { id: 'top', rect: { y: 10 } }, { id: 'secondary', rect: { y: 71 } }
        ] });
        expect(run({ items: [{ ...box, after: 'missing' }] }))
            .toMatchObject({ status: 'invalid', reason: 'invalid-predecessor' });
    });

    test('finds a nearby row when a growing box blocks another zone', () => {
        const first = { ...box, measurement: { state: 'known', width: 200, height: 80 } };
        const second = { ...box, id: 'bottom', y: 70, order: 1, allowVerticalShift: true };
        expect(run({ obstacles: [], items: [first, second] })).toMatchObject({ status: 'ok', placements: [
            { id: 'top', rect: { y: 10 } }, { id: 'bottom', rect: { y: 96 } }
        ] });
    });

    test('requests wrapping measurements before abandoning a preferred row', () => {
        const wrapped = { ...box, wrap: true, alternativeY: [100], measurement: { state: 'known', width: 380, height: 25 } };
        expect(run({ items: [wrapped] })).toMatchObject({ status: 'needs-measurement', unresolvedMeasurements: [{ id: 'top', width: 228 }] });
    });

    test('does not squeeze long information below its readable minimum width', () => {
        const longText = { ...box, minWidth: 80, wrap: true,
            measurement: { state: 'known', width: 200, height: 25, measuredAtWidth: 200 } };
        const narrowCenter = { x: 50, y: 0, width: 20, height: 40 };
        expect(run({ stage: { x: 0, y: 0, width: 160, height: 100 }, obstacles: [narrowCenter], items: [longText] }))
            .toMatchObject({ status: 'unfit', placements: [] });
    });

    test('uses the remeasured height and rechecks the complete wrapped band', () => {
        const item = { ...box, wrap: true, measurement: {
            state: 'known', width: 380, height: 50, measuredAtWidth: 228
        } };
        expect(run({ items: [item] })).toMatchObject({ status: 'ok', placements: [{
            rect: { width: 228, height: 50 }, overflow: 'none'
        }] });
        const lowerObstacle = { x: 200, y: 45, width: 30, height: 30 };
        expect(run({ items: [item], obstacles: [control, lowerObstacle] }).status).toBe('unfit');
    });

    test('rejects invalid or unbounded alternative rows', () => {
        expect(run({ items: [{ ...box, alternativeY: [NaN] }] }).status).toBe('invalid');
        expect(run({ items: [{ ...box, alternativeY: Array(9).fill(10) }] }).status).toBe('invalid');
        expect(run({ items: Array.from({ length: 65 }, (_, i) => ({ ...box, id: String(i) })) }))
            .toMatchObject({ status: 'invalid', reason: 'input-limit' });
        expect(run({ items: [{ ...box, measurement: { ...box.measurement, measuredAtWidth: -1 } }] }).status)
            .toBe('invalid');
    });

    test('hiding a stacked box keeps the boxes below it placeable', () => {
        const top = { ...box, id: 'top', priority: 10, kind: 'info', measurement: { state: 'known', width: 200, height: 150 } };
        const below = { ...box, id: 'below', order: 1, after: 'top', kind: 'info',
            measurement: { state: 'known', width: 200, height: 150 } };
        const result = computeProgressiveLayout({ stage, gap: 6, obstacles: [], items: [top, below],
            controlsStyle: 'outline', degradationSteps: [{ id: 'hide-top', changes: [{ kind: 'hide', item: 'top' }] }] });
        expect(result).toMatchObject({ status: 'ok', hidden: ['top'], placements: [{ id: 'below' }] });
    });

    test('keeps the authored inset of corner-aligned text when it must narrow', () => {
        const blocker = { x: 150, y: 0, width: 100, height: 40 };
        const left = { ...box, id: 'left', anchor: 'left', preferredX: 20, ellipsisFirst: true,
            minWidth: 30, measurement: { state: 'known', width: 200, height: 20 } };
        const leftResult = computeLayout({ stage, gap: 6, obstacles: [blocker], items: [left] });
        expect(leftResult.placements[0].rect).toMatchObject({ x: 20, y: 10, width: 124 });
        const right = { ...left, id: 'right', anchor: 'right', preferredX: undefined, preferredRight: 380 };
        const rightResult = computeLayout({ stage, gap: 6, obstacles: [blocker], items: [right] });
        expect(rightResult.placements[0].rect).toMatchObject({ x: 256, y: 10, width: 124 });
        expect(computeLayout({ stage, gap: 6, obstacles: [], items: [{ ...right, preferredRight: Infinity }] }).status)
            .toBe('invalid');
    });

    test('never widens a box beyond its maximum width and ellipsizes the rest', () => {
        const item = { ...box, anchor: 'left', preferredX: 20, ellipsisFirst: true, minWidth: 30, maxWidth: 150,
            measurement: { state: 'known', width: 300, height: 20 } };
        const result = computeLayout({ stage, gap: 6, obstacles: [], items: [item] });
        expect(result.placements[0]).toMatchObject({ rect: { x: 20, width: 150 }, overflow: 'ellipsis' });
        expect(computeLayout({ stage, gap: 6, obstacles: [], items: [{ ...item, maxWidth: 0 }] }).status).toBe('invalid');
    });

    test('never returns a rectangle outside the stage or in a reserved region', () => {
        // A fixed seed makes failures reproducible without a property-test dependency.
        let seed = 7463;
        const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
        for (let i = 0; i < 1000; i++) {
            const obstruction = { x: random() * 350, y: random() * 270, width: random() * 50, height: random() * 30 };
            const item = { ...box, y: random() * 250, anchor: ['left', 'center', 'right'][i % 3],
                measurement: { state: 'known', width: 10 + random() * 300, height: 10 + random() * 30 } };
            const result = run({ obstacles: [obstruction], items: [item] });
            if (result.status !== 'ok') continue;
            const rect = result.placements[0].rect;
            expect(rect.x).toBeGreaterThanOrEqual(stage.x);
            expect(rect.x + rect.width).toBeLessThanOrEqual(stage.x + stage.width);
            expect(rect.y).toBeGreaterThanOrEqual(stage.y);
            expect(rect.y + rect.height).toBeLessThanOrEqual(stage.y + stage.height);
            const verticallyOverlapping = rect.y < obstruction.y + obstruction.height + 6 &&
                rect.y + rect.height > obstruction.y - 6;
            if (verticallyOverlapping) {
                expect(rect.x + rect.width <= obstruction.x - 6 ||
                    rect.x >= obstruction.x + obstruction.width + 6).toBe(true);
            }
            if (item.anchor === 'center') expect(rect.x + rect.width / 2).toBeCloseTo(200, 8);
        }
    });
});

describe('rule: bottom text moves up above an obstacle, top text only moves down', () => {
    const stage = { x: 0, y: 0, width: 233, height: 580 };
    const bar = { x: 0, y: 503, width: 233, height: 78 };
    const text = { id: 'box-0', kind: 'info', priority: 1, anchor: 'center', y: 545, order: 0, minWidth: 20, wrap: false,
        allowVerticalShift: true, measurement: { state: 'known', width: 55, height: 26 } };

    test('a counter at the bottom is placed above the control bar of a video', () => {
        const result = computeLayout({ stage, visibleRect: stage, obstacles: [bar], items: [Object.assign({ shiftUp: true }, text)], gap: 6 });
        expect(result.status).toBe('ok');
        expect(result.placements[0].rect.y).toBe(471);
    });

    test('text that may only move down is not shown when the bar blocks its row', () => {
        const result = computeLayout({ stage, visibleRect: stage, obstacles: [bar], items: [text], gap: 6 });
        expect(result.status).not.toBe('ok');
    });
});
