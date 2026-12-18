# Independent Shared Albums layout stress benchmark (v1)

**Experimental diagnostic suite, not a release gate yet.** The same frozen
manifest, runner and oracle must be applied to both branches. It runs actual
WordPress shortcodes, the actual frontend lifecycle and CSS in a real browser.
It does not call either layout implementation or insert synthetic control DOM.
Only the media content is deterministic. Existing E2E tests remain unchanged.

## Fast layout-engine model (no WordPress or browser)

The engine-only model is a separate, quick development check. It sends deterministic
synthetic geometry through the production `assets/js/layout/layout-engine.js`; it
does not start WordPress, Docker, Chromium, CSS measurement or the browser oracle.
It checks complete placements, bounds, collisions, deterministic results and which
plans require an administrator warning because items were hidden. If its estimated
text measurements do not converge, it records the adapter's safe image-only fallback
separately from invalid layouts. Text dimensions are estimates, so this is not a
browser-layout result and must not be compared with the WordPress stress runner's
issue counts.

Model version 2 evaluates the separate surfaces used by the adapter: the inline
slider/carousel root, carousel slides, gallery tiles, and a viewer when the case opens
one. Grid tiles use the configured columns, 4px gallery gap and 4:3 thumbnail ratio.
Justified rows use the fixture album's known photo ratios, 200px row height and 4px
gap. Carousel slide widths use the plugin's mobile, tablet and desktop breakpoints.
Inline width also allows for the 24px page gutters measured in the stress site's
theme. These are deterministic fixture assumptions; other themes and real text
metrics still require a browser run.

The model was calibrated against a representative 48-case Chromium pilot on WordPress
7.2 and plugin commit `1fc491d4`. Its prediction of whether a case was degraded matched
all 48 browser results. This is a small calibration sample, not proof for every
combination. The model predicts when a warning is required; it does not verify that
WordPress rendered the administrator warning correctly. That is covered separately by the
Playwright test `progressive degradation warns the authorized admin and sends no warning to
visitors`. The exact pilot inputs and observed degraded/clean outcomes are checked in
`fixtures/engine-model-browser-pilot.json`; they are kept separately from generated stress
cases so generator changes cannot silently change the calibration set.

The fast command runs the existing layout-engine and adapter unit tests, the model
runner's contract tests, then the nested 400-case model profile. Use `--level full`
for all generated cases:

```sh
npm run test:layout:fast
npm run test:layout:fast -- --level focused
npm run test:layout:fast -- --level full
node --test tests/layout-stress/engine-model.test.mjs
```

The default quick corpus, seed and 7,192-case set match the existing layout-stress
manifest. `--out`
can write the per-case plans as JSON for diagnosis. The original WordPress/Playwright
stress suite remains the end-to-end authority and is unchanged.

## Run (disposable local Docker WordPress only)

Requirements: existing npm dependencies, Playwright browsers, a disposable
WordPress database, active plugin and mounted plugin repository. Keep the
WordPress, PHP, theme, site settings and browser versions identical for runs
being compared. **Never run the fixture seeder against production or a human's
working local database.** It creates published test pages and a synthetic album
cache entry. Use a disposable DB and discard it after the experiment.

Apply the patch in a separate test worktree for each revision (not as a production
code change). Do not merge the new engine until the comparison is understood.

The opt-in entry point from the plugin repository root is `./test.sh
--layout-stress <level>`. Every level deterministically selects cases from the
same frozen manifest. Levels are nested: each higher level includes every case
from the level below it. The smoke level covers all styles, gallery modes and
viewer paths; the focused level adds every dedicated direct-versus-via-Lightbox
Fullscreen pair. The wider levels add balanced samples from the remaining
groups. Full runs the complete manifest.

| Level | Cases | Approximate duration | Use |
| --- | ---: | ---: | --- |
| `smoke` | 400 | 13-15 minutes | Development checks and first branch comparison |
| `focused` | 1,200 | About 45 minutes | Broader comparison with all viewer-parity pairs |
| `broad` | 3,600 | About 2 hours 15 minutes | Pre-merge stress comparison |
| `full` | 7,192 | About 4-4.5 hours | Complete corpus audit |

Durations are estimates from completed runs on the current local setup; the
summary records actual elapsed time and throughput. The runner reports selected
and completed case counts, clean cases, intentionally degraded cases and
suppressed elements separately from candidate findings, case errors and
runner-level errors, finding occurrences and affected scenarios by rule and phase, group
coverage, targeted pair coverage, and the environment and revision. Candidate
findings are not automatically confirmed plugin defects.

Every level requires the dedicated disposable WordPress/MariaDB stack, an
explicit disposable-database confirmation, and a container mounting this exact
plugin checkout. The runner refuses the normal local WordPress port 8082 and
any container that does not use its isolated `mariadb` service. Keep the same
manifest, level, shard, runner version, browser and environment for both branch
runs. A changed selected case set or runner version makes runs incomparable.

Example for the dedicated stress stack:

```sh
JZSA_LAYOUT_STRESS_DISPOSABLE=1 \
JZSA_E2E_WP_CONTAINER=sa-layout-stress-wordpress-1 \
PLAYWRIGHT_BASE_URL=http://127.0.0.1:8083 \
./test.sh --layout-stress smoke
```

