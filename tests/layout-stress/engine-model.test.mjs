import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { generate } from './cases.mjs';
import { evaluateCase, runModel } from './engine-model.mjs';

const browserPilot = JSON.parse(readFileSync(new URL('./fixtures/engine-model-browser-pilot.json', import.meta.url), 'utf8'));

test('model evaluates generated cases with a complete deterministic plan', () => {
    const testCase = generate(20261216, 0, 'quick').cases.find(candidate =>
        candidate.style === 'outline' && candidate.mode === 'gallery' && candidate.width === 160 && candidate.boxes === 7);
    assert.ok(testCase);
    const first = evaluateCase(testCase);
    const second = evaluateCase(testCase);
    assert.equal(first.status, 'ok');
    assert.deepEqual(first, second);
    assert.equal(first.warningRequired, first.hidden.length > 0);
});

test('small model run reports a stable case and result hash', () => {
    const options = { seed: 20261216, random: 1000, corpus: 'quick', level: 'smoke', limit: 20 };
    const first = runModel(options).summary;
    const second = runModel(options).summary;
    assert.equal(first.cases, 20);
    assert.equal(first.sourceCases, 7192);
    assert.equal(first.invalidLayouts, 0);
    assert.equal(first.caseSetHash, second.caseSetHash);
    assert.equal(first.resultHash, second.resultHash);
});

test('synthetic measurements converge before the model reports a safe fallback', () => {
    const testCase = generate(20261216, 1000, 'quick').cases.find(candidate => candidate.id === '4ea27b8aeca8c42534a0');
    assert.ok(testCase);
    const result = evaluateCase(testCase);
    assert.equal(result.status, 'ok');
    assert.ok(result.surfaces.every(surface => surface.reason !== 'measurement-limit'));
    assert.equal(result.warningRequired, true);
    assert.ok(result.placements.length > 0);
});

test('warning predictions match the recorded 48-case Chromium pilot', () => {
    assert.equal(browserPilot.formatVersion, 1);
    assert.equal(browserPilot.calibration.runnerVersion, 11);
    assert.equal(browserPilot.calibration.browser, 'chromium');
    assert.equal(browserPilot.cases.length, 48);
    assert.equal(new Set(browserPilot.cases.map(entry => entry.id)).size, 48);

    for (const { id, warningRequired, case: candidate } of browserPilot.cases) {
        assert.equal(candidate.id, id);
        assert.equal(evaluateCase(candidate).warningRequired, warningRequired, id);
    }
});
