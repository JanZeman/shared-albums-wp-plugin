/** Pure geometry helpers. All coordinates and distances are CSS pixels. */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.JZSALayoutGeometry = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /**
     * The layout must be the same at every browser zoom and display scale. There
     * the browser reports fractional boxes, so an element sitting exactly on an
     * edge can stick out, or touch its neighbour, by a few millionths or a few
     * hundredths of a pixel. Differences this small never decide anything.
     */
    var EPSILON = 0.01;

    function validNumber(value) {
        return typeof value === 'number' && Number.isFinite(value);
    }

    function validRect(rect) {
        return !!rect && validNumber(rect.x) && validNumber(rect.y) &&
            validNumber(rect.width) && validNumber(rect.height) &&
            rect.width >= 0 && rect.height >= 0;
    }

    function intersects(a, b) {
        if (!validRect(a) || !validRect(b)) {
            throw new TypeError('Expected finite rectangles with nonnegative dimensions.');
        }
        return a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
            a.x < b.x + b.width - EPSILON && b.x < a.x + a.width - EPSILON &&
            a.y < b.y + b.height - EPSILON && b.y < a.y + a.height - EPSILON;
    }

    /** The usable portion shared by two rectangles, including an empty result. */
    function intersection(a, b) {
        if (!validRect(a) || !validRect(b)) {
            throw new TypeError('Expected finite rectangles with nonnegative dimensions.');
        }
        var x = Math.max(a.x, b.x);
        var y = Math.max(a.y, b.y);
        return { x: x, y: y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
            height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
    }

    /** Return the unobstructed horizontal intervals in a vertical band. */
    function freeIntervals(bounds, band, obstacles, gap) {
        if (!validRect(bounds) || !validRect(band) || !Array.isArray(obstacles) ||
                !validNumber(gap) || gap < 0 || !obstacles.every(validRect)) {
            throw new TypeError('Invalid geometry or gap.');
        }
        if (bounds.width === 0 || bounds.height === 0 || band.height === 0 ||
                band.y >= bounds.y + bounds.height || band.y + band.height <= bounds.y) return [];
        var start = bounds.x;
        var end = bounds.x + bounds.width;
        var cuts = obstacles.filter(function (rect) {
            return rect.width > 0 && rect.height > 0 &&
                rect.y - gap < band.y + band.height - EPSILON && rect.y + rect.height + gap > band.y + EPSILON;
        }).map(function (rect) {
            return { start: Math.max(start, rect.x - gap), end: Math.min(end, rect.x + rect.width + gap) };
        }).filter(function (cut) { return cut.start < cut.end; });
        cuts.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
        var result = [];
        var cursor = start;
        cuts.forEach(function (cut) {
            if (cut.start > cursor) result.push({ start: cursor, end: cut.start });
            cursor = Math.max(cursor, cut.end);
        });
        if (cursor < end) result.push({ start: cursor, end: end });
        return result;
    }

    return Object.freeze({ EPSILON: EPSILON, validRect: validRect, intersects: intersects, intersection: intersection, freeIntervals: freeIntervals });
}));
