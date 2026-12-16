import { createHash } from 'node:crypto';

export const RUN_LEVELS = Object.freeze({
  smoke: 400,
  focused: 1200,
  broad: 3600,
  full: null,
});

const STYLE_VALUES = ['classic', 'soft', 'circular', 'outline'];
const MODE_VALUES = ['slider', 'carousel', 'gallery'];
const PATH_VALUES = ['inline', 'lightbox', 'fullscreen', 'via-lightbox'];
const GROUP_ORDER = [
  'viewer-pair',
  'corner-exhaustive',
  'boundary',
  'bottom-exhaustive',
  'viewer-parity',
  'pairwise-targeted',
  'random',
];

const digest = value => createHash('sha256').update(value).digest('hex');

export function viewerPairKey(testCase) {
  const { id, group, path, ...settings } = testCase;
  return JSON.stringify(settings);
}

function makeUnits(manifest) {
  const byViewerSettings = new Map();
  const units = [];

  for (const testCase of manifest.cases) {
    if (['fullscreen', 'via-lightbox'].includes(testCase.path)) {
      const key = viewerPairKey(testCase);
      const pair = byViewerSettings.get(key) ?? {};
      pair[testCase.path] = testCase;
      byViewerSettings.set(key, pair);
    } else {
      units.push({ group: testCase.group, cases: [testCase] });
    }
  }

  for (const pair of byViewerSettings.values()) {
    if (pair.fullscreen && pair['via-lightbox']) {
      units.push({ group: 'viewer-pair', cases: [pair.fullscreen, pair['via-lightbox']] });
    } else {
      for (const testCase of Object.values(pair)) {
        units.push({ group: testCase.group, cases: [testCase] });
      }
    }
  }

  for (const unit of units) {
    unit.key = unit.cases.map(testCase => testCase.id).sort().join(':');
    unit.order = digest(`${manifest.seed}:${unit.key}`);
  }
  return units;
}

function interleaveUnits(units) {
  const buckets = new Map();
  for (const unit of units) {
    const bucket = buckets.get(unit.group) ?? [];
    bucket.push(unit);
    buckets.set(unit.group, bucket);
  }
  for (const bucket of buckets.values()) bucket.sort((a, b) => a.order.localeCompare(b.order));

  const ordered = [];
  for (let index = 0; ; index++) {
    let found = false;
    for (const group of GROUP_ORDER) {
      const unit = buckets.get(group)?.[index];
      if (unit) {
        ordered.push(unit);
        found = true;
      }
    }
    if (!found) break;
  }
  return ordered;
}

function addUnit(ids, unit) {
  for (const testCase of unit.cases) ids.add(testCase.id);
}

function fillTo(ids, target, units) {
  for (const unit of units) {
    if (ids.size >= target) break;
    if (unit.cases.some(testCase => ids.has(testCase.id))) continue;
    if (ids.size + unit.cases.length <= target) addUnit(ids, unit);
  }
  if (ids.size !== target) throw new Error(`Could not fill stress level to ${target} cases`);
}

export function selectRunLevel(manifest, level) {
  if (!Object.hasOwn(RUN_LEVELS, level)) {
    throw new Error(`Invalid layout stress level '${level}'. Choose ${Object.keys(RUN_LEVELS).join('|')}.`);
  }
  if (!Array.isArray(manifest?.cases) || !manifest.cases.length) {
    throw new Error('Layout stress manifest has no cases');
  }

  const units = makeUnits(manifest);
  const coreIds = new Set();
  for (const style of STYLE_VALUES) {
    for (const mode of MODE_VALUES) {
      for (const path of PATH_VALUES) {
        const testCase = manifest.cases.find(candidate =>
          candidate.style === style && candidate.mode === mode && candidate.path === path,
        );
        if (testCase) coreIds.add(testCase.id);
      }
    }
  }

  const coreUnits = units.filter(unit => unit.cases.some(testCase => coreIds.has(testCase.id)));
  const orderedUnits = interleaveUnits(units);
  const selected = new Set();
  for (const unit of coreUnits) addUnit(selected, unit);
  const smoke = new Set(selected);
  fillTo(smoke, RUN_LEVELS.smoke, orderedUnits);

  const focused = new Set(smoke);
  for (const unit of units) if (unit.group === 'viewer-pair') addUnit(focused, unit);
  fillTo(focused, RUN_LEVELS.focused, orderedUnits);

  const broad = new Set(focused);
  fillTo(broad, RUN_LEVELS.broad, orderedUnits);

  const full = new Set(manifest.cases.map(testCase => testCase.id));
  const selectedByLevel = { smoke, focused, broad, full }[level];
  const cases = manifest.cases.filter(testCase => selectedByLevel.has(testCase.id));
  return {
    ...manifest,
    level,
    sourceCaseCount: manifest.cases.length,
    cases,
  };
}

export function levelCoverage(manifest, level) {
  const selected = selectRunLevel(manifest, level);
  return {
    level,
    cases: selected.cases.length,
    sourceCases: selected.sourceCaseCount,
    countsByGroup: Object.fromEntries(
      [...new Set(selected.cases.map(testCase => testCase.group))].sort().map(group => [
        group,
        selected.cases.filter(testCase => testCase.group === group).length,
      ]),
    ),
  };
}

export function selectShard(cases, shardNumber, shardCount) {
  if (!Number.isSafeInteger(shardNumber) || !Number.isSafeInteger(shardCount) ||
      shardNumber < 1 || shardNumber > shardCount) {
    throw new Error('Use --shard N/M');
  }
  if (shardCount === 1) return cases;

  const pairs = new Map();
  const units = [];
  for (const testCase of cases) {
    if (['fullscreen', 'via-lightbox'].includes(testCase.path)) {
      const key = viewerPairKey(testCase);
      const unit = pairs.get(key) ?? { key, cases: [] };
      unit.cases.push(testCase);
      pairs.set(key, unit);
    } else {
      units.push({ key: testCase.id, cases: [testCase] });
    }
  }
  units.push(...pairs.values());
  units.sort((a, b) => digest(a.key).localeCompare(digest(b.key)));

  const selectedIds = new Set();
  units.forEach((unit, index) => {
    if (index % shardCount === shardNumber - 1) {
      for (const testCase of unit.cases) selectedIds.add(testCase.id);
    }
  });
  return cases.filter(testCase => selectedIds.has(testCase.id));
}