The first run generates `/tmp/sa-layout-manifest.json` if it is missing, using
the fixed seed and full 7,192-case corpus. Keep that manifest for both branch
runs. Each invocation writes a unique JSONL result file under `/tmp`. Optional
overrides are `JZSA_LAYOUT_STRESS_MANIFEST`, `JZSA_LAYOUT_STRESS_OUTPUT`,
`JZSA_LAYOUT_STRESS_SHARD` and `JZSA_LAYOUT_STRESS_MAX_SCREENSHOTS`. Without
`--layout-stress`, `./test.sh` continues to run the ordinary test suites only.

```sh
node --test tests/layout-stress/selftest.mjs
node tests/layout-stress/run.mjs generate --profile quick --random 1000 \
  --seed 20261216 --out /tmp/sa-layout-manifest.json

# Short plumbing check: run one deterministic case from the smoke profile.
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --level smoke --limit 1 \
  --out /tmp/sa-pilot.jsonl

# Smoke baseline: use the same manifest and level on the engine branch.
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --level smoke \
  --out /tmp/sa-baseline.jsonl

# Repeat the exact main run before trusting it as a comparison baseline.
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --out /tmp/sa-baseline-repeat.jsonl
node tests/layout-stress/run.mjs compare --repeatability \
  --baseline /tmp/sa-baseline.jsonl --candidate /tmp/sa-baseline-repeat.jsonl

# After switching to the engine branch AND switching the mounted plugin / WP DB:
JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1 node tests/layout-stress/run.mjs run \
  --manifest /tmp/sa-layout-manifest.json --level smoke \
  --out /tmp/sa-engine.jsonl
node tests/layout-stress/run.mjs compare --baseline /tmp/sa-baseline.jsonl \
  --candidate /tmp/sa-engine.jsonl --out /tmp/sa-comparison.json
```

Generate the full corpus once using `--profile deep --random 10000` or
`--random 100000` (or any nonnegative integer). Targeted combinations are added
on top of the random budget; duplicates are removed. A new seed expands the
corpus. The generator explicitly reports coverage of its normalized targeted
pair set, not coverage of every valid combination in the enormous product
space. A finite browser run cannot prove that no overlap is possible.

For wider comparisons, pass `focused`, `broad` or `full` as the level. To scale:
use `--shard 1/8` through `--shard 8/8` with identical manifests,
one isolated Docker database per parallel process, and compare each matching
shard. The fixture seeder takes an atomic database lock and refuses a second
simultaneous run against the same database. The runner refreshes the lock every
five minutes so long full-corpus runs remain protected. Never work around that
refusal by sharing the database. `--browser chromium|firefox|webkit` runs each
independently; compare like for like. `--case ID` reproduces a single failure.
`--max-screenshots 30` limits screenshot storage; all case geometry and issues
are still saved. Shards keep matched direct/via-Lightbox Fullscreen cases
together. Every run writes JSONL case records and a companion
`*.summary.json`; `compare` writes per-run summary statistics and finding
deltas. Runner version 4 deliberately rejects earlier-runner output because it
separates intended PDL suppressions from defects. Run the same frozen manifest
and browser environment on both revisions before comparing revised defect counts.

Each case gets its own published fixture page and fresh browser context. The
seeder reuses only pages marked as its own fixture, so repeating the same run
updates those pages and resets the synthetic album cache. The database lock is
released after the run; if the runner is forcibly terminated, discard its
disposable database rather than manually deleting the lock.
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
up to three visible tiles are explicitly revealed. A control suppressed by the
adapter's reversible Progressive Layout Degradation plan is recorded as an
expected degradation, not as a layout defect. Remaining visible controls are
still checked for collisions, clipping and actionability. The e2e suite also
verifies that an authorized administrator sees the runtime warning and visitors
receive no warning markup.

In touch-capable contexts, gallery tile reveal dispatches the plugin's
touchstart, touchmove and touchend handlers without synthesizing a browser click.
This avoids opening a viewer while measuring the tile's revealed controls.
Inline slider and carousel reveal, and control activation, use real touchscreen
tap input.

Every scenario is recorded. Missing shortcode output, an uncompleted gallery
initialization, zero-size roots, empty galleries and unavailable viewer
transitions are SUT findings, not runner errors. Fixture/navigation failures
and unexpected Playwright exceptions remain errors and make their cases
non-comparable. `compare` requires one complete run header and summary, matching
manifest hashes, runner version, browser versions, environment and case IDs. It
rejects inconsistent summary counts. Issue signatures include recorded details;
it reports issue changes and root-relative geometry changes above 0.75 CSS px,
plus clean counts and
not-comparable cases. `--repeatability` requires the same plugin commit and
fails on any changed issue, geometry or runner error. It separately compares
matching direct/via-lightbox fullscreen geometry. Diagnostic issues are
**candidates**, not necessarily confirmed defects. Review screenshots and UX
intent before treating rectangular intersections or intentionally hidden
controls as bugs.

## Known limitations and pilot acceptance

The first pilot must verify that shortcode configuration takes effect, that the
synthetic album cache is used without upstream requests, and that measurements
observe real controls in each style and mode. A theme can cap an album's
requested width; actual root sizes and the theme identity are recorded. Fixture
cache-key conventions are specific to the current branch; if they change, keep
the media fixture equivalent across both branches. Never adjust the oracle to
favor one implementation. Before using a full run as a branch baseline, run the
same pilot or full shard twice and require a clean `--repeatability` comparison.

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
