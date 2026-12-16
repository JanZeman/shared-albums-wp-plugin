export const GEOMETRY_TOLERANCE = 0.75;

export function classifyGalleryState(state) {
  if (!state.wrapperFound) return { kind: 'runner-error', rule: 'FIXTURE_WRAPPER_MISSING' };
  if (!state.rootFound) return { kind: 'sut-issue', rule: 'SHORTCODE_NOT_RENDERED' };
  if (state.loading) return { kind: 'sut-issue', rule: 'SUT_INIT_INCOMPLETE' };
  if (!state.rootRect || state.rootRect.width <= 0 || state.rootRect.height <= 0) {
    return { kind: 'sut-issue', rule: 'ZERO_SIZE_ROOT' };
  }
  if (state.slideCount <= 0) return { kind: 'sut-issue', rule: 'SUT_EMPTY_GALLERY' };
  return { kind: 'ready' };
}

function itemMap(row) {
  const items = new Map();
  for (const snapshot of row.snapshots ?? []) {
    for (const item of snapshot.items ?? []) {
      const root = snapshot.root;
      if (!item.raw || !root) continue;
      items.set(`${snapshot.phase}:${item.id}`, {
        left: item.raw.left - root.left,
        top: item.raw.top - root.top,
        right: item.raw.right - root.left,
        bottom: item.raw.bottom - root.top,
      });
    }
  }
  return items;
}

export function compareGeometry(before, after, tolerance = GEOMETRY_TOLERANCE) {
  const oldItems = itemMap(before);
  const newItems = itemMap(after);
  const changes = [];

  const oldSnapshots = new Map((before.snapshots ?? []).map(snapshot => [snapshot.phase, snapshot]));
  const newSnapshots = new Map((after.snapshots ?? []).map(snapshot => [snapshot.phase, snapshot]));
  for (const phase of new Set([...oldSnapshots.keys(), ...newSnapshots.keys()])) {
    const oldRoot = oldSnapshots.get(phase)?.root;
    const newRoot = newSnapshots.get(phase)?.root;
    if (!oldRoot || !newRoot) {
      changes.push({ phase, id: 'root', kind: oldRoot ? 'removed' : 'added' });
      continue;
    }
    const oldRect = { left: oldRoot.left, top: oldRoot.top, right: oldRoot.right, bottom: oldRoot.bottom };
    const newRect = { left: newRoot.left, top: newRoot.top, right: newRoot.right, bottom: newRoot.bottom };
    const deltas = Object.fromEntries(Object.keys(oldRect).map(key => [key, newRect[key] - oldRect[key]]));
    if (Object.values(deltas).some(delta => Math.abs(delta) > tolerance)) {
      changes.push({ phase, id: 'root', kind: 'changed', deltas });
    }
  }

  for (const key of new Set([...oldItems.keys(), ...newItems.keys()])) {
    const oldRect = oldItems.get(key);
    const newRect = newItems.get(key);
    if (!oldRect || !newRect) {
      changes.push({ id: key, kind: oldRect ? 'removed' : 'added' });
      continue;
    }
    const deltas = Object.fromEntries(Object.keys(oldRect).map(side => [side, newRect[side] - oldRect[side]]));
    if (Object.values(deltas).some(delta => Math.abs(delta) > tolerance)) {
      changes.push({ id: key, kind: 'changed', deltas });
    }
  }

  return {
    changed: changes.length > 0,
    changedElements: changes.length,
    maxDelta: Math.max(0, ...changes.flatMap(change => Object.values(change.deltas ?? {}).map(Math.abs))),
    changes: changes.slice(0, 100),
  };
}
