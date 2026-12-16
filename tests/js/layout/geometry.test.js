import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validRect, intersects, freeIntervals } = require('../../../assets/js/layout/geometry.js');

describe('layout geometry', () => {
    const stage = { x: 0, y: 0, width: 400, height: 300 };
    const band = { x: 0, y: 10, width: 400, height: 30 };
    const obstacle = { x: 10, y: 5, width: 44, height: 44 };

    test('validates finite nonnegative sizes and allows fractional coordinates', () => {
        expect(validRect({ x: -0.5, y: 0, width: 1.25, height: 0 })).toBe(true);
        expect(validRect({ ...stage, width: NaN })).toBe(false);
        expect(validRect({ ...stage, height: -1 })).toBe(false);
        expect(validRect(null)).toBe(false);
    });

    test('touching edges and empty rectangles do not overlap', () => {
        expect(intersects(obstacle, { x: 54, y: 5, width: 5, height: 5 })).toBe(false);
        expect(intersects(obstacle, { x: 53.9, y: 5, width: 5, height: 5 })).toBe(true);
        expect(intersects(obstacle, { x: 20, y: 10, width: 0, height: 2 })).toBe(false);
    });

    test('reserves the specified gap once and only within the affected band', () => {
        expect(freeIntervals(stage, band, [obstacle], 6)).toEqual([
            { start: 0, end: 4 }, { start: 60, end: 400 },
        ]);
        expect(freeIntervals(stage, { ...band, y: 100 }, [obstacle], 6)).toEqual([
            { start: 0, end: 400 },
        ]);
    });

    test('merges overlapping obstacles independently of their input order', () => {
        const second = { x: 50, y: 0, width: 25, height: 50 };
        expect(freeIntervals(stage, band, [obstacle, second], 0)).toEqual(
            freeIntervals(stage, band, [second, obstacle], 0),
        );
        expect(freeIntervals(stage, band, [obstacle, second], 0)).toEqual([
            { start: 0, end: 10 }, { start: 75, end: 400 },
        ]);
    });

    test('returns no space for an empty stage or a band outside the stage', () => {
        expect(freeIntervals({ ...stage, width: 0 }, band, [], 0)).toEqual([]);
        expect(freeIntervals(stage, { ...band, y: 300 }, [], 0)).toEqual([]);
        expect(freeIntervals(stage, { ...band, y: -30 }, [], 0)).toEqual([]);
    });

    test('rejects invalid input rather than producing invalid CSS geometry', () => {
        expect(() => freeIntervals(stage, band, [{ ...obstacle, width: Infinity }], 0)).toThrow(TypeError);
        expect(() => freeIntervals(stage, band, [], -1)).toThrow(TypeError);
    });
});
