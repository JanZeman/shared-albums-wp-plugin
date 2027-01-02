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

    /** Agreed minimum vertical space between an arrow and a button above or below it. */
    var ARROW_BUTTON_GAP = 6;
    // Arrows closer to another control than this count as touching it.
    var MIN_CONTROL_GAP = 4;

    /** Rounding tolerance: browser zoom never changes a layout decision. */
    var EPSILON = geometry.EPSILON;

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
                    (item.preferredRight !== undefined && !Number.isFinite(item.preferredRight)) ||
                    (item.maxWidth !== undefined && (!Number.isFinite(item.maxWidth) || item.maxWidth <= 0)) ||
                    (item.after !== undefined && (typeof item.after !== 'string' || !item.after || item.after === item.id)) ||
                    (item.allowVerticalShift !== undefined && typeof item.allowVerticalShift !== 'boolean') ||
                    (item.fixed !== undefined && typeof item.fixed !== 'boolean') ||
                    (item.lockX !== undefined && typeof item.lockX !== 'boolean') ||
                    (item.followAfter !== undefined && typeof item.followAfter !== 'boolean') ||
                    (item.edgeInset !== undefined && (!Number.isFinite(item.edgeInset) || item.edgeInset < 0)) ||
                    (item.group !== undefined && (typeof item.group !== 'string' || !item.group)) ||
                    (item.fullWidthShift !== undefined && (!Number.isFinite(item.fullWidthShift) || item.fullWidthShift < 0)) ||
                    (item.rowBand !== undefined && !geometry.validRect(Object.assign({ x: 0, width: 0 }, item.rowBand))) ||
                    (item.ellipsisFirst !== undefined && typeof item.ellipsisFirst !== 'boolean') ||
                    (item.ellipsisHeight !== undefined && (!Number.isFinite(item.ellipsisHeight) || item.ellipsisHeight <= 0)) ||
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
            // Text at the bottom moves up away from the bottom edge when
            // something blocks its row; top text only moves down.
            if (box.shiftUp) minimumY = stage.y;
            if (box.after !== undefined) {
                var previous = placements.find(function (placement) { return placement.id === box.after; });
                var below = previous.rect.y + previous.rect.height + input.gap;
                // A following line belongs directly below its predecessor, even
                // when that one moved up into the row of the buttons.
                if (box.followAfter) box = Object.assign({}, box, { y: below });
                minimumY = Math.max(box.y, below);
            } else if (box.rowBand) {
                // The first line may move up into the row of the buttons.
                minimumY = Math.min(box.y, box.rowBand.y + Math.min(0, (box.rowBand.height - size.height) / 2));
            }
            var rowHeights = [size.height];
            if (box.ellipsisFirst && Number.isFinite(box.ellipsisHeight) && box.ellipsisHeight < size.height) {
                rowHeights.push(box.ellipsisHeight);
            }
            // Some surfaces take room from text only, not from controls.
            var blocking = box.kind === 'control' ?
                obstacles.filter(function (obstacle) { return !obstacle.textOnly; }) : obstacles;
            var alternatives = (box.alternativeY || []).slice();
            if (box.allowVerticalShift) {
                blocking.forEach(function (obstacle) {
                    rowHeights.forEach(function (height) {
                        alternatives.push(obstacle.y + obstacle.height + input.gap);
                        alternatives.push(obstacle.y - height - input.gap);
                    });
                });
                alternatives.push(stage.y);
                rowHeights.forEach(function (height) { alternatives.push(stage.y + stage.height - height); });
                alternatives = alternatives.filter(function (y) {
                    return y >= stage.y - EPSILON && rowHeights.some(function (height) { return y + height <= stage.y + stage.height + EPSILON; });
                })
                    .sort(function (a, b) { return Math.abs(a - box.y) - Math.abs(b - box.y) || a - b; })
                    .filter(function (y, i, values) { return values.indexOf(y) === i; }).slice(0, 8);
            }
            var rows = [box.y].concat(alternatives);
            var groupY = null;
            if (box.group !== undefined) {
                var member = placements.find(function (placement) { return placement.group === box.group; });
                if (member) groupY = member.rect.y;
            }
            var lineHeight = Number.isFinite(box.ellipsisHeight) ? Math.min(box.ellipsisHeight, size.height) : size.height;
            var multiline = lineHeight < size.height * 0.7;
            var band = box.rowBand;
            if (band && groupY === null && !box.fixed) {
                // A single line sits vertically centered beside the controls of
                // its row; a box of two lines that fits fills the row's height.
                // Taller text starts at the top of the row.
                rows.unshift(multiline ? band.y : Math.max(stage.y, band.y + (band.height - size.height) / 2));
            }
            if (box.fixed) rows = [box.y];
            if (groupY !== null) rows = [groupY];
            rows = rows.filter(function (y, i, values) {
                return values.indexOf(y) === i;
            }).map(function (y) { return Math.max(y, minimumY); }).filter(function (y, i, values) { return values.indexOf(y) === i; });
            if ((box.fixed || groupY !== null) && rows.some(function (y) { return y !== (groupY !== null ? groupY : box.y); })) rows = [];
            // Clipping limits available space but must not move the stage's anchor.
            var center = input.stage.x + input.stage.width / 2;
            function candidatesAt(y) {
                var candidates = [];
                if (y < stage.y - EPSILON || !rowHeights.some(function (height) { return y + height <= stage.y + stage.height + EPSILON; })) return candidates;
                var heights = rowHeights.slice();
                // A box a little taller than the row gives up padding, down to
                // 1px above and below its text.
                var squeeze = Math.max(0, (box.verticalPadding || 0) - 2);
                if (band && multiline && y === band.y && size.height - squeeze <= band.height + EPSILON && box.ellipsisFirst !== true) heights = [band.height];
                heights.forEach(function (height) {
                    if (y + height > stage.y + stage.height + EPSILON) return;
                    // Controls only need to stay clear of each other; text keeps the gap.
                    // Text keeps its edge inset from the photo border, as buttons do.
                    var inset = Number.isFinite(box.edgeInset) ? Math.min(box.edgeInset, stage.width / 4) : 0;
                    var bounds = inset ? { x: stage.x + inset, y: stage.y, width: stage.width - 2 * inset, height: stage.height } : stage;
                    // Arrows keep the gap from a button above or below them; beside
                    // them they only need to stay clear.
                    // Arrows keep the full gap from buttons even when the text
                    // spacing has been reduced to make room.
                    var verticalGap = box.lockX ? Math.max(input.gap, ARROW_BUTTON_GAP) : 0;
                    var intervals = geometry.freeIntervals(bounds,
                        { x: bounds.x, y: y - verticalGap, width: bounds.width, height: height + 2 * verticalGap },
                        box.lockX ? blocking.map(function (obstacle) {
                            return { x: obstacle.x - MIN_CONTROL_GAP, y: obstacle.y,
                                width: obstacle.width + 2 * MIN_CONTROL_GAP, height: obstacle.height };
                        }) : blocking, box.lockX ? 0 : input.gap);
                    intervals.forEach(function (range) {
                        if (box.lockX) {
                            var lockedX = Number.isFinite(box.preferredX) ? box.preferredX :
                                Number.isFinite(box.preferredRight) ? box.preferredRight - size.width : null;
                            if (lockedX === null || lockedX < range.start - EPSILON ||
                                    lockedX + size.width > range.end + EPSILON) return;
                            candidates.push({ x: lockedX, y: y, width: size.width, height: height, edgeDistance: 0,
                                displacement: 0, fill: height !== size.height && height === (band && band.height) });
                            return;
                        }
                        var capacity = range.end - range.start;
                        if (box.anchor === 'center') {
                            // Centered text never leaves the center: it is cut on both
                            // sides alike, moves to another row or is not shown.
                            if (center < range.start - EPSILON || center > range.end + EPSILON) return;
                            capacity = 2 * Math.min(center - range.start, range.end - center);
                        }
                        var width = Math.min(size.width, capacity);
                        if (Number.isFinite(box.maxWidth)) width = Math.min(width, Math.max(box.minWidth, box.maxWidth));
                        if (width < size.width - EPSILON && box.anchor !== 'center') {
                            // Narrowed text keeps its authored edge inset instead of
                            // sliding into the surface edge to win a few pixels.
                            var insetCapacity = box.anchor === 'left' && Number.isFinite(box.preferredX) ?
                                range.end - Math.max(range.start, box.preferredX) :
                                box.anchor === 'right' && Number.isFinite(box.preferredRight) ?
                                    Math.min(range.end, box.preferredRight) - range.start : capacity;
                            if (insetCapacity >= box.minWidth && insetCapacity > 0) width = Math.min(width, insetCapacity);
                        }
                        if (width < box.minWidth - EPSILON || width <= 0) return;
                        var x;
                        if (box.anchor === 'center') {
                            x = center - width / 2;
                        } else if (Number.isFinite(box.preferredX)) {
                            x = Math.max(range.start, Math.min(box.preferredX, range.end - width));
                        } else if (box.anchor === 'right' && Number.isFinite(box.preferredRight)) {
                            // Keep the authored right edge when the box becomes narrower.
                            x = Math.max(range.start, Math.min(box.preferredRight - width, range.end - width));
                        } else {
                            x = box.anchor === 'left' ? range.start : range.end - width;
                        }
                        var edgeDistance = box.anchor === 'right' ? stage.x + stage.width - (x + width) : x - stage.x;
                        var displacement = box.anchor === 'center' ? 0 :
                            Number.isFinite(box.preferredX) ? Math.abs(x - box.preferredX) :
                            box.anchor === 'right' && Number.isFinite(box.preferredRight) ? Math.abs(x + width - box.preferredRight) : 0;
                        // A button may slide along its row to make room: next to its
                        // neighbour, or further as long as it stays on its own side.
                        if (box.fixed && displacement > size.width + input.gap &&
                                (box.anchor === 'left' ? x + width / 2 > center :
                                    box.anchor === 'right' ? x + width / 2 < center : false)) return;
                        candidates.push({ x: x, y: y, width: width, height: height, edgeDistance: edgeDistance,
                            displacement: displacement, fill: height !== size.height && height === (band && band.height) });
                    });
                });
                candidates.sort(function (a, b) {
                    return a.displacement - b.displacement || b.width - a.width || a.height - b.height ||
                        a.edgeDistance - b.edgeDistance || a.x - b.x;
                });
                return candidates;
            }
            var rowCandidates = rows.map(function (y) { return { y: y, candidates: candidatesAt(y) }; });
            if (Number.isFinite(box.fullWidthShift) && rowCandidates.length && rowCandidates[0].candidates.length) {
                // Moving a following line down a little beats cutting its text.
                var firstY = rowCandidates[0].y;
                // Full is the room the surface itself gives: wrapped text is longer than
                // that in one line, and still moves down to get all of it.
                var fullInset = Number.isFinite(box.edgeInset) ? Math.min(box.edgeInset, stage.width / 4) : 0;
                var wanted = Math.min(size.width, stage.width - 2 * fullInset,
                    Number.isFinite(box.maxWidth) ? Math.max(box.minWidth, box.maxWidth) : Infinity);
                var fullWidth = function (candidate) { return candidate.width >= wanted - EPSILON; };
                var findRow = function (accept) {
                    var found = rowCandidates.filter(function (row) {
                        return row.y > firstY && row.y - firstY <= box.fullWidthShift + EPSILON && row.candidates.some(accept);
                    }).sort(function (a, b) { return a.y - b.y; })[0];
                    if (found) return found;
                    // Rows directly below the obstacles that cut this line.
                    var below = obstacles.map(function (obstacle) { return obstacle.y + obstacle.height + input.gap; })
                        .filter(function (y) { return y > firstY && y - firstY <= box.fullWidthShift + EPSILON; })
                        .sort(function (a, b) { return a - b; });
                    for (var b = 0; b < below.length; b++) {
                        var candidatesBelow = candidatesAt(below[b]);
                        if (candidatesBelow.some(accept)) return { y: below[b], candidates: candidatesBelow };
                    }
                    return null;
                };
                var first = rowCandidates[0].candidates[0];
                var full = fullWidth(first) ? null : findRow(fullWidth);
                if (full) rowCandidates = [full].concat(rowCandidates.filter(function (row) { return row.y !== full.y; }));
            }
            if (!rowCandidates.length) failure = 'outside-stage';
            for (var rowIndex = 0; rowIndex < rowCandidates.length; rowIndex++) {
                var candidates = rowCandidates[rowIndex].candidates;
                if (!candidates.length) { failure = failure === 'search-limit' ? failure : 'no-readable-interval'; }
                for (var candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
                    var best = candidates[candidateIndex];
                    if (box.wrap && !box.ellipsisFirst && best.width < size.width - EPSILON &&
                            (!Number.isFinite(size.measuredAtWidth) || size.measuredAtWidth !== best.width)) {
                        if (!unresolved) unresolved = [{ id: box.id, width: best.width }];
                        return null;
                    }
                    var rect = { x: best.x, y: best.y, width: best.width, height: best.height };
                    var placement = { id: box.id, rect: rect,
                        overflow: best.width < size.width - EPSILON && (!box.wrap || box.ellipsisFirst) ? 'ellipsis' : 'none',
                        wrap: !!box.wrap && best.width < size.width - EPSILON && !box.ellipsisFirst };
                    if (box.group !== undefined) placement.group = box.group;
                    if (best.fill) placement.fill = true;
                    var result = search(index + 1, obstacles.concat([rect]), placements.concat([placement]));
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
            if (placement.overflow === 'ellipsis' && item.ellipsisFirst && placement.rect.y === item.y) {
                traceEntry.reasonCodes.push('TEXT_ELLIPSIZED_TO_PRESERVE_ROW');
            }
            if (placement.wrap) traceEntry.reasonCodes.push('TEXT_WRAPPED_TO_FIT');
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
            return rect.x + rect.width + gap <= counter.x + EPSILON ||
                rect.x >= counter.x + counter.width + gap - EPSILON;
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

    /** Classify a measured photo surface by its shorter side, never by viewport size. */
    function classifySurface(stage, controlsStyle) {
        if (!geometry.validRect(stage) || stage.width <= 0 || stage.height <= 0) {
            return { profile: 'unmeasured', minSide: null, maxControls: 0, allowText: false };
        }
        // A surface of exactly 80 or 200 px must not change class when zoom reports 199.99998.
        var minSide = Math.min(stage.width, stage.height) + EPSILON;
        // Keep the legacy Classic degradation thresholds unchanged. Modern
        // skins opt into the smaller target and typography zones below.
        if (controlsStyle === 'classic') {
            if (minSide < 48) return { profile: 'image-only', minSide: minSide, maxControls: 0, allowText: false };
            if (minSide < 80) return { profile: 'essential', minSide: minSide, maxControls: 1, allowText: false };
            if (minSide < 120) return { profile: 'minimal', minSide: minSide, maxControls: 3, allowText: true };
            if (minSide < 200) return { profile: 'compact', minSide: minSide, maxControls: 5, allowText: true };
            return { profile: 'full', minSide: minSide, maxControls: Infinity, allowText: true };
        }
        if (minSide < 24) return { profile: 'image-only', minSide: minSide, maxControls: 0,
            allowControls: false, allowText: false };
        if (minSide < 40) return { profile: 'micro', minSide: minSide, maxControls: 1, allowText: false,
            controlSize: 24, glyphSize: 12, fontSize: null };
        if (minSide < 80) return { profile: 'small', minSide: minSide, maxControls: 3, allowText: true,
            controlSize: 28, glyphSize: 14, fontSize: 11 };
        if (minSide < 120) return { profile: 'compact', minSide: minSide, maxControls: 3, allowText: true,
            controlSize: 32, glyphSize: 16, fontSize: 12 };
        if (minSide < 200) return { profile: 'compact', minSide: minSide, maxControls: 5, allowText: true };
        return { profile: 'full', minSide: minSide, maxControls: Infinity, allowText: true };
    }

    /** Pinned controls first, then fullscreen/lightbox, then the arrows, then the rest. */
    function controlRank(control) {
        if (control.pinned) return 3;
        // The viewer has large arrows of its own, so the way into it matters more.
        if (control.priority >= 100) return 2;
        return control.role === 'arrow' || control.group === 'arrows' ? 1 : 0;
    }

    /**
     * Ids of the controls that stay on a small surface, most important first. A group
     * (both arrows) stays or goes as a whole, because one lonely arrow helps nobody.
     */
    function retainedControls(controls, maxControls) {
        var retained = new Set();
        for (var i = 0; i < controls.length; i++) {
            var control = controls[i];
            if (retained.has(control.id)) continue;
            var members = control.group === undefined ? [control] : controls.filter(function (item) {
                return item.group === control.group;
            });
            // A group that cannot fit must not prevent a smaller, lower-priority
            // control from using an otherwise empty slot.
            // The way into the viewer and the arrows are not counted out: they stay
            // wherever they physically fit.
            var keep = control.pinned || (maxControls > 0 && controlRank(control) > 0);
            if (retained.size + members.length > maxControls && !keep) continue;
            members.forEach(function (item) { retained.add(item.id); });
        }
        return retained;
    }

    /**
     * Try the authored layout first, then apply adapter-supplied reversible
     * degradations in order. This core only consumes measurements and returns
     * effective state; it never mutates the requested configuration or DOM.
     */
    function computeProgressiveLayout(input) {
        if (!input || (input.degradationSteps !== undefined && !Array.isArray(input.degradationSteps)) ||
                (input.degradationSteps && input.degradationSteps.length > 32)) {
            return { status: 'invalid', reason: 'invalid-degradation-steps', placements: [], trace: [] };
        }
        var steps = input.degradationSteps || [];
        var declaredStepIds = new Set();
        for (var declaredIndex = 0; declaredIndex < steps.length; declaredIndex++) {
            var declared = steps[declaredIndex];
            if (!declared || typeof declared.id !== 'string' || !declared.id || declaredStepIds.has(declared.id) ||
                    !Array.isArray(declared.changes) || declared.changes.length > 64 ||
                    (declared.gap !== undefined && (!Number.isFinite(declared.gap) || declared.gap < 0))) {
                return { status: 'invalid', reason: 'invalid-degradation-step', placements: [], trace: [] };
            }
            declaredStepIds.add(declared.id);
        }
        var shapeCheck = computeLayout({ stage: input.stage, visibleRect: input.visibleRect,
            obstacles: input.obstacles, items: input.items, gap: input.gap });
        if (shapeCheck.status === 'invalid') return shapeCheck;
        var profile = classifySurface(input.stage, input.controlsStyle);
        var profileHidden = [];
        var eligibleItems = Array.isArray(input.items) ? input.items.slice() : [];
        if (profile.profile !== 'unmeasured') {
            if (profile.allowControls === false) {
                eligibleItems = eligibleItems.filter(function (item) {
                    if (item.kind === 'control') { profileHidden.push(item.id); return false; }
                    return true;
                });
            }
            if (!profile.allowText) {
                eligibleItems = eligibleItems.filter(function (item) {
                    if (item.kind === 'info') { profileHidden.push(item.id); return false; }
                    return true;
                });
            }
            if (Number.isFinite(profile.maxControls)) {
                var controls = eligibleItems.filter(function (item) { return item.kind === 'control'; })
                    .sort(function (a, b) { return controlRank(b) - controlRank(a) || (b.priority || 0) - (a.priority || 0) ||
                        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
                var retained = retainedControls(controls, profile.maxControls);
                eligibleItems = eligibleItems.filter(function (item) {
                    if (item.kind === 'control' && !retained.has(item.id) && !item.pinned) { profileHidden.push(item.id); return false; }
                    return true;
                });
            }
        }
        if (profile.profile !== 'unmeasured') {
            // Controls never leave their authored place. When they cannot all
            // stay without touching each other, drop the least important ones
            // (a group such as both arrows together) before touching any text.
            var controlCheck = function () {
                return computeLayout({ stage: input.stage, visibleRect: input.visibleRect, obstacles: input.obstacles,
                    items: eligibleItems.filter(function (item) { return item.kind === 'control'; })
                        .map(function (item) { var copy = Object.assign({}, item); delete copy.after; return copy; }),
                    gap: input.gap });
            };
            var controlResult = controlCheck();
            if (controlResult.status === 'unfit') {
                // Before anything is dropped, place the arrows first, so that a
                // top button can slide along its row out of their way.
                var authored = eligibleItems;
                eligibleItems = eligibleItems.map(function (item) {
                    return item.kind === 'control' && item.group === 'arrows' ?
                        Object.assign({}, item, { order: -1 + item.order * 0.001 }) : item;
                });
                controlResult = controlCheck();
                if (controlResult.status === 'unfit') {
                    eligibleItems = authored;
                    controlResult = controlCheck();
                }
            }
            while (controlResult.status === 'unfit') {
                var removable = eligibleItems.filter(function (item) { return item.kind === 'control' && !item.pinned; })
                    .sort(function (a, b) { return controlRank(a) - controlRank(b) || (a.priority || 0) - (b.priority || 0) ||
                        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
                if (!removable.length) break;
                var victim = removable[0];
                // Arrows that do not fit even on their own go first, so that
                // they never take a button with them for nothing.
                var pair = eligibleItems.filter(function (item) {
                    return item.kind === 'control' && (item.group === 'arrows' || item.pinned);
                });
                var arrow = removable.find(function (item) { return item.group === 'arrows'; });
                if (arrow && computeLayout({ stage: input.stage, visibleRect: input.visibleRect, obstacles: input.obstacles,
                        items: pair, gap: input.gap }).status === 'unfit') victim = arrow;
                eligibleItems = eligibleItems.filter(function (item) {
                    var drop = item.id === victim.id || (victim.group !== undefined && item.group === victim.group && !item.pinned);
                    if (drop) profileHidden.push(item.id);
                    return !drop;
                });
                controlResult = controlCheck();
            }
        }
        var eligibleIds = new Set(eligibleItems.map(function (item) { return item.id; }));
        eligibleItems = eligibleItems.map(function (item) {
            var after = item.after;
            while (after !== undefined && !eligibleIds.has(after)) {
                var predecessor = input.items.find(function (candidate) { return candidate.id === after; });
                after = predecessor ? predecessor.after : undefined;
            }
            if (after === item.after) return item;
            var relinked = Object.assign({}, item);
            if (after === undefined) delete relinked.after;
            else relinked.after = after;
            return relinked;
        });
        var base = { stage: input.stage, visibleRect: input.visibleRect, obstacles: input.obstacles,
            items: eligibleItems, gap: input.gap };
        var result = computeLayout(base);
        if (result.status === 'ok') return Object.assign({}, result, { profile: profile, degraded: [], hidden: profileHidden });
        if (profile.profile === 'unmeasured') return result;

        var ids = new Set();
        var current = { stage: base.stage, visibleRect: base.visibleRect, obstacles: base.obstacles,
            items: base.items.map(function (item) { return Object.assign({}, item,
                { measurement: Object.assign({}, item.measurement) }); }), gap: base.gap };
        // Profile filtering may already suppress an item that later degradation
        // steps still reference. Treat those known, already-hidden items as
        // completed changes, while continuing to reject unknown IDs.
        var knownItemIds = new Set(input.items.map(function (item) { return item.id; }));
        var applied = [];
        var hidden = profileHidden.slice();
        for (var s = 0; s < steps.length; s++) {
            var step = steps[s];
            if (!step || typeof step.id !== 'string' || !step.id || ids.has(step.id) ||
                    !Array.isArray(step.changes) || step.changes.length > 64 ||
                    (step.gap !== undefined && (!Number.isFinite(step.gap) || step.gap < 0))) {
                return { status: 'invalid', reason: 'invalid-degradation-step', placements: [], trace: [] };
            }
            ids.add(step.id);
            var nextItems = current.items.slice();
            var nextHidden = hidden.slice();
            var valid = true;
            for (var c = 0; c < step.changes.length; c++) {
                var change = step.changes[c];
                if (!change || typeof change.item !== 'string' || !change.item) { valid = false; break; }
                var index = nextItems.findIndex(function (item) { return item.id === change.item; });
                if (index < 0) {
                    if (knownItemIds.has(change.item) && nextHidden.indexOf(change.item) >= 0) continue;
                    valid = false; break;
                }
                if (change.kind === 'hide') {
                    if (nextItems[index].pinned) continue;
                    var removed = nextItems.splice(index, 1)[0];
                    nextHidden.push(change.item);
                    // A box stacked below a hidden one now follows that box's own
                    // predecessor instead of making the whole layout invalid.
                    nextItems = nextItems.map(function (item) {
                        if (item.after !== removed.id) return item;
                        var relinked = Object.assign({}, item);
                        if (removed.after === undefined) delete relinked.after;
                        else relinked.after = removed.after;
                        return relinked;
                    });
                } else if (change.kind === 'resize' && change.measurement &&
                        change.measurement.state === 'known' && Number.isFinite(change.measurement.width) &&
                        change.measurement.width > 0 && Number.isFinite(change.measurement.height) &&
                        change.measurement.height > 0 && Number.isFinite(change.minWidth) && change.minWidth >= 0) {
                    nextItems[index] = Object.assign({}, nextItems[index], { minWidth: change.minWidth,
                        measurement: Object.assign({}, change.measurement),
                        wrap: change.wrap === undefined ? nextItems[index].wrap : !!change.wrap });
                } else { valid = false; break; }
            }
            if (!valid) return { status: 'invalid', reason: 'invalid-degradation-change', placements: [], trace: [] };
            current = { stage: current.stage, visibleRect: current.visibleRect, obstacles: current.obstacles,
                items: nextItems, gap: step.gap === undefined ? current.gap : step.gap };
            hidden = nextHidden;
            applied.push(step.id);
            result = computeLayout(current);
            if (result.status === 'ok') return Object.assign({}, result, { profile: profile,
                degraded: applied, hidden: hidden });
            if (result.status === 'invalid' || result.status === 'needs-measurement') return result;
        }
        return Object.assign({}, result, { profile: profile, degraded: applied, hidden: hidden });
    }

    return Object.freeze({ computeLayout: computeLayout, computeActivityLayout: computeActivityLayout,
        classifySurface: classifySurface, computeProgressiveLayout: computeProgressiveLayout });
}));
