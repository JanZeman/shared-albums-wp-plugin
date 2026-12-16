import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeActivityLayout } = require('../../../assets/js/layout/layout-engine.js');

describe('activity layout decisions', () => {
    const host = { x: 0, y: 0, width: 400, height: 300 };
    const counter = { x: 140, y: 260, width: 120, height: 24 };
    const normal = { x: 10, y: 0, width: 100, height: 20 };
    const compact = { x: 10, y: 0, width: 50, height: 20 };
    const run = (extra = {}) => computeActivityLayout({ host, counter, normal, compact, gap: 6, ...extra });

    test('keeps a normal pill on the counter row when it has room', () => {
        expect(run()).toEqual({ status: 'ok', variant: 'normal', bottom: 18, reason: 'same-row' });
    });

    test('uses compact before moving to a second row', () => {
        expect(run({ normal: { ...normal, width: 130 } })).toEqual({ status: 'ok', variant: 'compact', bottom: 18, reason: 'compact-row' });
    });

    test('moves above the counter only if neither row variant fits', () => {
        expect(run({ normal: { ...normal, width: 130 }, compact: { ...compact, width: 130 } })).toEqual({ status: 'ok', variant: 'normal', bottom: 46, reason: 'above-counter' });
    });

    test('accepts a gap exactly equal to the requested clearance', () => {
        expect(run({ normal: { ...normal, x: 266 } }).reason).toBe('same-row');
    });

    test('rejects unknown and invalid measurements without producing CSS values', () => {
        expect(run({ normal: null })).toEqual({ status: 'invalid', reason: 'invalid-geometry' });
        expect(run({ gap: NaN }).status).toBe('invalid');
    });

    test('is independent of the coordinate origin', () => {
        const offset = (r) => ({ ...r, x: r.x + 37, y: r.y + 19 });
        expect(run({ host: offset(host), counter: offset(counter), normal: offset(normal), compact: offset(compact) })).toEqual(run());
    });
});
