#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generate } from './cases.mjs';
import { RUN_LEVELS, selectRunLevel } from './profiles.mjs';

const require = createRequire(import.meta.url);
const engine = require('../../assets/js/layout/layout-engine.js');
const DEFAULT_SEED = 20261216;
const DEFAULT_RANDOM_COUNT = 1000;
const MAX_SYNTHETIC_MEASUREMENT_PASSES = 32;
const EPSILON = 1e-7;

const TEXT_LENGTHS = Object.freeze({ short: 5, normal: 30, long: 83, unbreakable: 144, unicode: 44 });
const STYLE_CONTROL_SIZES = Object.freeze({ classic: 32, soft: 44, circular: 48, outline: 44 });
const FIXTURE_PHOTO_RATIOS = Object.freeze([1.5, 2 / 3, 1, 16 / 9, 1.5, 2 / 3, 1, 16 / 9]);
const GALLERY_ROW_HEIGHT = 200;
const GALLERY_GAP = 4;

function parseArgs(args) {
    const options = { level: 'smoke', seed: DEFAULT_SEED, random: DEFAULT_RANDOM_COUNT, corpus: 'quick', limit: 0, out: '' };
    for (let index = 0; index < args.length; index++) {
        const name = args[index];
        if (!name.startsWith('--')) throw new Error(`Unexpected argument: ${name}`);
        const key = name.slice(2);
        if (!['level', 'seed', 'random', 'corpus', 'limit', 'out'].includes(key)) throw new Error(`Unknown option: ${name}`);
        const value = args[++index];
        if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for ${name}`);
        options[key] = value;
    }
    for (const key of ['seed', 'random', 'limit']) {
        if (typeof options[key] === 'string') options[key] = Number(options[key]);
        if (!Number.isSafeInteger(options[key]) || options[key] < 0) throw new Error(`Invalid --${key}`);
    }
    if (!Object.hasOwn(RUN_LEVELS, options.level)) throw new Error(`Invalid --level. Choose ${Object.keys(RUN_LEVELS).join('|')}.`);
    if (!['quick', 'deep'].includes(options.corpus)) throw new Error('Invalid --corpus. Choose quick|deep.');
    return options;
}

function textMetrics(testCase, width) {
    const chars = TEXT_LENGTHS[testCase.text] ?? TEXT_LENGTHS.normal;
    const font = testCase.font;
    const averageGlyph = testCase.family === 'monospace' ? 0.61 : testCase.family === 'serif' ? 0.54 : 0.52;
    const contentWidth = Math.max(1, chars * font * averageGlyph);
    const padding = Math.max(8, Math.round(font * 0.8));
    const lineHeight = Math.max(10, Math.round(font * 1.25));
    const lines = testCase.wrap ? Math.max(1, Math.ceil(contentWidth / Math.max(1, width - padding * 2))) : 1;
    return {
        width: Math.min(width, Math.ceil(contentWidth + padding * 2)),
        height: Math.max(lineHeight + padding, lines * lineHeight + padding * 2),
    };
}

function controlItem(id, size, priority, anchor, x, y, order, options = {}) {
    return {
        id,
        kind: 'control',
        priority,
        anchor,
        preferredX: x,
        y,
        order,
        minWidth: Math.min(size, 24),
        wrap: false,
        allowVerticalShift: true,
        measurement: { state: 'known', width: size, height: size },
        ...options,
    };
}

function infoItem(id, label, priority, y, order, testCase, stage, after) {
    const textWidth = Math.ceil((TEXT_LENGTHS[testCase.text] ?? TEXT_LENGTHS.normal) * testCase.font *
        (testCase.family === 'monospace' ? 0.61 : testCase.family === 'serif' ? 0.54 : 0.52));
    const maxWidth = Math.max(32, Math.min(stage.width - 16, stage.width * 0.88));
    const width = Math.max(32, Math.min(maxWidth, textWidth + Math.max(16, testCase.font * 1.6)));
    const measurement = textMetrics(testCase, width);
    measurement.measuredAtWidth = measurement.width;
    return {
        id,
        kind: 'info',
        label,
        priority,
        anchor: 'center',
        y,
        order,
        minWidth: Math.min(80, width),
        wrap: testCase.wrap,
        allowVerticalShift: true,
        measurement: { state: 'known', ...measurement },
        ...(after ? { after } : {}),
    };
}

function estimatedInlineSize(testCase) {
    const width = Math.max(1, Math.min(testCase.width, testCase.screen[0] - 48));
    const scale = width / testCase.width;
    return { width, height: testCase.height * scale };
}

function justifiedTileSizes(width, testCase) {
    const rows = [];
    let row = [];
    let rowWidth = 0;
    for (const ratio of FIXTURE_PHOTO_RATIOS) {
        const photoWidth = GALLERY_ROW_HEIGHT * ratio;
        const gapBefore = row.length ? GALLERY_GAP : 0;
        const widthWithPhoto = rowWidth + gapBefore + photoWidth;
        if (row.length && widthWithPhoto > width && widthWithPhoto - width > width - rowWidth) {
            rows.push(row);
            row = [];
            rowWidth = 0;
        }
        row.push({ ratio, width: photoWidth });
        rowWidth += (row.length > 1 ? GALLERY_GAP : 0) + photoWidth;
    }
    if (row.length) rows.push(row);

    const rowCount = Math.max(1, Math.min(testCase.galleryRows ?? 2, rows.length));
    return rows.slice(0, rowCount).flatMap(items => {
        const naturalWidth = items.reduce((total, item) => total + item.width, 0) + GALLERY_GAP * (items.length - 1);
        const scale = width / Math.max(1, naturalWidth);
        return items.map(item => ({ width: item.width * scale, height: GALLERY_ROW_HEIGHT }));
    });
}

function estimatedTileSizes(testCase) {
    const root = estimatedInlineSize(testCase);
    if (testCase.mode === 'carousel') {
        const viewportWidth = testCase.screen[0];
        const slidesPerView = viewportWidth >= 1024 ? 3 : 2;
        const gap = viewportWidth >= 1024 ? 20 : viewportWidth >= 640 ? 15 : 10;
        const width = Math.max(1, (root.width - gap * (slidesPerView - 1)) / slidesPerView);
        return [{ width, height: root.height }];
    }
    if (testCase.galleryLayout === 'justified') return justifiedTileSizes(root.width, testCase);
    const columns = Math.max(1, testCase.columns);
    const width = Math.max(1, (root.width - GALLERY_GAP * (columns - 1)) / columns);
    return [{ width, height: width * 0.75 }];
}

function buildModelInput(testCase, context, tileSize) {
    const screen = { width: testCase.screen[0], height: testCase.screen[1] };
    const viewer = context === 'viewer';
    const tile = context === 'tile';
    const inlineSize = estimatedInlineSize(testCase);
    const size = tile ? tileSize : viewer
        ? { width: testCase.width, height: testCase.height }
        : inlineSize;
    const stage = {
        x: viewer ? (screen.width - size.width) / 2 : 0,
        y: viewer ? (screen.height - size.height) / 2 : 0,
        width: size.width,
        height: size.height,
    };
    const visibleRect = viewer ? { x: 0, y: 0, width: screen.width, height: screen.height } : undefined;
    const edge = Math.min(8, Math.max(2, Math.floor(Math.min(stage.width, stage.height) / 12)));
    const controlSize = Math.min(STYLE_CONTROL_SIZES[testCase.style] ?? 44, Math.max(18, stage.width / 3));
    const obstacles = [];

    if (testCase.mosaic !== 'none') {
        const rail = Math.max(12, Math.round(Math.min(stage.width, stage.height) * 0.16));
        if (testCase.mosaic === 'top') obstacles.push({ x: stage.x, y: stage.y, width: stage.width, height: rail });
        if (testCase.mosaic === 'bottom') obstacles.push({ x: stage.x, y: stage.y + stage.height - rail, width: stage.width, height: rail });
        if (testCase.mosaic === 'left') obstacles.push({ x: stage.x, y: stage.y, width: rail, height: stage.height });
        if (testCase.mosaic === 'right') obstacles.push({ x: stage.x + stage.width - rail, y: stage.y, width: rail, height: stage.height });
    }

    const items = [];
    let order = 0;
    let leftOffset = edge;
    let rightOffset = edge;
    const topY = stage.y + edge;
    const bottomY = stage.y + stage.height - edge - Math.max(18, Math.round(testCase.font * 1.8));
    const midY = stage.y + (stage.height - controlSize) / 2;

    const tileControls = tile || (viewer && testCase.mode !== 'slider');
    const sliderControls = viewer || (context === 'root' && testCase.mode === 'slider');
    if ((tileControls || sliderControls) && (testCase.actions & 1)) {
        items.push(controlItem('action.external', controlSize, 55, 'left', stage.x + leftOffset, topY, order++));
        leftOffset += controlSize + edge;
    }
    if ((tileControls || sliderControls) && (testCase.actions & 2)) {
        items.push(controlItem('action.download', controlSize, 65, 'left', stage.x + leftOffset, topY, order++));
        leftOffset += controlSize + edge;
    }
    if ((tileControls || sliderControls) && testCase.expand !== 'none') {
        items.push(controlItem('action.open', controlSize, 100, 'right', stage.x + stage.width - rightOffset - controlSize, topY, order++));
        rightOffset += controlSize + edge;
    }
    if ((tileControls || sliderControls) && testCase.expand === 'both') {
        items.push(controlItem('action.fullscreen', controlSize, 75, 'right', stage.x + stage.width - rightOffset - controlSize, topY, order++));
        rightOffset += controlSize + edge;
    }
    const rootControls = context === 'root' && ['slider', 'carousel'].includes(testCase.mode);
    if ((viewer || rootControls) && testCase.navigation && ['slider', 'carousel'].includes(testCase.mode)) {
        items.push(controlItem('action.prev', controlSize, 85, 'left', stage.x + edge, midY, order++));
        items.push(controlItem('action.next', controlSize, 85, 'right', stage.x + stage.width - edge - controlSize, midY, order++));
    }
    if ((viewer || rootControls) && ['slider', 'carousel'].includes(testCase.mode)) {
        const counterWidth = Math.min(stage.width * 0.6, Math.max(42, testCase.font * 5));
        items.push({ id: 'action.counter', kind: 'control', priority: 60, anchor: 'center', y: bottomY, order: order++,
            minWidth: Math.min(32, counterWidth), wrap: false, allowVerticalShift: true,
            measurement: { state: 'known', width: counterWidth, height: Math.max(18, testCase.font * 1.8) } });
    }
    if ((viewer || rootControls) && testCase.slideshow !== 'disabled' && ['slider', 'carousel'].includes(testCase.mode)) {
        items.push(controlItem('action.play-pause', controlSize, 50, 'center', undefined, bottomY, order++));
    }

    const boxSpecs = [
        { bit: 1, id: 'info.top', priority: 80, y: topY, label: 'top' },
        { bit: 2, id: 'info.top-secondary', priority: 50, y: topY, label: 'top-secondary' },
        ...(testCase.mode !== 'gallery' ? [{ bit: 4, id: 'info.bottom', priority: 30, y: bottomY, label: 'bottom' }] : []),
    ];
    let previousTop;
    const includesPhotoInfo = tile || viewer || (context === 'root' && testCase.mode === 'slider');
    for (const box of (includesPhotoInfo ? boxSpecs : [])) {
        if (!(testCase.boxes & box.bit)) continue;
        const item = infoItem(box.id, box.label, box.priority, box.y, order++, testCase, stage,
            box.label === 'top-secondary' ? previousTop : undefined);
        items.push(item);
        if (box.label === 'top') previousTop = box.id;
    }

    const degradationSteps = [
        { id: 'reduce-spacing-1', gap: 4, changes: [] },
        { id: 'reduce-spacing-2', gap: 2, changes: [] },
    ];
    const infoItems = items.filter(item => item.kind === 'info');
    for (const ratio of [0.8, 0.6]) {
        const changes = infoItems.map(item => {
            const width = Math.max(24, Math.floor(item.measurement.width * ratio));
            if (width >= item.measurement.width) return null;
            const measured = textMetrics(testCase, width);
            return { kind: 'resize', item: item.id, minWidth: Math.min(item.minWidth, 24),
                measurement: { state: 'known', ...measured, measuredAtWidth: width }, wrap: true };
        }).filter(Boolean);
        if (changes.length) degradationSteps.push({ id: `compact-information-${Math.round(ratio * 100)}`, changes });
    }
    for (const item of infoItems.slice().sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))) {
        degradationSteps.push({ id: `hide-${item.id}`, changes: [{ kind: 'hide', item: item.id }] });
    }
    const nonPrimaryControls = items.filter(item => item.kind === 'control')
        .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    for (const item of nonPrimaryControls.slice(0, Math.max(0, nonPrimaryControls.length - 1))) {
        degradationSteps.push({ id: `hide-${item.id}`, changes: [{ kind: 'hide', item: item.id }] });
    }
    degradationSteps.push({ id: 'image-only', changes: items.map(item => ({ kind: 'hide', item: item.id })) });

    return { stage, ...(visibleRect ? { visibleRect } : {}), obstacles, items, gap: 6,
        controlsStyle: testCase.style, degradationSteps };
}

function gapForResult(result) {
    if (result.degraded?.includes('reduce-spacing-2')) return 2;
    if (result.degraded?.includes('reduce-spacing-1')) return 4;
    return 6;
}

function computeWithSyntheticMeasurements(input, testCase) {
    const unresolved = new Set();
    // Synthetic widths are resolved one request at a time; this is not the
    // browser adapter's DOM measurement loop and needs its own convergence cap.
    for (let pass = 0; pass < MAX_SYNTHETIC_MEASUREMENT_PASSES; pass++) {
        const result = engine.computeProgressiveLayout(input);
        if (result.status !== 'needs-measurement' || !result.unresolvedMeasurements?.length) return result;
        for (const request of result.unresolvedMeasurements) {
            if (!Number.isFinite(request.width) || request.width <= 0) return result;
            const key = `${request.id}:${request.width}`;
            if (unresolved.has(key)) return { ...result, status: 'unfit', reason: 'measurement-cycle' };
            unresolved.add(key);
            const item = input.items.find(candidate => candidate.id === request.id);
            if (!item) return result;
            const measurement = textMetrics(testCase, request.width);
            measurement.measuredAtWidth = request.width;
            item.measurement = { state: 'known', ...measurement };
            for (const step of input.degradationSteps) {
                for (const change of step.changes) {
                    if (change.kind === 'resize' && change.item === request.id) {
                        change.measurement = { state: 'known', ...measurement };
                    }
                }
            }
        }
    }
    return { status: 'unfit', reason: 'measurement-limit' };
}

function effectiveStage(stage, visibleRect) {
    if (!visibleRect) return stage;
    const x = Math.max(stage.x, visibleRect.x);
    const y = Math.max(stage.y, visibleRect.y);
    const right = Math.min(stage.x + stage.width, visibleRect.x + visibleRect.width);
    const bottom = Math.min(stage.y + stage.height, visibleRect.y + visibleRect.height);
    return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

function hasGap(a, b, gap) {
    return a.x + a.width + gap <= b.x + EPSILON || b.x + b.width + gap <= a.x + EPSILON ||
        a.y + a.height + gap <= b.y + EPSILON || b.y + b.height + gap <= a.y + EPSILON;
}

function validateResult(input, result) {
    if (result.status === 'fallback') {
        assert.deepEqual(result.placements, [], 'Image-only fallback must not retain overlay placements');
        const hidden = new Set(result.hidden);
        assert.equal(hidden.size, result.hidden.length, 'Fallback hidden item IDs must be unique');
        for (const item of input.items) {
            assert.ok(hidden.has(item.id) || item.pinned, `Fallback left an overlay item visible: ${item.id}`);
        }
        return;
    }
    assert.equal(result.status, 'ok', `Expected a complete plan, got ${result.status}:${result.reason}`);
    const stage = effectiveStage(input.stage, input.visibleRect);
    const gap = gapForResult(result);
    const itemIds = new Set(input.items.map(item => item.id));
    const hiddenIds = new Set(result.hidden ?? []);
    assert.equal(hiddenIds.size, (result.hidden ?? []).length, 'Hidden item IDs must be unique');
    for (const id of hiddenIds) assert.ok(itemIds.has(id), `Unknown hidden item ${id}`);
    for (const placement of result.placements) {
        assert.ok(itemIds.has(placement.id), `Unknown placement ${placement.id}`);
        assert.ok(!hiddenIds.has(placement.id), `Item ${placement.id} is both placed and hidden`);
        const rect = placement.rect;
        assert.ok(rect.width > 0 && rect.height > 0, `Zero-size placement ${placement.id}`);
        assert.ok(rect.x >= stage.x - EPSILON && rect.y >= stage.y - EPSILON, `Placement ${placement.id} starts outside stage`);
        assert.ok(rect.x + rect.width <= stage.x + stage.width + EPSILON, `Placement ${placement.id} exceeds stage width`);
        assert.ok(rect.y + rect.height <= stage.y + stage.height + EPSILON, `Placement ${placement.id} exceeds stage height`);
        for (const obstacle of input.obstacles) assert.ok(hasGap(rect, obstacle, gap), `Placement ${placement.id} collides with an obstacle`);
    }
    for (let left = 0; left < result.placements.length; left++) {
        for (let right = left + 1; right < result.placements.length; right++) {
            assert.ok(hasGap(result.placements[left].rect, result.placements[right].rect, gap),
                `Placements ${result.placements[left].id} and ${result.placements[right].id} overlap`);
        }
    }
}

export function evaluateCase(testCase) {
    const contexts = [];
    if (testCase.mode === 'slider' || testCase.mode === 'carousel') contexts.push({ context: 'root' });
    if (testCase.mode === 'gallery' || testCase.mode === 'carousel') {
        for (const tileSize of estimatedTileSizes(testCase)) contexts.push({ context: 'tile', tileSize });
    }
    if (testCase.path !== 'inline') contexts.push({ context: 'viewer' });

    const surfaces = contexts.map(({ context, tileSize }) => {
        const input = buildModelInput(testCase, context, tileSize);
        const planned = computeWithSyntheticMeasurements(input, testCase);
        const result = ['unfit', 'needs-measurement'].includes(planned.status)
            ? { status: 'fallback', profile: engine.classifySurface(input.stage), degraded: ['safe-image-only-fallback'],
                hidden: input.items.filter(item => !item.pinned).map(item => item.id), placements: [], reason: planned.reason }
            : planned;
        validateResult(input, result);
        const profile = result.profile ?? engine.classifySurface(input.stage);
        const sizeAdjustmentRequired = testCase.style !== 'classic' && Number.isFinite(profile.controlSize) && input.items.length > 0;
        return { context, stage: input.stage, profile: result.profile?.profile ?? 'unknown', status: result.status,
            degraded: result.degraded ?? [], hidden: result.hidden ?? [],
            sizeAdjustmentRequired,
            placements: result.placements.map(({ id, rect, overflow, wrap }) => ({ id, rect, overflow, wrap })) ,
            reason: result.reason };
    });
    const hidden = surfaces.flatMap(surface => surface.hidden.map(id => `${surface.context}:${id}`));
    const degraded = surfaces.flatMap(surface => surface.degraded.map(id => `${surface.context}:${id}`));
    const placements = surfaces.flatMap(surface => surface.placements.map(item => ({ ...item, context: surface.context })));
    const fallback = surfaces.some(surface => surface.status === 'fallback');
    return {
        id: testCase.id,
        group: testCase.group,
        style: testCase.style,
        mode: testCase.mode,
        path: testCase.path,
        size: [testCase.width, testCase.height],
        profile: surfaces.find(surface => surface.profile !== 'unknown')?.profile ?? 'unknown',
        status: fallback ? 'fallback' : 'ok',
        degraded,
        hidden,
        warningRequired: hidden.length > 0 || surfaces.some(surface => surface.sizeAdjustmentRequired),
        placements,
        surfaces,
        reason: surfaces.find(surface => surface.reason)?.reason,
    };
}

export function runModel(options = {}) {
    const seed = options.seed ?? DEFAULT_SEED;
    const randomCount = options.random ?? DEFAULT_RANDOM_COUNT;
    const corpus = options.corpus ?? 'quick';
    const level = options.level ?? 'smoke';
    const limit = options.limit ?? 0;
    const manifest = generate(seed, randomCount, corpus);
    const selected = selectRunLevel(manifest, level);
    const cases = limit ? selected.cases.slice(0, limit) : selected.cases;
    if (!cases.length) throw new Error('The selected model profile contains no cases');
    const started = process.hrtime.bigint();
    const rows = cases.map(testCase => {
        try { return evaluateCase(testCase); }
        catch (error) {
            return { id: testCase.id, group: testCase.group, style: testCase.style, mode: testCase.mode,
                path: testCase.path, size: [testCase.width, testCase.height], status: 'invalid',
                warningRequired: false, placements: [], hidden: [], degraded: [], reason: error.message };
        }
    });
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    const summary = {
        runner: 'layout-engine-model',
        modelVersion: 2,
        level,
        cases: rows.length,
        sourceCases: manifest.cases.length,
        completePlans: rows.filter(row => row.status === 'ok').length,
        safeFallbacks: rows.filter(row => row.status === 'fallback').length,
        validLayouts: rows.filter(row => ['ok', 'fallback'].includes(row.status)).length,
        invalidLayouts: rows.filter(row => !['ok', 'fallback'].includes(row.status)).length,
        warningRequired: rows.filter(row => row.warningRequired).length,
        casesByProfile: Object.fromEntries([...new Set(rows.map(row => row.profile))].sort().map(profile =>
            [profile, rows.filter(row => row.profile === profile).length])),
        elapsedMs: Math.round(elapsedMs),
        casesPerSecond: Math.round(rows.length / Math.max(elapsedMs / 1000, 0.001)),
        caseSetHash: createHash('sha256').update(rows.map(row => row.id).join('\n')).digest('hex'),
        resultHash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
        failures: rows.filter(row => !['ok', 'fallback'].includes(row.status)).slice(0, 20).map(row => ({ id: row.id, reason: row.reason })),
        safeFallbackExamples: rows.filter(row => row.status === 'fallback').slice(0, 20).map(row => ({ id: row.id, reason: row.reason })),
        scope: 'Deterministic synthetic geometry passed to production layout-engine.js; no WordPress, browser, CSS measurement, or rendered warning verification.',
    };
    return { summary, rows };
}

function main(args) {
    const options = parseArgs(args);
    const { summary, rows } = runModel(options);
    const report = { summary, cases: rows };
    if (options.out) {
        mkdirSync(dirname(options.out), { recursive: true });
        writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
    }
    console.log(JSON.stringify(summary, null, 2));
    if (summary.invalidLayouts > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try { main(process.argv.slice(2)); }
    catch (error) { console.error(`Layout engine model failed: ${error.message}`); process.exitCode = 1; }
}
