# Independent Shared Albums layout stress benchmark (v1)

**Experimental diagnostic suite, not a release gate yet.** The same frozen
manifest, runner and oracle must be applied to both branches. It runs actual
WordPress shortcodes, the actual frontend lifecycle and CSS in a real browser.
It does not call either layout implementation or insert synthetic control DOM.
Only the media content is deterministic. Existing E2E tests remain unchanged.

## Run (disposable local Docker WordPress only)

Requirements: existing npm dependencies, Playwright browsers, project Docker
stack, active plugin, mounted plugin repository, same WordPress/theme/settings
and browser versions in both branches. **Never run the fixture seeder against a
production database.** It creates published test pages and a synthetic album
cache entry. Use a disposable DB snapshot and discard it after the experiment.

Apply the patch in a separate test worktree for each revision (not as a production
code change). Do not merge the new engine until the comparison is understood.

```sh
node --test tests/layout-stress/selftest.mjs
node tests/layout-stress/run.mjs generate --profile quick --random 1000 \
  --seed 20261216 --out /tmp/sa-layout-manifest.json

# Pilot: confirm local WP fixture generation, actual media and selectors work.
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --pilot --out /tmp/sa-pilot.jsonl

# Full baseline: omit --pilot and --limit. Use this same manifest file on the engine branch.
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --out /tmp/sa-baseline.jsonl

# After switching to the engine branch AND switching the mounted plugin / WP DB:
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --out /tmp/sa-engine.jsonl
node tests/layout-stress/run.mjs compare --baseline /tmp/sa-baseline.jsonl \
  --candidate /tmp/sa-engine.jsonl --out /tmp/sa-comparison.json
```

Generate the full corpus once using `--profile deep --random 10000` or
`--random 100000` (or any nonnegative integer). Targeted combinations are added
on top of the random budget; duplicates are removed. A new seed expands the
corpus. The generator explicitly reports coverage of its normalized targeted
pair set, not coverage of every valid combination in the enormous product
space. A finite browser run cannot prove that no overlap is possible.

To scale: use `--shard 1/8` through `--shard 8/8` with identical manifests,
separate isolated Docker databases for parallel jobs, and compare each matching
shard. `--browser chromium|firefox|webkit` runs each independently; compare
like for like. `--case ID` reproduces a single failure. `--max-screenshots 30`
limits screenshot storage; all case geometry and all issues are still saved.
Record the exact git revision and theme/WordPress configuration for each run.
Use `PLAYWRIGHT_BASE_URL` for the local home URL, `JZSA_E2E_WP_CONTAINER` for a
standalone container or `JZSA_E2E_WP_SERVICE` for a Compose service. `WP_ROOT`
and `JZSA_LAYOUT_STRESS_SEED_SCRIPT` override container paths. The source must be
mounted in the selected container. Install browsers with the existing project's
Playwright command. This standalone runner is not included in regular CI.

## Coverage and oracle

The manifest covers four Control Styles, three gallery modes, direct Lightbox,
direct Fullscreen and Lightbox-to-Fullscreen paths, breakpoints ±1, narrow/short
surfaces, corner-action combinations, all eight presence combinations of the
three info boxes, fonts, alignment, wrap, long and unbreakable text, transparency,
slideshow, mosaic positions, gallery columns/layouts, asymmetric viewer
settings, different viewport sizes and mouse/touch contexts. Native or fallback
fullscreen is observed, not forced. Synthetic photos include four aspect ratios.

The independent oracle uses real `getBoundingClientRect()` measurements and a
0.75 CSS px tolerance. It checks all pairs of selected logical visual elements,
including album-wide arrows against visible tile content, and samples hit
blocking at the centre of enabled controls. Nested icon/text/button parts of a
single component are not counted as separate competitors. Offscreen/clipped
carousel slides are not treated as active. Rest/revealed states are captured;
up to three visible tiles are explicitly revealed. A missing expected control
is reported separately to discourage hiding elements as a way to pass.

Every scenario is recorded, including initialization/interaction errors; a case
with an error is not silently counted as clean. `compare` requires matching
manifest hashes, browser versions and case IDs. It reports fixed/new issue
signatures, clean scenario counts and not-comparable cases. It separately
compares matching direct/via-lightbox fullscreen geometries when presentation
and surface size match. Diagnostic issues are **candidates**, not necessarily
confirmed defects. Review screenshots and actual UX policy before treating
rectangular intersections or intentionally hidden controls as bugs.

## Known limitations and pilot acceptance

This version has not yet been executed against the project's running WordPress
stack. The first pilot must verify that the shortcode configuration takes effect,
that the synthetic album cache is used without upstream requests, and that
measurement observes real controls in each style and mode. A theme can cap an
album's requested width; actual measured root sizes are recorded. Fixture
cache-key conventions are specific to the current branch; if they change, keep
the media fixture equivalent across both branches. Never adjust the oracle to
favor one implementation.

This first benchmark covers core photo/control geometry. Dedicated coverage for
actual video playback/Plyr, activity counts, separate mosaic rail geometry,
keyboard focus rings, repeated resize/orientation transitions, safe-area,
locale/RTL and theme matrix, and detailed text line/ellipsis bounds is still
needed. Gallery pagination controls outside the measured album root are not yet
fully covered. Browser DOM selectors must be confirmed on the pilot; changes
in DOM contracts require a branch-neutral adapter, not an engine-specific
oracle. Root/rectangle snapshots can be large on deep runs. No claim is made
that all feasible combinations or all controls are measured. The benchmark is
intentionally opt-in and does not change the plugin or its release tests.
