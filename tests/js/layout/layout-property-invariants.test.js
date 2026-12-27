import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeLayout } = require('../../../assets/js/layout/layout-engine.js');

function separatedByGap(a, b, gap) {
    if (b.width === 0 || b.height === 0) return true;
    const epsilon = 1e-9;
    return a.x + a.width + gap <= b.x + epsilon || b.x + b.width + gap <= a.x + epsilon ||
        a.y + a.height + gap <= b.y + epsilon || b.y + b.height + gap <= a.y + epsilon;
}

describe('layout invariants over generated geometry', () => {
    test('every successful plan stays in bounds and clears every obstacle and peer box', () => {
        let seed = 20261216;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 2 ** 32;
        };
        const number = (min, max) => min + random() * (max - min);

        for (let scenario = 0; scenario < 1500; scenario++) {
            const stage = {
                x: number(-40, 100), y: number(-20, 80),
                width: number(100, 520), height: number(90, 420),
            };
            const gap = scenario % 3 === 0 ? 6 : number(0, 12);
            const obstacles = Array.from({ length: Math.floor(random() * 6) }, () => ({
                x: number(stage.x - 80, stage.x + stage.width + 40),
                y: number(stage.y - 80, stage.y + stage.height + 40),
                width: number(0, 120), height: number(0, 100),
            }));
            const items = Array.from({ length: 1 + Math.floor(random() * 4) }, (_, index) => ({
                id: `item-${index}`,
                anchor: ['left', 'center', 'right'][Math.floor(random() * 3)],
                y: number(stage.y - 20, stage.y + stage.height - 20),
                order: index,
                minWidth: number(0, 50),
                wrap: false,
                allowVerticalShift: true,
                measurement: {
                    state: 'known', width: number(30, 260), height: number(10, 70),
                },
            }));
            const input = { stage, obstacles, items, gap };
            const result = computeLayout(input);

            if (result.status !== 'ok') continue;

            expect(result.placements).toHaveLength(items.length);
            for (const placement of result.placements) {
                const rect = placement.rect;
                expect(Number.isFinite(rect.x) && Number.isFinite(rect.y) &&
                    Number.isFinite(rect.width) && Number.isFinite(rect.height)).toBe(true);
                expect(rect.width).toBeGreaterThan(0);
                expect(rect.height).toBeGreaterThan(0);
                expect(rect.x).toBeGreaterThanOrEqual(stage.x);
                expect(rect.y).toBeGreaterThanOrEqual(stage.y);
                expect(rect.x + rect.width).toBeLessThanOrEqual(stage.x + stage.width);
                expect(rect.y + rect.height).toBeLessThanOrEqual(stage.y + stage.height);
                for (const obstacle of obstacles) {
                    expect(separatedByGap(rect, obstacle, gap)).toBe(true);
                }
            }
            for (let left = 0; left < result.placements.length; left++) {
                for (let right = left + 1; right < result.placements.length; right++) {
                    expect(separatedByGap(result.placements[left].rect, result.placements[right].rect, gap)).toBe(true);
                }
            }

            const permuted = computeLayout({
                ...input,
                items: items.slice().reverse(),
                obstacles: obstacles.slice().reverse(),
            });
            expect(permuted).toEqual(result);
        }
    });

    test('places every item in deliberately feasible generated bands', () => {
        let seed = 20261227;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 2 ** 32;
        };
        for (let scenario = 0; scenario < 150; scenario++) {
            const x = Math.floor(random() * 100) - 50;
            const y = Math.floor(random() * 100) - 50;
            const width = 160 + Math.floor(random() * 200);
            const height = 20 + Math.floor(random() * 20);
            const gap = 2 + Math.floor(random() * 7);
            const stage = { x, y, width, height: 4 * (height + gap) };
            // Each item has a separate, sufficiently wide row. The obstacle
            // occupies the fourth row, so a valid complete placement exists.
            const items = Array.from({ length: 3 }, (_, i) => ({
                id: `item-${i}`,
                anchor: ['left', 'center', 'right'][i],
                y: y + i * (height + gap),
                order: i,
                minWidth: 20,
                wrap: false,
                fixed: true,
                measurement: { state: 'known', width: 30 + Math.floor(random() * 80), height },
            }));
            const obstacles = [{ x, y: y + 3 * (height + gap), width, height }];
            const result = computeLayout({ stage, obstacles, items, gap });
            expect(result.status, `seed 20261227, scenario ${scenario}`).toBe('ok');
            expect(result.placements.map(({ id }) => id).sort()).toEqual(items.map(({ id }) => id));
        }
    });
});
