/** DOM-independent layout decisions for measured gallery elements. */
(function (root, factory) {
    'use strict';
    var geometry = typeof module === 'object' && module.exports
        ? require('./geometry.js') : root.JZSALayoutGeometry;
    var api = factory(geometry);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.JZSALayoutEngine = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (geometry) {
    'use strict';

    /** Allocate measured, single-row boxes without moving centered anchors. */
    function computeLayout(input) {
        var empty = function (status, reason, requests) {
            return { status: status, placements: [], reason: reason, unresolvedMeasurements: requests || [], trace: [] };
        };
        if (!input || !geometry.validRect(input.stage) || !Array.isArray(input.obstacles) ||
                !Array.isArray(input.items) || typeof input.gap !== 'number' ||
                !Number.isFinite(input.gap) || input.gap < 0 || !input.obstacles.every(geometry.validRect) ||
                (input.visibleRect !== undefined && !geometry.validRect(input.visibleRect))) {
            return empty('invalid', 'invalid-input');
        }
        if (input.stage.width === 0 || input.stage.height === 0) return empty('needs-measurement', 'unmeasurable-stage');
        var stage = input.visibleRect ? geometry.intersection(input.stage, input.visibleRect) : input.stage;
        if (stage.width === 0 || stage.height === 0) return empty('unfit', 'outside-visible-area');
        if (input.items.length > 64 || input.obstacles.length > 512) return empty('invalid', 'input-limit');
        var ids = new Set();
        var pending = [];
        for (var i = 0; i < input.items.length; i++) {
            var item = input.items[i];
            if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) ||
                    ['left', 'center', 'right'].indexOf(item.anchor) < 0 ||
                    !Number.isFinite(item.y) || !Number.isFinite(item.minWidth) || item.minWidth < 0 ||
                    !Number.isFinite(item.order) ||
                    (item.preferredX !== undefined && !Number.isFinite(item.preferredX)) ||
                    (item.after !== undefined && (typeof item.after !== 'string' || !item.after || item.after === item.id)) ||
                    (item.allowVerticalShift !== undefined && typeof item.allowVerticalShift !== 'boolean') ||
                    (item.alternativeY !== undefined && (!Array.isArray(item.alternativeY) ||
                        item.alternativeY.length > 8 || !item.alternativeY.every(Number.isFinite)))) {
                return empty('invalid', 'invalid-item');
            }
            ids.add(item.id);
            if (!item.measurement || item.measurement.state === 'unknown') {
                pending.push({ id: item.id, width: null });
            } else if (item.measurement.state !== 'known' ||
                    !Number.isFinite(item.measurement.width) || item.measurement.width < 0 ||
                    !Number.isFinite(item.measurement.height) || item.measurement.height <= 0 ||
                    (item.measurement.measuredAtWidth !== undefined &&
                        (!Number.isFinite(item.measurement.measuredAtWidth) || item.measurement.measuredAtWidth <= 0))) {
                return empty('invalid', 'invalid-measurement');
            }
        }
        if (pending.length) {
            pending.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
            return empty('needs-measurement', 'unknown-item-size', pending);
        }
        var ordered = input.items.slice().sort(function (a, b) { return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
        for (var orderIndex = 0; orderIndex < ordered.length; orderIndex++) {
            if (ordered[orderIndex].after !== undefined &&
                    !ordered.slice(0, orderIndex).some(function (previous) { return previous.id === ordered[orderIndex].after; })) {
                return empty('invalid', 'invalid-predecessor');
            }
        }
        var unresolved = null;
        var failure = 'no-readable-interval';
        // A small bounded search avoids a locally attractive first box blocking the
        // remainder. Candidate rows are supplied by the adapter, not invented here.
        var budget = 1024;
        function search(index, obstacles, placements) {
            if (--budget < 0) { failure = 'search-limit'; return null; }
            if (index === ordered.length) return placements;
            var box = ordered[index];
            var size = box.measurement;
            var minimumY = box.y;
            if (box.after !== undefined) {
                var previous = placements.find(function (placement) { return placement.id === box.after; });
                minimumY = Math.max(minimumY, previous.rect.y + previous.rect.height + input.gap);
            }
            var alternatives = (box.alternativeY || []).slice();
            if (box.allowVerticalShift) {
                obstacles.forEach(function (obstacle) {
                    alternatives.push(obstacle.y + obstacle.height + input.gap);
                    alternatives.push(obstacle.y - size.height - input.gap);
                });
                alternatives.push(stage.y, stage.y + stage.height - size.height);
                alternatives = alternatives.filter(function (y) { return y >= stage.y && y + size.height <= stage.y + stage.height; })
                    .sort(function (a, b) { return Math.abs(a - box.y) - Math.abs(b - box.y) || a - b; })
                    .filter(function (y, i, values) { return values.indexOf(y) === i; }).slice(0, 8);
            }
            var rows = [box.y].concat(alternatives).filter(function (y, i, values) {
                return values.indexOf(y) === i;
            }).map(function (y) { return Math.max(y, minimumY); }).filter(function (y, i, values) { return values.indexOf(y) === i; });
            for (var rowIndex = 0; rowIndex < rows.length; rowIndex++) {
                var y = rows[rowIndex];
                if (y < stage.y || y + size.height > stage.y + stage.height) { failure = 'outside-stage'; continue; }
                var intervals = geometry.freeIntervals(stage, { x: stage.x, y: y, width: stage.width, height: size.height }, obstacles, input.gap);
                // Clipping limits available space but must not move the stage's anchor.
                var center = input.stage.x + input.stage.width / 2;
                var candidates = [];
                intervals.forEach(function (range) {
                    var capacity = range.end - range.start;
                    if (box.anchor === 'center') {
                        if (center < range.start || center > range.end) return;
                        capacity = 2 * Math.min(center - range.start, range.end - center);
                    }
                    var width = Math.min(size.width, capacity);
                    if (width < box.minWidth || width <= 0) return;
                    var x;
                    if (box.anchor === 'center') {
                        x = center - width / 2;
                    } else if (Number.isFinite(box.preferredX)) {
                        x = Math.max(range.start, Math.min(box.preferredX, range.end - width));
                    } else {
                        x = box.anchor === 'left' ? range.start : range.end - width;
                    }
                    var edgeDistance = box.anchor === 'right' ? stage.x + stage.width - (x + width) : x - stage.x;
                    var displacement = Number.isFinite(box.preferredX) ? Math.abs(x - box.preferredX) : 0;
                    candidates.push({ x: x, y: y, width: width, height: size.height,
                        edgeDistance: edgeDistance, displacement: displacement });
                });
                candidates.sort(function (a, b) {
                    return a.displacement - b.displacement || b.width - a.width || a.edgeDistance - b.edgeDistance || a.x - b.x;
                });
                for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
                    var best = candidates[candidateIndex];
                    if (box.wrap && best.width < size.width &&
                            (!Number.isFinite(size.measuredAtWidth) || size.measuredAtWidth !== best.width)) {
                        if (!unresolved) unresolved = [{ id: box.id, width: best.width }];
                        return null;
                    }
                    var rect = { x: best.x, y: best.y, width: best.width, height: best.height };
                    var result = search(index + 1, obstacles.concat([rect]), placements.concat([
                        { id: box.id, rect: rect, overflow: best.width < size.width && !box.wrap ? 'ellipsis' : 'none' }
                    ]));
                    if (result) return result;
                    if (unresolved) return null;
                }
            }
            return null;
        }
        var placements = search(0, input.obstacles.slice(), []);
        if (!placements && unresolved) return empty('needs-measurement', 'wrapped-height-required', unresolved);
        if (!placements) return empty('unfit', failure);
        // Keep the first allocator rule addressable in fixtures and future bug
        // reports. Trace data contains geometry only, never album text or URLs.
        var traceObstacles = input.obstacles.slice();
        var trace = placements.map(function (placement) {
            var item = ordered.find(function (candidate) { return candidate.id === placement.id; });
            var band = { x: stage.x, y: placement.rect.y, width: stage.width, height: placement.rect.height };
            var intervals = geometry.freeIntervals(stage, band, traceObstacles, input.gap);
            var traceEntry = {
                item: placement.id,
                rule: 'ALLOC-01',
                candidate: placement.rect.y === item.y ? 'preferred-row' : 'alternative-row',
                availableIntervals: intervals.map(function (range) { return [range.start, range.end]; }),
                chosen: placement.rect,
                reasonCodes: []
            };
            if (placement.rect.y !== item.y) traceEntry.reasonCodes.push('ROW_POSITION_CHANGED');
            if (placement.overflow === 'ellipsis') traceEntry.reasonCodes.push('TEXT_WIDTH_REDUCED');
            if (item.wrap && placement.rect.width < item.measurement.width) traceEntry.reasonCodes.push('TEXT_WRAPPED_TO_FIT');
            traceObstacles.push(placement.rect);
            return traceEntry;
        });
        return { status: 'ok', placements: placements, reason: 'placed', unresolvedMeasurements: [], trace: trace };
    }

    /** Choose the normal row, compact row, or row above a counter. */
    function computeActivityLayout(input) {
        if (!input || !geometry.validRect(input.host) || !geometry.validRect(input.counter) ||
                !geometry.validRect(input.normal) || !geometry.validRect(input.compact) ||
                typeof input.gap !== 'number' || !Number.isFinite(input.gap) || input.gap < 0) {
            return { status: 'invalid', reason: 'invalid-geometry' };
        }
        var host = input.host;
        var counter = input.counter;
        var gap = input.gap;
        function fits(rect) {
            return rect.x + rect.width + gap <= counter.x || rect.x >= counter.x + counter.width + gap;
        }
        function rowBottom(rect) {
            return host.y + host.height - (counter.y + counter.height) + (counter.height - rect.height) / 2;
        }
        if (fits(input.normal)) {
            return { status: 'ok', variant: 'normal', bottom: rowBottom(input.normal), reason: 'same-row' };
        }
        if (fits(input.compact)) {
            return { status: 'ok', variant: 'compact', bottom: rowBottom(input.compact), reason: 'compact-row' };
        }
        return { status: 'ok', variant: 'normal', bottom: host.y + host.height - counter.y + gap, reason: 'above-counter' };
    }

    return Object.freeze({ computeLayout: computeLayout, computeActivityLayout: computeActivityLayout });
}));
